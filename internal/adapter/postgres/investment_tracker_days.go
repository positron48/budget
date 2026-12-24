package postgres

import (
	"context"
	"encoding/json"
	"math/big"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	d "github.com/positron48/budget/internal/domain"
	calc "github.com/positron48/budget/internal/usecase/investmentcalc"
	nav "github.com/positron48/budget/internal/usecase/investmentvaluation"
)

// A chart uses a single repeatable-read snapshot per security selection. Keep
// bounded price/position windows but prepare the journal, FX and basis only once.
func (r *MarketDataRepo) TrackerChartHistory(ctx context.Context, tenant, actor string, q nav.TrackerHistoryRequest) ([]nav.TrackerHistory, error) {
	var pages []nav.TrackerHistory
	q.PageDays, q.CompactIssues, q.PerformanceFrom = 93, true, q.From
	_, err := r.trackerHistory(ctx, tenant, actor, q, &pages)
	return pages, err
}

// Persist the per-account clean amounts before combining accounts or applying
// reporting FX. A narrower view can reuse them but must compute its own flows,
// quantities, completeness, coverage and boundary exclusions.
type trackerHolding struct {
	Quantity string   `json:"q"`
	Currency string   `json:"c,omitempty"`
	Native   *big.Rat `json:"n,omitempty"`
	Issues   []string `json:"i,omitempty"`
}
type trackerDayStore struct {
	tenant, actor, scope, holdings string
	versions                       map[string]int64
	saveHoldings                   bool
}

func newTrackerDayStore(ctx context.Context, tx pgx.Tx, tenant, actor string, q nav.TrackerHistoryRequest, heads []d.InvestmentLedger, zero map[string]bool) (*trackerDayStore, error) {
	// A new trade changes the ledger sequence, but days before it are reusable.
	// Opening resets or a different book interpretation can change earlier dates.
	books := slices.Clone(heads)
	for i := range books {
		books[i].Version = 0
	}
	h := investmentHash([]any{"positions-v1", books})
	s := &trackerDayStore{tenant: tenant, actor: actor, holdings: h, versions: map[string]int64{}, saveHoldings: len(q.InstrumentKeys) == 0 && len(q.GroupIDs) == 0}
	s.scope = investmentHash([]any{"tracker-day-v1", h, zero, q.InstrumentKeys, q.GroupIDs, q.Currency, q.FXPolicyKey})
	rows, err := tx.Query(ctx, `WITH revisions AS (
 SELECT greatest(dirty_day,$2::date-1) AS day,sum(revision) AS n FROM investment_tracker_versions
 WHERE tenant_id=$1 AND dirty_day<=$3::date GROUP BY 1)
 SELECT d::date::text,(sum(coalesce(n,0)) OVER (ORDER BY d))::bigint
 FROM generate_series(($2::date-1)::timestamp,$3::date::timestamp,'1 day') d LEFT JOIN revisions ON day=d::date`, tenant, q.From, q.To)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var day string
		var rev int64
		if err = rows.Scan(&day, &rev); err != nil {
			return nil, err
		}
		s.versions[day] = rev
	}
	return s, rows.Err()
}
func (s *trackerDayStore) read(ctx context.Context, tx pgx.Tx, key, from, to string, visit func(string, []byte) error) error {
	rows, err := tx.Query(ctx, `SELECT day::text,revision,payload FROM investment_tracker_days
 WHERE tenant_id=$1 AND actor_id=$2 AND scope_key=$3 AND day BETWEEN $4::date AND $5::date ORDER BY day`, s.tenant, s.actor, key, from, to)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var day string
		var rev int64
		var raw []byte
		if err = rows.Scan(&day, &rev, &raw); err != nil {
			return err
		}
		if expected, ok := s.versions[day]; ok && expected == rev {
			if err = visit(day, raw); err != nil {
				return err
			}
		}
	}
	return rows.Err()
}
func (s *trackerDayStore) write(ctx context.Context, tx pgx.Tx, key string, dates []string, raw [][]byte) error {
	if len(dates) == 0 {
		return nil
	}
	revisions := make([]int64, len(dates))
	for i, date := range dates {
		rev, ok := s.versions[date]
		if !ok {
			return d.ErrInvestmentPrecondition
		}
		revisions[i] = rev
	}
	_, err := tx.Exec(ctx, `INSERT INTO investment_tracker_days(tenant_id,actor_id,scope_key,day,revision,payload)
 SELECT $1,$2,$3,day::date,rev,payload FROM unnest($4::text[],$5::bigint[],$6::bytea[]) AS x(day,rev,payload)
 ON CONFLICT(tenant_id,actor_id,scope_key,day) DO UPDATE SET revision=excluded.revision,payload=excluded.payload,computed_at=now()`, s.tenant, s.actor, key, dates, revisions, raw)
	return err
}

// Only the opening row carries lifetime capital. Never reuse that row as a
// regular trading day. Market gaps are classified at read time, since either
// endpoint may have been an interior day in an earlier request.
func (s *trackerDayStore) prefix(ctx context.Context, tx pgx.Tx, first, end time.Time, baseline string, out *nav.TrackerHistory) (time.Time, error) {
	if first.Format(time.DateOnly) == baseline {
		err := s.read(ctx, tx, s.scope+"/opening", baseline, baseline, func(day string, raw []byte) error {
			var p nav.TrackerHistoryPoint
			if json.Unmarshal(raw, &p) == nil && p.Date == day {
				out.Baseline = &p
			}
			return nil
		})
		if err != nil || out.Baseline == nil {
			return first, err
		}
		first = first.AddDate(0, 0, 1)
	}
	err := s.read(ctx, tx, s.scope, first.Format(time.DateOnly), end.Format(time.DateOnly), func(day string, raw []byte) error {
		if day != first.Format(time.DateOnly) {
			return nil
		}
		var p nav.TrackerHistoryPoint
		if json.Unmarshal(raw, &p) != nil || p.Date != day {
			return nil
		}
		out.Points = append(out.Points, p)
		first = first.AddDate(0, 0, 1)
		return nil
	})
	return first, err
}
func (s *trackerDayStore) save(ctx context.Context, tx pgx.Tx, from time.Time, out nav.TrackerHistory, holdings map[string]map[string]trackerHolding) error {
	first := from.Format(time.DateOnly)
	if p := out.Baseline; p != nil && p.Date >= first {
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		if err = s.write(ctx, tx, s.scope+"/opening", []string{p.Date}, [][]byte{raw}); err != nil {
			return err
		}
	}
	var days, dates []string
	var data, positions [][]byte
	for _, p := range out.Points {
		if p.Date < first {
			continue
		}
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		days = append(days, p.Date)
		data = append(data, raw)
	}
	for day, h := range holdings {
		raw, err := json.Marshal(h)
		if err != nil {
			return err
		}
		dates = append(dates, day)
		positions = append(positions, raw)
	}
	if err := s.write(ctx, tx, s.holdings, dates, positions); err != nil {
		return err
	}
	return s.write(ctx, tx, s.scope, days, data)
}

func addTrackerAmount(amounts map[string]calc.ExactComponent, key, currency string, value *big.Rat) error {
	if old, ok := amounts[key]; ok {
		if old.Currency != currency {
			return d.ErrInvestmentPrecondition
		}
		value = new(big.Rat).Add(value, old.Amount)
	}
	amounts[key] = calc.ExactComponent{ID: key, Currency: currency, Amount: value}
	return nil
}
