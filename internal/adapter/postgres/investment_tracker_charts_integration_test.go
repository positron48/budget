package postgres

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

func TestTrackerChartProjectionSurvivesRestartAndIsBounded(t *testing.T) {
	pool, done := withPg(t)
	defer done()
	ctx, tenant, actor := acceptanceOwner(t, pool)
	repo := NewMarketDataRepo(pool)
	basis := strings.Repeat("a", 64)
	for i := 0; i < 30; i++ {
		if err := repo.SaveTrackerChart(ctx, tenant, actor, fmt.Sprintf("%064x", i), basis, []byte("request"), []byte("daily-facts"), true); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	if err := pool.DB.QueryRow(ctx, `SELECT count(*) FROM investment_tracker_charts WHERE tenant_id=$1`, tenant).Scan(&n); err != nil || n != 24 {
		t.Fatal("unbounded projections", n, err)
	}
	repo = NewMarketDataRepo(pool)
	key := fmt.Sprintf("%064x", 29)
	raw, err := repo.ReadTrackerChart(ctx, tenant, actor, key, basis)
	if err != nil || string(raw) != "daily-facts" {
		t.Fatal("restart lost projection", err)
	}
	raw, err = repo.ReadTrackerChart(ctx, tenant, actor, key, strings.Repeat("b", 64))
	if err != nil || len(raw) != 0 {
		t.Fatal("stale basis returned", err)
	}
	if _, err = pool.DB.Exec(ctx, `UPDATE investment_tracker_charts SET computed_at=now()-interval '25 hours'`); err != nil {
		t.Fatal(err)
	}
	raw, err = repo.ReadTrackerChart(ctx, tenant, actor, key, basis)
	if err != nil || len(raw) == 0 {
		t.Fatal("unchanged projection expired overnight", err)
	}
	for i := range 15 {
		if _, err = repo.RequestTrackerView(ctx, tenant, actor, fmt.Sprintf("%064x", i), []byte("request"), true); err != nil {
			t.Fatal(err)
		}
	}
	if err = pool.DB.QueryRow(ctx, `SELECT count(*) FROM investment_tracker_views WHERE tenant_id=$1`, tenant).Scan(&n); err != nil || n != 12 {
		t.Fatal("unbounded schedules", n, err)
	}
	job, err := NewMarketDataRepo(pool).ClaimTrackerView(ctx)
	if err != nil || job == nil || job.Attempts != 1 {
		t.Fatal("lease", job, err)
	}
	if n, err = repo.RequestTrackerView(ctx, tenant, actor, job.Key, job.Request, true); err != nil || n != 1 {
		t.Fatal("lease lost on poll", err)
	}
	if err = repo.FinishTrackerView(ctx, *job, true); err != nil {
		t.Fatal(err)
	}
	if err = pool.DB.QueryRow(ctx, `SELECT count(*) FROM investment_tracker_views WHERE tenant_id=$1 AND due_at>now() AND attempts=0`, tenant).Scan(&n); err != nil || n != 1 {
		t.Fatal("not scheduled for refresh", n, err)
	}
	// Exercise the exact indexed update/read shape, without touching source facts.
	rows, err := pool.DB.Query(context.Background(), `EXPLAIN UPDATE investment_tracker_charts SET requested_at=now()
 WHERE tenant_id=$1 AND actor_id=$2 AND scope_key=$3 AND basis_key=$4 RETURNING projection`, tenant, actor, key, basis)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var line string
		if err = rows.Scan(&line); err != nil {
			t.Fatal(err)
		}
		t.Log(line)
	}
	if err = rows.Err(); err != nil {
		t.Fatal(err)
	}
}
