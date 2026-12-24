package grpcadapter

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"log"
	"math/big"
	"slices"
	"time"

	pb "github.com/positron48/budget/gen/go/budget/v1"
	nav "github.com/positron48/budget/internal/usecase/investmentvaluation"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"
)

type trackerChartRepo interface {
	trackerHistoryRepo
	TrackerBenchmarks(context.Context, string, string, nav.TrackerHistoryRequest, string) ([]nav.TrackerBenchmark, error)
	ReadTrackerChart(context.Context, string, string, string, string) ([]byte, error)
	SaveTrackerChart(context.Context, string, string, string, string, []byte, []byte, bool) error
}

// A single cold calculation per server bounds memory and avoids duplicate
// foreground/background work. Warm reads never wait behind a cold calculation.
var trackerChartCalculation = make(chan struct{}, 1)

func chartHash(raw []byte) string { sum := sha256.Sum256(raw); return hex.EncodeToString(sum[:]) }
func (s *InvestmentNAVServer) GetTrackerChart(ctx context.Context, req *pb.GetTrackerChartRequest) (*pb.GetTrackerChartResponse, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	started := time.Now()
	out, err := s.trackerChart(ctx, req, false)
	code := status.Code(err)
	if ctx.Err() != nil {
		code = status.FromContextError(ctx.Err()).Code()
	}
	log.Printf("tracker chart hit=%t preparing=%t bytes=%d elapsed_ms=%d code=%s", out.GetCacheHit(), out.GetPreparing(), proto.Size(out), time.Since(started).Milliseconds(), code)
	return out, err
}

func (s *InvestmentNAVServer) trackerChart(ctx context.Context, req *pb.GetTrackerChartRequest, background bool) (*pb.GetTrackerChartResponse, error) {
	tenant, actor, err := assetContext(ctx)
	if err != nil {
		return nil, err
	}
	q, err := nav.NormalizeTrackerHistory(nav.TrackerHistoryRequest{LedgerIDs: req.GetLedgerIds(), GroupIDs: req.GetGroupIds(), InstrumentKeys: req.GetInstrumentKeys(), Currency: req.GetCurrency(), FXPolicyKey: req.GetFxPolicyKey(), From: req.GetFromDate(), To: req.GetToDate()}, time.Now().UTC())
	if err != nil {
		return nil, investmentRPCError(err)
	}
	repo, ok := s.repo.(trackerChartRepo)
	if !ok {
		return nil, status.Error(codes.Unimplemented, "chart projection unavailable")
	}
	views, durable := repo.(trackerViewRepo)
	prepare, compressed, rolling := durable && req.GetPrepare(), req.GetAcceptGzip() || background, req.GetFollowLatest() && q.To == nav.LastCompletedDate(time.Now())
	req = &pb.GetTrackerChartRequest{LedgerIds: q.LedgerIDs, GroupIds: q.GroupIDs, InstrumentKeys: q.InstrumentKeys, Currency: q.Currency, FxPolicyKey: q.FXPolicyKey, FromDate: q.From, ToDate: q.To}
	request, _ := proto.MarshalOptions{Deterministic: true}.Marshal(req)
	scope := chartHash(append([]byte("tracker-chart-v10-gzip:"), request...))
	fence := func() (string, error) {
		if durable {
			b, e := views.TrackerChartBasis(ctx, tenant, actor, q)
			return b, investmentRPCError(e)
		}
		check := q
		check.BasisOnly = true
		check.From = q.To
		check.CompactIssues = true
		h, e := repo.TrackerHistory(ctx, tenant, actor, check)
		if e != nil {
			return "", investmentRPCError(e)
		}
		// Built-in benchmarks have their own provider facts/entitlements and may not
		// be personal holdings. Fence them as well as the portfolio's scoped basis.
		b, e := repo.TrackerBenchmarks(ctx, tenant, actor, q, q.From)
		if e != nil {
			return "", investmentRPCError(e)
		}
		for i := range b {
			b[i].ReadAt = time.Time{}
		}
		raw, e := json.Marshal(struct {
			Basis      string
			Benchmarks []nav.TrackerBenchmark
		}{h.BasisKey, b})
		return chartHash(raw), e
	}
	basis, err := fence()
	if err != nil {
		return nil, err
	}
	read := func() (*pb.GetTrackerChartResponse, error) {
		if background && durable {
			ok, err := views.HasTrackerChart(ctx, tenant, actor, scope, basis)
			if err != nil {
				return nil, investmentRPCError(err)
			}
			if !ok {
				return nil, nil
			}
			return &pb.GetTrackerChartResponse{CacheHit: true}, nil
		}
		raw, e := repo.ReadTrackerChart(ctx, tenant, actor, scope, basis)
		if e != nil {
			return nil, investmentRPCError(e)
		}
		if len(raw) == 0 {
			return nil, nil
		}
		return decodeTrackerChart(raw, compressed)
	}
	hit, err := read()
	if err != nil {
		return nil, err
	}
	if prepare {
		if err = s.requestView(ctx, views, tenant, actor, req, rolling, hit == nil); err != nil {
			return nil, err
		}
		if hit == nil {
			return &pb.GetTrackerChartResponse{Preparing: true}, nil
		}
	}
	if hit != nil {
		return hit, nil
	}
	select {
	case trackerChartCalculation <- struct{}{}:
		defer func() { <-trackerChartCalculation }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	// Reauthorize after waiting; sources or membership may have changed.
	basis, err = fence()
	if err != nil {
		return nil, err
	}
	// A different request may have populated this view while we waited.
	if hit, e := read(); hit != nil || e != nil {
		return hit, e
	}
	started := time.Now()
	calculate := func(keys []string) (*pb.TrackerChartCalculation, error) {
		out := &pb.TrackerChartCalculation{}
		tokens := []string{}
		cursor := q.From
		history := q
		history.PageDays, history.CompactIssues, history.PerformanceFrom, history.InstrumentKeys, history.MonetaryOnly = 93, true, q.From, keys, len(q.GroupIDs) > 0
		var batch []nav.TrackerHistory
		if durable {
			var e error
			batch, e = views.TrackerChartHistory(ctx, tenant, actor, history)
			if e != nil {
				return nil, investmentRPCError(e)
			}
		}
		for n := 0; cursor != "" && n < 119; n++ {
			var page *pb.GetTrackerHistoryResponse
			var e error
			if durable {
				if n >= len(batch) {
					return nil, status.Error(codes.Internal, "incomplete tracker history")
				}
				history.From = cursor
				page, e = s.trackerHistoryResponse(tenant, actor, history, batch[n])
			} else {
				page, e = s.GetTrackerHistory(ctx, &pb.GetTrackerHistoryRequest{LedgerIds: q.LedgerIDs, GroupIds: q.GroupIDs, InstrumentKeys: keys, Currency: q.Currency, FxPolicyKey: q.FXPolicyKey, FromDate: cursor, ToDate: q.To, PerformanceFromDate: q.From, MonetaryOnly: len(q.GroupIDs) > 0, CompactIssues: true, PageDays: 93})
			}
			if e != nil {
				return nil, e
			}
			if len(out.Pages) > 0 && page.BasisKey != out.Pages[0].BasisKey {
				return nil, status.Error(codes.FailedPrecondition, "portfolio history changed")
			}
			tokens = append(tokens, page.PerformanceSnapshot)
			page.PerformanceSnapshot = ""
			out.Pages = append(out.Pages, page)
			cursor = page.NextDate
		}
		if cursor != "" {
			return nil, status.Error(codes.ResourceExhausted, "chart range limit")
		}
		historyDone := time.Now()
		out.Performance, err = s.GetTrackerPerformance(ctx, &pb.GetTrackerPerformanceRequest{LedgerIds: q.LedgerIDs, GroupIds: q.GroupIDs, InstrumentKeys: keys, Currency: q.Currency, FxPolicyKey: q.FXPolicyKey, FromDate: q.From, ToDate: q.To, MonetaryOnly: len(q.GroupIDs) > 0, SnapshotTokens: tokens})
		if background {
			log.Printf("tracker chart pages=%d history_ms=%d performance_ms=%d", len(out.Pages), historyDone.Sub(started).Milliseconds(), time.Since(historyDone).Milliseconds())
			started = time.Now()
		}
		return out, err
	}
	out := &pb.GetTrackerChartResponse{}
	out.Portfolio, err = calculate(q.InstrumentKeys)
	if err != nil {
		return nil, err
	}
	excluded := map[string]bool{}
	for _, p := range out.Portfolio.Pages {
		for _, k := range p.MonetaryExcludedKeys {
			excluded[k] = true
		}
	}
	for k := range excluded {
		out.ExcludedKeys = append(out.ExcludedKeys, k)
	}
	slices.Sort(out.ExcludedKeys)
	if len(excluded) > 0 {
		keys := []string{}
		for _, k := range out.Portfolio.Pages[0].AnalyticsInstrumentKeys {
			if !excluded[k] {
				keys = append(keys, k)
			}
		}
		if len(keys) > 0 {
			out.KnownPortfolio, err = calculate(keys)
			if err != nil {
				return nil, err
			}
		}
	}
	// TWR needs every intermediate valuation. Keep its stricter fixed scope
	// distinct from monetary profit, which can recover across temporary gaps.
	strict := map[string]bool{}
	for _, page := range out.Portfolio.Pages {
		for _, k := range page.AnalyticsExcludedKeys {
			strict[k] = true
		}
	}
	if len(strict) > len(excluded) {
		keys := []string{}
		for _, k := range out.Portfolio.Pages[0].AnalyticsInstrumentKeys {
			if !strict[k] {
				keys = append(keys, k)
			}
		}
		if len(keys) > 0 {
			out.GrowthPortfolio, err = calculate(keys)
			if err != nil {
				return nil, err
			}
		}
	}
	monetary := out.Portfolio.Performance
	if out.KnownPortfolio != nil {
		monetary = out.KnownPortfolio.Performance
	}
	if err = s.fillKnownTrackerPeriods(ctx, q, monetary.InstrumentKeys, monetary); err != nil {
		return nil, err
	}
	if durable {
		selection := monetary.InstrumentKeys
		if out.GrowthPortfolio != nil && trackerProfitUsesGrowth(monetary, out.GrowthPortfolio.Performance) {
			selection = out.GrowthPortfolio.Performance.InstrumentKeys
		}
		out.Contributions, err = s.GetTrackerContributions(ctx, &pb.GetTrackerContributionsRequest{LedgerIds: q.LedgerIDs, GroupIds: q.GroupIDs, InstrumentKeys: selection, Currency: q.Currency, FxPolicyKey: q.FXPolicyKey, FromDate: q.From, ToDate: q.To})
		if err != nil {
			return nil, err
		}
	}
	fresh, err := fence()
	if err != nil {
		return nil, err
	}
	if fresh != basis {
		return nil, status.Error(codes.FailedPrecondition, "portfolio history changed")
	}
	out.ComputedAt = timestamppb.Now()
	raw, err := proto.Marshal(out)
	if err != nil {
		return nil, err
	}
	if len(raw) > 16<<20 {
		return nil, status.Error(codes.ResourceExhausted, "chart projection limit")
	}
	packed, err := compressTrackerChart(raw)
	if err != nil {
		return nil, err
	}
	if err = repo.SaveTrackerChart(ctx, tenant, actor, scope, basis, request, packed, !background); err != nil {
		return nil, investmentRPCError(err)
	}
	if background {
		log.Printf("tracker chart finalize_ms=%d packed_bytes=%d", time.Since(started).Milliseconds(), len(packed))
	}
	if compressed {
		return &pb.GetTrackerChartResponse{GzipChart: packed}, nil
	}
	return out, nil
}

// Match visibleProfitPerformance: a continuous scope may replace a monetary
// series with gaps only if its profits cover every requested date.
func trackerProfitUsesGrowth(money, growth *pb.GetInvestmentPerformanceResponse) bool {
	if len(money.AnalyticsPoints) != len(growth.AnalyticsPoints) {
		return false
	}
	missing := false
	for i, d := range money.AnalyticsPoints {
		if growth.AnalyticsPoints[i].Date != d.Date || growth.AnalyticsPoints[i].Profit == nil {
			return false
		}
		missing = missing || d.Profit == nil
	}
	return missing
}

// A missing boundary price must not turn the whole month into zero. Calculate
// the known contribution on a fixed per-period security scope, excluding a
// security on every account if any of its boundary values or flows are unknown.
// Keep Profit absent: known totals across changing scopes need not add up to
// the full range's profit, and the UI/export must identify them as partial.
func (s *InvestmentNAVServer) fillKnownTrackerPeriods(ctx context.Context, q nav.TrackerHistoryRequest, keys []string, p *pb.GetInvestmentPerformanceResponse) error {
	for _, periods := range [][]*pb.TrackerAnalyticsPeriod{p.MonthlyProfit, p.YearlyProfit} {
		for _, period := range periods {
			if period.Profit != nil || period.Reason != "valuation_missing" {
				continue
			}
			blocked := false
			for _, day := range p.AnalyticsPoints {
				if day.Date >= period.FromDate && day.Date <= period.ToDate && (day.Flow == nil || day.FlowReason == "history_reset") {
					blocked = true
					break
				}
			}
			if blocked {
				continue
			}
			part, err := s.GetTrackerContributions(ctx, &pb.GetTrackerContributionsRequest{LedgerIds: q.LedgerIDs, GroupIds: q.GroupIDs, InstrumentKeys: keys, Currency: q.Currency, FxPolicyKey: q.FXPolicyKey, FromDate: period.FromDate, ToDate: period.ToDate})
			if err != nil {
				return err
			}
			bad := map[string]bool{}
			for _, row := range part.Rows {
				if row.InScope && row.Profit == nil {
					bad[row.InstrumentKey] = true
				}
			}
			sum, count := new(big.Rat), 0
			for _, row := range part.Rows {
				if row.InScope && !bad[row.InstrumentKey] && row.Profit != nil {
					amount, ok := new(big.Rat).SetString(row.Profit.Numerator + "/" + row.Profit.Denominator)
					if !ok {
						return status.Error(codes.Internal, "period contribution unavailable")
					}
					sum.Add(sum, amount)
					count++
				}
			}
			if count > 0 && len(bad) > 0 && !bad[""] {
				period.KnownProfit = protoPerformanceAmount(sum)
				for key := range bad {
					period.ExcludedInstrumentKeys = append(period.ExcludedInstrumentKeys, key)
				}
				slices.Sort(period.ExcludedInstrumentKeys)
			}
		}
	}
	return nil
}
