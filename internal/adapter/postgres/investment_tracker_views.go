package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	d "github.com/positron48/budget/internal/domain"
	nav "github.com/positron48/budget/internal/usecase/investmentvaluation"
)

// Authorize even a warm hit. The version feed includes benchmark candles,
// provider eligibility, historical FX, corrections and import/classification
// changes. Ledger heads additionally fence identity and metadata changes.
func (r *MarketDataRepo) TrackerChartBasis(ctx context.Context, tenant, actor string, q nav.TrackerHistoryRequest) (string, error) {
	var heads []byte
	var n int
	var rev int64
	err := r.pool.DB.QueryRow(ctx, `SELECT
 (SELECT count(*) FROM investment_ledgers WHERE tenant_id=$1 AND id=ANY($3::uuid[]) AND portfolio_tracking),
 (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM investment_ledgers l WHERE tenant_id=$1 AND id=ANY($3::uuid[])),
 (SELECT coalesce(sum(revision),0)::bigint FROM investment_tracker_versions WHERE tenant_id=$1 AND dirty_day<=$4::date)
 FROM user_tenants WHERE tenant_id=$1 AND user_id=$2 AND role IN ('owner','admin','member')`, tenant, actor, q.LedgerIDs, q.To).Scan(&n, &heads, &rev)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", d.ErrInvestmentForbidden
	}
	if err != nil {
		return "", err
	}
	if n != len(q.LedgerIDs) {
		return "", d.ErrInvestmentNotFound
	}
	return investmentHash([]any{heads, rev}), nil
}

// Scheduled probes need only the version. Keep large payloads in PostgreSQL
// until an authorized client actually asks to render the chart.
func (r *MarketDataRepo) HasTrackerChart(ctx context.Context, tenant, actor, scope, basis string) (bool, error) {
	var found bool
	// Maintain eviction priority off the HTTP path, at most once per day.
	err := r.pool.DB.QueryRow(ctx, `WITH touched AS (
 UPDATE investment_tracker_charts SET requested_at=now()
 WHERE tenant_id=$1 AND actor_id=$2 AND scope_key=$3 AND basis_key=$4 AND requested_at<now()-interval '1 day')
 SELECT EXISTS(SELECT 1 FROM investment_tracker_charts
 WHERE tenant_id=$1 AND actor_id=$2 AND scope_key=$3 AND basis_key=$4)`, tenant, actor, scope, basis).Scan(&found)
	return found, err
}

// Registration survives the HTTP deadline and process restarts. A polling
// client cannot move the retry deadline of a running/failed calculation.
func (r *MarketDataRepo) RequestTrackerView(ctx context.Context, tenant, actor, key string, request []byte, missing bool) (int, error) {
	// A hit or a poll of an existing job must not wait for advisory locks or
	// WAL sync. Renew interest twice a day. Missing views with no active job
	// still have to be made due immediately, even after a recent cache hit.
	var attempts int
	e := r.pool.DB.QueryRow(ctx, `SELECT attempts FROM investment_tracker_views
 WHERE tenant_id=$1 AND actor_id=$2 AND view_key=$3
 AND requested_at>now()-interval '12 hours'
 AND (NOT $4 OR attempts>0 OR due_at<=now())`, tenant, actor, key, missing).Scan(&attempts)
	if !errors.Is(e, pgx.ErrNoRows) {
		return attempts, e
	}
	tx, e := r.pool.DB.Begin(ctx)
	if e != nil {
		return 0, e
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, e = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, tenant+actor); e != nil {
		return 0, e
	}
	e = tx.QueryRow(ctx, `INSERT INTO investment_tracker_views AS v(tenant_id,actor_id,view_key,request,due_at)
 VALUES ($1,$2,$3,$4,CASE WHEN $5 THEN now() ELSE now()+interval '5 minutes' END)
 ON CONFLICT(tenant_id,actor_id,view_key) DO UPDATE SET requested_at=now(),request=excluded.request,
 due_at=CASE WHEN $5 AND v.attempts=0 THEN least(v.due_at,now()) ELSE v.due_at END
 RETURNING attempts`, tenant, actor, key, request, missing).Scan(&attempts)
	if e != nil {
		return 0, e
	}
	if _, e = tx.Exec(ctx, `DELETE FROM investment_tracker_views WHERE tenant_id=$1 AND actor_id=$2 AND view_key IN
 (SELECT view_key FROM investment_tracker_views WHERE tenant_id=$1 AND actor_id=$2 ORDER BY requested_at DESC,view_key OFFSET 12)`, tenant, actor); e != nil {
		return 0, e
	}
	return attempts, tx.Commit(ctx)
}

func (r *MarketDataRepo) ClaimTrackerView(ctx context.Context) (*nav.TrackerChartRefresh, error) {
	var v nav.TrackerChartRefresh
	err := r.pool.DB.QueryRow(ctx, `WITH job AS (SELECT tenant_id,actor_id,view_key FROM investment_tracker_views
 WHERE due_at<=now() AND requested_at>now()-interval '30 days'
 ORDER BY requested_at DESC,due_at LIMIT 1 FOR UPDATE SKIP LOCKED)
 UPDATE investment_tracker_views AS v SET due_at=now()+interval '6 minutes',attempts=attempts+1
 FROM job WHERE (v.tenant_id,v.actor_id,v.view_key)=(job.tenant_id,job.actor_id,job.view_key)
 RETURNING v.tenant_id,v.actor_id,v.view_key,v.request,v.attempts`).Scan(&v.Tenant, &v.Actor, &v.Key, &v.Request, &v.Attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &v, nil
}

func (r *MarketDataRepo) FinishTrackerView(ctx context.Context, v nav.TrackerChartRefresh, success bool) error {
	delay := 5 * time.Minute
	if !success {
		delay = time.Duration(min(300, 5*v.Attempts*v.Attempts)) * time.Second
	}
	_, err := r.pool.DB.Exec(ctx, `UPDATE investment_tracker_views SET due_at=now()+$4::interval,attempts=CASE WHEN $5 THEN 0 ELSE attempts END WHERE tenant_id=$1 AND actor_id=$2 AND view_key=$3 AND attempts=$6`, v.Tenant, v.Actor, v.Key, delay, success, v.Attempts)
	return err
}
func (r *MarketDataRepo) PruneTrackerDays(ctx context.Context) error {
	_, e := r.pool.DB.Exec(ctx, `WITH ranked AS (
 SELECT tenant_id, actor_id, scope_key, max(computed_at) newest,
 row_number() OVER (PARTITION BY tenant_id, actor_id ORDER BY max(computed_at) DESC,scope_key) AS rn
 FROM investment_tracker_days GROUP BY tenant_id,actor_id,scope_key
 ), stale AS (
 SELECT d.ctid FROM investment_tracker_days d JOIN ranked r USING(tenant_id,actor_id,scope_key)
 WHERE r.newest<now()-interval '90 days' OR r.rn>96 LIMIT 5000
 )
 DELETE FROM investment_tracker_days WHERE ctid IN (SELECT ctid FROM stale)`)
	return e
}

// Bootstrap the rolling full-history views of recent users after upgrading
// from synchronous projections. Do not copy obsolete filters or ledger IDs.
func (r *MarketDataRepo) InitialTrackerViews(ctx context.Context) ([]nav.TrackerChartSeed, error) {
	rows, err := r.pool.DB.Query(ctx, `WITH recent AS (
 SELECT DISTINCT c.tenant_id,c.actor_id FROM investment_tracker_charts c
 JOIN user_tenants u ON u.tenant_id=c.tenant_id AND u.user_id=c.actor_id AND u.role IN ('owner','admin','member')
 WHERE c.requested_at>now()-interval '60 days' AND NOT EXISTS
 (SELECT 1 FROM investment_tracker_views v WHERE v.tenant_id=c.tenant_id AND v.actor_id=c.actor_id)
 LIMIT 32)
 SELECT r.tenant_id,r.actor_id,array_agg(DISTINCT l.id::text ORDER BY l.id::text),
 min(o.occurred_at AT TIME ZONE 'Europe/Moscow')::date::text,min(f.policy_key)
 FROM recent r JOIN investment_ledgers l ON l.tenant_id=r.tenant_id AND l.portfolio_tracking
 LEFT JOIN investment_operations o ON o.tenant_id=l.tenant_id AND o.ledger_id=l.id AND o.status='posted'
 JOIN investment_fx_policies f ON f.tenant_id=r.tenant_id AND f.enabled
 JOIN investment_fx_policy_revisions p ON p.tenant_id=f.tenant_id AND p.policy_key=f.policy_key AND p.version=f.version
 WHERE p.data->>'Mode'='market'
 GROUP BY r.tenant_id,r.actor_id HAVING count(DISTINCT l.id)<=20 AND min(o.occurred_at) IS NOT NULL`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []nav.TrackerChartSeed
	for rows.Next() {
		var seed nav.TrackerChartSeed
		if err = rows.Scan(&seed.Tenant, &seed.Actor, &seed.LedgerIDs, &seed.From, &seed.Policy); err != nil {
			return nil, err
		}
		out = append(out, seed)
	}
	return out, rows.Err()
}
