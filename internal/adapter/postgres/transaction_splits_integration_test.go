package postgres

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/pkg/ctxutil"
	"github.com/positron48/budget/internal/usecase/asset"
	"github.com/positron48/budget/internal/usecase/report"
	"github.com/positron48/budget/internal/usecase/transaction"
)

func TestTransactionSplit_PG(t *testing.T) {
	pool, closeDB := withPg(t)
	defer closeDB()
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	var tenant, user, food, household, third string
	must(pool.DB.QueryRow(ctx, `INSERT INTO tenants(name,default_currency_code) VALUES('Split','EUR') RETURNING id`).Scan(&tenant))
	must(pool.DB.QueryRow(ctx, `INSERT INTO users(email,password_hash) VALUES('split@example.test','x') RETURNING id`).Scan(&user))
	for name, id := range map[string]*string{"food": &food, "household": &household, "third": &third} {
		must(pool.DB.QueryRow(ctx, `INSERT INTO categories(tenant_id,kind,code) VALUES($1,'expense',$2) RETURNING id`, tenant, name).Scan(id))
	}
	ctx = ctxutil.WithUserID(ctxutil.WithTenantID(ctx, tenant), user)
	base := time.Date(2025, 8, 10, 12, 0, 0, 0, time.UTC)
	fx := NewFxRepo(pool)
	tenants := NewTenantRepo(pool)
	cats := NewCategoryRepo(pool)
	accounts := asset.NewService(NewAssetRepo(pool), fx, tenants)
	account, err := accounts.CreateAccount(ctx, domain.AssetAccount{TenantID: tenant, Name: "Card", Kind: "bank"}, []domain.AssetSnapshot{{TenantID: tenant, UserID: user, Amount: domain.Money{CurrencyCode: "EUR", MinorUnits: 10000}, AsOf: base}}, "")
	must(err)
	repo := NewTransactionRepo(pool)
	service := transaction.NewService(repo, fx, tenants, cats)
	bought, err := service.CreateForUser(ctxutil.WithAssetAccount(ctx, account.ID), tenant, user, domain.TransactionTypeExpense, food, domain.Money{CurrencyCode: "EUR", MinorUnits: 6400}, base.Add(time.Hour), "Store", false)
	must(err)
	movement := func() (string, int64) {
		var id string
		var value int64
		must(pool.DB.QueryRow(ctx, `SELECT id,amount_minor FROM asset_movements WHERE transaction_id=$1`, bought.ID).Scan(&id, &value))
		return id, value
	}
	before, _ := movement()
	part := func(id string, n int64) domain.TransactionCategoryPart {
		return domain.TransactionCategoryPart{CategoryID: id, MinorUnits: n}
	}
	set := func(ctx context.Context, v int64, ps ...domain.TransactionCategoryPart) (domain.Transaction, error) {
		return service.SetSplit(ctx, tenant, bought.ID, v, ps)
	}
	for _, ps := range [][]domain.TransactionCategoryPart{{part(household, 6400)}, {part(household, -1)}, {part(food, 1)}, {part(household, 2), part(household, 1)}} {
		if _, e := set(ctx, 0, ps...); e == nil {
			t.Fatal("invalid split accepted")
		}
	}
	first := []domain.TransactionCategoryPart{part(household, 1500)}
	withKey := ctxutil.WithFinancialRequest(ctx, "first-split", first)
	saved, err := set(withKey, 0, first...)
	must(err)
	replayed, err := set(withKey, 0, first...)
	must(err)
	if saved.SplitVersion != 1 || replayed.SplitVersion != 1 {
		t.Fatal("unexpected version")
	}
	if _, err = set(ctx, 0, part(third, 1)); !errors.Is(err, domain.ErrAssetConflict) {
		t.Fatalf("stale split: %v", err)
	}
	id, value := movement()
	if id != before || value != -6400 {
		t.Fatal("split changed original debit")
	}
	checkTotals := func(ids []string, want int64) {
		t.Helper()
		for _, target := range []string{"EUR", ""} {
			f := transaction.ListFilter{CategoryIDs: ids, TargetCurrencyCode: target, Sort: "category_code asc"}
			_, e, err := service.Totals(ctx, tenant, f)
			must(err)
			if e.MinorUnits != want {
				t.Fatalf("category total %d, want %d", e.MinorUnits, want)
			}
		}
	}
	checkTotals([]string{food}, 4900)
	checkTotals([]string{household}, 1500)
	checkTotals([]string{food, household}, 6400)
	items, n, err := service.List(ctx, tenant, transaction.ListFilter{CategoryIDs: []string{household}, Sort: "category_code asc"})
	must(err)
	if n != 1 || len(items) != 1 || items[0].ID != bought.ID || items[0].Amount.MinorUnits != 6400 || len(items[0].CategoryParts) != 1 {
		t.Fatal("split journal filter")
	}
	reports := report.NewService(service, fx, tenants, cats)
	month, err := reports.GetMonthlySummary(ctx, tenant, time.Date(2025, 8, 1, 0, 0, 0, 0, time.UTC), time.Date(2025, 9, 1, 0, 0, 0, 0, time.UTC), "en", "EUR", false)
	must(err)
	values := map[string]int64{}
	for _, row := range month.Items {
		values[row.CategoryID] = row.Total.MinorUnits
	}
	if month.TotalExpense.MinorUnits != 6400 || values[food] != 4900 || values[household] != 1500 {
		t.Fatalf("month: %+v", month)
	}
	period, err := reports.GetSummaryReport(ctx, tenant, "2025-08-01", "2025-08-31", "en", "EUR", 0, false)
	must(err)
	for _, row := range period.Categories {
		if row.MonthlyTotals[0].MinorUnits != values[row.CategoryID] {
			t.Fatalf("period: %+v", period)
		}
	}
	_, err = service.Edit(ctx, bought.ID, func(tx *domain.Transaction) error { tx.Amount.MinorUnits = 1499; return nil }, true)
	if !errors.Is(err, domain.ErrAssetPrecondition) {
		t.Fatalf("invalid amount edit %v", err)
	}
	refund := func(n int64, category string) (domain.Transaction, error) {
		return service.PurchaseRefund(ctx, tenant, user, bought.ID, domain.Money{CurrencyCode: "EUR", MinorUnits: n}, base.Add(2*time.Hour), nil, category)
	}
	ret, err := refund(500, household)
	must(err)
	if len(ret.CategoryParts) != 1 || ret.CategoryParts[0].MinorUnits != -500 {
		t.Fatal("missing refund allocation")
	}
	checkTotals([]string{household}, 1000)
	checkTotals([]string{food}, 4900)
	if _, err = refund(1001, household); !errors.Is(err, domain.ErrAssetPrecondition) {
		t.Fatal("over-refund by category")
	}
	if _, err = set(ctx, 1); !errors.Is(err, domain.ErrAssetPrecondition) {
		t.Fatal("lost prior refund category")
	}
	full, err := refund(5900, "")
	must(err)
	checkTotals([]string{food}, 0)
	checkTotals([]string{household}, 0)
	must(service.Delete(ctx, full.ID))
	must(service.Delete(ctx, ret.ID))
	_, err = set(ctx, 1, part(household, 1200), part(third, 300))
	must(err)
	_, err = set(ctx, 2)
	must(err)
	checkTotals([]string{food}, 6400)
	checkTotals([]string{household}, 0)
	must(service.Delete(ctx, bought.ID))
}

func TestCategoryRoundingPreservesValuedTotal(t *testing.T) {
	tx := domain.Transaction{CategoryID: "A", Amount: domain.Money{MinorUnits: 6400}, CategoryParts: []domain.TransactionCategoryPart{{CategoryID: "B", MinorUnits: 1500}, {CategoryID: "C", MinorUnits: 1000}}}
	for _, n := range []int64{1, 2, 3, 6400, 76543210987654} {
		var sum int64
		for _, p := range tx.CategoryAmounts(n) {
			if p.MinorUnits < 0 {
				t.Fatal("negative share")
			}
			sum += p.MinorUnits
		}
		if sum != n {
			t.Fatal("rounding changed total")
		}
	}
}
