package grpcadapter

import (
	"bytes"
	"compress/gzip"
	"context"
	"io"
	"log"
	"time"

	pb "github.com/positron48/budget/gen/go/budget/v1"
	"github.com/positron48/budget/internal/pkg/ctxutil"
	nav "github.com/positron48/budget/internal/usecase/investmentvaluation"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
)

type trackerViewRepo interface {
	HasTrackerChart(context.Context, string, string, string, string) (bool, error)
	InitialTrackerViews(context.Context) ([]nav.TrackerChartSeed, error)
	TrackerChartBasis(context.Context, string, string, nav.TrackerHistoryRequest) (string, error)
	TrackerChartHistory(context.Context, string, string, nav.TrackerHistoryRequest) ([]nav.TrackerHistory, error)
	RequestTrackerView(context.Context, string, string, string, []byte, bool) (int, error)
	ClaimTrackerView(context.Context) (*nav.TrackerChartRefresh, error)
	FinishTrackerView(context.Context, nav.TrackerChartRefresh, bool) error
	PruneTrackerDays(context.Context) error
}

func compressTrackerChart(raw []byte) ([]byte, error) {
	var buf bytes.Buffer
	writer := gzip.NewWriter(&buf)
	if _, err := writer.Write(raw); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func decodeTrackerChart(raw []byte, compressed bool) (*pb.GetTrackerChartResponse, error) {
	if compressed {
		return &pb.GetTrackerChartResponse{CacheHit: true, GzipChart: raw}, nil
	}
	z, err := gzip.NewReader(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	defer func() { _ = z.Close() }()
	data, err := io.ReadAll(io.LimitReader(z, (16<<20)+1))
	if err != nil || len(data) > 16<<20 {
		return nil, status.Error(codes.DataLoss, "invalid chart projection")
	}
	out := &pb.GetTrackerChartResponse{}
	if err = proto.Unmarshal(data, out); err != nil {
		return nil, err
	}
	out.CacheHit = true
	return out, nil
}

// Only the schedule follows yesterday. A fixed historical read always checks
// its exact dates, even if a rolling view for the same selection also exists.
func (s *InvestmentNAVServer) requestView(ctx context.Context, repo trackerViewRepo, tenant, actor string, q *pb.GetTrackerChartRequest, rolling, missing bool) error {
	view := proto.Clone(q).(*pb.GetTrackerChartRequest)
	view.FollowLatest = rolling
	raw, _ := proto.MarshalOptions{Deterministic: true}.Marshal(view)
	if rolling {
		view.ToDate = ""
	}
	normalized, _ := proto.MarshalOptions{Deterministic: true}.Marshal(view)
	attempts, err := repo.RequestTrackerView(ctx, tenant, actor, chartHash(normalized), raw, missing)
	if err != nil {
		return investmentRPCError(err)
	}
	if missing {
		if attempts > 3 {
			return status.Error(codes.Unavailable, "chart preparation failed")
		}
		select {
		case s.chartWake <- struct{}{}:
		default:
		}
	}
	return nil
}

func (s *InvestmentNAVServer) seedTrackerViews(ctx context.Context, repo trackerViewRepo) error {
	seeds, err := repo.InitialTrackerViews(ctx)
	if err != nil {
		return err
	}
	last := nav.LastCompletedDate(time.Now())
	day, _ := time.Parse(time.DateOnly, last)
	for _, seed := range seeds {
		if seed.From > last {
			continue
		}
		for _, currency := range []string{"EUR", "USD", "RUB"} {
			q := &pb.GetTrackerChartRequest{LedgerIds: seed.LedgerIDs, Currency: currency, FxPolicyKey: seed.Policy, FromDate: max(seed.From, day.AddDate(0, 0, -3660).Format(time.DateOnly)), ToDate: last}
			if err = s.requestView(ctx, repo, seed.Tenant, seed.Actor, q, true, true); err != nil {
				return err
			}
		}
	}
	return nil
}

// Job leases expire after a crash. Polls only read the projection, so leaving
// the page cannot cancel a build, and reloading cannot start a second replay.
func (s *InvestmentNAVServer) RunTrackerChartRefresh(ctx context.Context) {
	repo, ok := s.repo.(trackerViewRepo)
	if !ok {
		return
	}
	if err := s.seedTrackerViews(ctx, repo); err != nil {
		log.Print("tracker chart initialization failed")
	}
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	cleanup := time.NewTicker(time.Hour)
	defer cleanup.Stop()
	for ctx.Err() == nil {
		job, err := repo.ClaimTrackerView(ctx)
		if err != nil && ctx.Err() == nil {
			log.Print("tracker chart queue read failed")
		}
		if job != nil {
			started := time.Now()
			err = s.prepareTrackerView(ctx, *job)
			if e := repo.FinishTrackerView(ctx, *job, err == nil); e != nil && ctx.Err() == nil {
				log.Print("tracker chart queue update failed")
			}
			if err != nil || time.Since(started) > time.Second {
				log.Printf("tracker chart preparation code=%s elapsed_ms=%d attempt=%d", status.Code(err), time.Since(started).Milliseconds(), job.Attempts)
			}
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-s.chartWake:
		case <-cleanup.C:
			if err = repo.PruneTrackerDays(ctx); err != nil {
				log.Print("tracker chart cleanup failed")
			}
		}
	}
}
func (s *InvestmentNAVServer) prepareTrackerView(ctx context.Context, job nav.TrackerChartRefresh) error {
	req := &pb.GetTrackerChartRequest{}
	if err := proto.Unmarshal(job.Request, req); err != nil {
		return err
	}
	if req.FollowLatest {
		req.ToDate = nav.LastCompletedDate(time.Now())
		last, _ := time.Parse(time.DateOnly, req.ToDate)
		req.FromDate = max(req.FromDate, last.AddDate(0, 0, -3660).Format(time.DateOnly))
	}
	work, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	work = ctxutil.WithUserID(ctxutil.WithTenantID(work, job.Tenant), job.Actor)
	_, err := s.trackerChart(work, req, true)
	return err
}
