package postgres

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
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
	// A recent hit must complete while a different writer holds the actor lock.
	writer, err := pool.DB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = writer.Rollback(ctx) }()
	if _, err = writer.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, tenant+actor); err != nil {
		t.Fatal(err)
	}
	if _, err = writer.Exec(ctx, `SELECT 1 FROM investment_tracker_charts WHERE tenant_id=$1 FOR UPDATE`, tenant); err != nil {
		t.Fatal(err)
	}
	probe, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	if raw, err = repo.ReadTrackerChart(probe, tenant, actor, key, basis); err != nil || len(raw) == 0 {
		t.Fatal("warm read waited for writer", err)
	}
	if _, err = repo.RequestTrackerView(probe, tenant, actor, job.Key, job.Request, false); err != nil {
		t.Fatal("warm read waited for schedule", err)
	}
	if err = writer.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if ok, err := repo.HasTrackerChart(ctx, tenant, actor, key, basis); err != nil || !ok {
		t.Fatal("scheduled touch lost chart", err)
	}
	if _, err = repo.RequestTrackerView(ctx, tenant, actor, job.Key, job.Request, true); err != nil {
		t.Fatal(err)
	}
	if err = pool.DB.QueryRow(ctx, `SELECT count(*) FROM investment_tracker_views WHERE tenant_id=$1 AND due_at>now()`, tenant).Scan(&n); err != nil || n != 0 {
		t.Fatal("miss not requeued", n, err)
	}
	// Exercise the indexed read shape without touching source facts.
	rows, err := pool.DB.Query(context.Background(), `EXPLAIN SELECT projection FROM investment_tracker_charts
 WHERE tenant_id=$1 AND actor_id=$2 AND scope_key=$3 AND basis_key=$4`, tenant, actor, key, basis)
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
