package postgres

import (
	"context"
	"errors"
	"fmt"
	"github.com/jackc/pgx/v5"
	pb "github.com/positron48/budget/gen/go/budget/v1"
	grpcadapter "github.com/positron48/budget/internal/adapter/grpc"
	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/pkg/ctxutil"
	"github.com/positron48/budget/internal/usecase/asset"
	"github.com/positron48/budget/internal/usecase/transaction"
	"github.com/positron48/budget/migrations"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/fieldmaskpb"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestAssetsAccounting_PG(t *testing.T) {
	pool, cleanup := withPg(t)
	defer cleanup()
	ctx := context.Background()
	repo := NewAssetRepo(pool)
	txRepo := NewTransactionRepo(pool)
	exRepo := NewCurrencyExchangeRepo(pool)
	var tenant, user, cat, foreign string
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	must(pool.DB.QueryRow(ctx, `INSERT INTO tenants(name,default_currency_code) VALUES('Assets','RUB') RETURNING id`).Scan(&tenant))
	must(pool.DB.QueryRow(ctx, `INSERT INTO tenants(name,default_currency_code) VALUES('Foreign','RUB') RETURNING id`).Scan(&foreign))
	must(pool.DB.QueryRow(ctx, `INSERT INTO users(email,password_hash) VALUES($1,'test') RETURNING id`, fmt.Sprintf("assets-%d@example.com", time.Now().UnixNano())).Scan(&user))
	must(pool.DB.QueryRow(ctx, `INSERT INTO categories(tenant_id,kind,code) VALUES($1,'expense','asset-test') RETURNING id`, tenant).Scan(&cat))
	ctx = ctxutil.WithUserID(ctxutil.WithTenantID(ctx, tenant), user)
	svc := asset.NewService(repo, NewFxRepo(pool), NewTenantRepo(pool))
	opening := time.Now().Add(-48 * time.Hour).Truncate(time.Microsecond)
	create := func(name, kind string, amount int64) domain.AssetAccount {
		t.Helper()
		fixed := ""
		if kind == "investment" || kind == "deposit" || kind == "property" {
			fixed = "RUB"
		}
		a, err := svc.CreateAccount(ctx, domain.AssetAccount{TenantID: tenant, Name: name, Kind: kind, FixedCurrencyCode: fixed}, []domain.AssetSnapshot{{TenantID: tenant, UserID: user, Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: amount}, AsOf: opening}}, "")
		must(err)
		return a
	}
	bank := create("Bank", "bank", 100000)
	cash := create("Cash", "cash", 10000)
	investment := create("Broker", "investment", 900000)
	balance := func(id, code string) int64 {
		t.Helper()
		a, err := repo.GetAccount(ctx, tenant, id, time.Now())
		must(err)
		for _, b := range a.Balances {
			if b.Amount.CurrencyCode == code {
				return b.Amount.MinorUnits
			}
		}
		t.Fatalf("missing currency %s", code)
		return 0
	}
	assertBalance := func(id string, want int64) {
		t.Helper()
		if got := balance(id, "RUB"); got != want {
			t.Fatalf("balance %s = %d; want %d", id, got, want)
		}
	}
	expense := func(id string, amount int64, at time.Time, key string) (domain.Transaction, error) {
		return txRepo.Create(ctx, domain.Transaction{TenantID: tenant, UserID: user, CategoryID: cat, Type: domain.TransactionTypeExpense, Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: amount}, BaseAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: amount}, OccurredAt: at, AssetAccountID: id, RequestKey: key})
	}
	t.Run("purchase refunds retain one credit per request and cap concurrent refunds", func(t *testing.T) {
		refundAccount := create("Refunds", "bank", 10000)
		bought, err := expense(refundAccount.ID, 8000, opening.Add(time.Hour), "")
		must(err)
		service := transaction.NewService(txRepo, NewFxRepo(pool), NewTenantRepo(pool), NewCategoryRepo(pool))
		at := opening.Add(2 * time.Hour)
		refund := func(key string, amount int64) (domain.Transaction, error) {
			c := ctxutil.WithFinancialRequest(ctx, key, []any{bought.ID, amount, at})
			return service.PurchaseRefund(c, tenant, user, bought.ID, domain.Money{CurrencyCode: "RUB", MinorUnits: amount}, at, nil, "")
		}
		first, err := refund("partial", 2500)
		must(err)
		replay, err := refund("partial", 2500)
		must(err)
		if replay.ID != first.ID || first.RefundOf != bought.ID || first.Amount.MinorUnits != -2500 {
			t.Fatal("incorrect refund or replay")
		}
		assertBalance(refundAccount.ID, 4500)
		for _, target := range []string{"", "RUB"} {
			inc, exp, e := service.Totals(ctx, tenant, transaction.ListFilter{From: &at, TargetCurrencyCode: target})
			must(e)
			if inc.MinorUnits != 0 || exp.MinorUnits != -2500 {
				t.Fatalf("refund-only totals: %+v %+v", inc, exp)
			}
		}
		history, _, e := repo.ListAccountHistory(ctx, tenant, refundAccount.ID, 1, 10)
		must(e)
		if history[0].Kind != "refund" || history[0].Amount.MinorUnits != 2500 {
			t.Fatal("refund absent from account history")
		}
		results := make(chan error, 2)
		for _, key := range []string{"rest-1", "rest-2"} {
			go func() { _, e := refund(key, 5500); results <- e }()
		}
		e1, e2 := <-results, <-results
		if (e1 == nil) == (e2 == nil) {
			t.Fatalf("concurrent refunds: %v, %v", e1, e2)
		}
		assertBalance(refundAccount.ID, 10000)
		read, err := txRepo.Get(ctx, bought.ID)
		must(err)
		if read.RefundedMinorUnits != 8000 {
			t.Fatal("incorrect purchase total")
		}
		for _, sort := range []string{"category_code asc", "occurred_at desc"} {
			items, _, e := txRepo.List(ctx, tenant, transaction.ListFilter{CategoryIDs: []string{cat}, Sort: sort})
			must(e)
			if len(items) != 3 {
				t.Fatalf("refund list: %d", len(items))
			}
		}
		if err := txRepo.Delete(ctx, bought.ID); err == nil {
			t.Fatal("removed purchase with refunds")
		}
		must(txRepo.Delete(ctx, first.ID))
		assertBalance(refundAccount.ID, 7500)
	})
	t.Run("personal currency defaults and independent edits", func(t *testing.T) {
		bakai := create("Bakai", "bank", 0)
		santander := create("Santander", "bank", 0)
		for a, currency := range map[string]string{bakai.ID: "USD", santander.ID: "EUR"} {
			_, err := repo.CreateSnapshot(ctx, domain.AssetSnapshot{TenantID: tenant, AccountID: a, UserID: user, Kind: "opening", Amount: domain.Money{CurrencyCode: currency}, AsOf: opening}, "")
			must(err)
		}
		var second string
		must(pool.DB.QueryRow(ctx, `INSERT INTO users(email,password_hash) VALUES('other-accounts@example.com','test') RETURNING id`).Scan(&second))
		_, err := pool.DB.Exec(ctx, `INSERT INTO user_tenants(tenant_id,user_id) VALUES($1,$2),($1,$3),($4,$2)`, tenant, user, second, foreign)
		must(err)
		must(svc.SetDefaultTransactionAccount(ctx, tenant, user, "USD", bakai.ID))
		must(svc.SetDefaultTransactionAccount(ctx, tenant, user, "EUR", santander.ID))
		if err := svc.SetDefaultTransactionAccount(ctx, tenant, user, "USD", santander.ID); err == nil {
			t.Fatal("accepted incompatible currency")
		}
		if err := svc.SetDefaultTransactionAccount(ctx, foreign, user, "USD", bakai.ID); err == nil {
			t.Fatal("accepted another tenant's account")
		}
		if err := svc.SetDefaultTransactionAccount(ctx, tenant, user, "RUB", investment.ID); err == nil {
			t.Fatal("accepted investment")
		}
		for _, scope := range [][2]string{{tenant, user}, {tenant, second}, {foreign, user}} {
			options, err := svc.ListTransactionAccounts(ctx, scope[0], scope[1])
			must(err)
			defaults := map[string]string{}
			for _, a := range options {
				if a.IsDefault {
					defaults[a.CurrencyCode] = a.AccountID
				}
			}
			if scope == [2]string{tenant, user} {
				if len(defaults) != 2 || defaults["USD"] != bakai.ID || defaults["EUR"] != santander.ID {
					t.Fatalf("defaults: %v", defaults)
				}
			} else if len(defaults) != 0 {
				t.Fatalf("foreign defaults: %v", defaults)
			}
		}
		tx := domain.Transaction{TenantID: tenant, UserID: user, CategoryID: cat, Type: domain.TransactionTypeExpense, Amount: domain.Money{CurrencyCode: "USD", MinorUnits: 500}, BaseAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 500}, OccurredAt: opening.Add(time.Hour), UseDefaultAssetAccount: true, RequestKey: "default-usd"}
		saved, err := txRepo.Create(ctx, tx)
		must(err)
		if saved.AssetAccountID != bakai.ID || saved.AssetAccountName != "Bakai" || balance(bakai.ID, "USD") != -500 {
			t.Fatalf("wrong USD account: %+v", saved)
		}
		must(svc.SetDefaultTransactionAccount(ctx, tenant, user, "USD", ""))
		again, err := txRepo.Create(ctx, tx)
		must(err)
		if again.ID != saved.ID || again.AssetAccountID != bakai.ID || balance(bakai.ID, "USD") != -500 {
			t.Fatal("replay changed the operation")
		}
		tx.Amount.CurrencyCode = "EUR"
		tx.RequestKey = ""
		tx.Type = domain.TransactionTypeIncome
		credit, err := txRepo.Create(ctx, tx)
		must(err)
		if credit.AssetAccountID != santander.ID || balance(santander.ID, "EUR") != 500 {
			t.Fatal("income missed default")
		}
		tx.UserID = second
		other, err := txRepo.Create(ctx, tx)
		must(err)
		if other.AssetAccountID != "" {
			t.Fatal("other user's transaction matched a default")
		}
		tx.UserID = user
		tx.UseDefaultAssetAccount = false
		without, err := txRepo.Create(ctx, tx)
		must(err)
		if without.AssetAccountID != "" {
			t.Fatal("explicit no account ignored")
		}
		// An account edit and an independent edit from another screen must both survive.
		results := make(chan error, 2)
		for _, patch := range []func(*domain.Transaction){func(tx *domain.Transaction) { tx.AssetAccountID = "" }, func(tx *domain.Transaction) { tx.Comment = "edited" }} {
			go func(patch func(*domain.Transaction)) {
				_, e := txRepo.Edit(ctx, saved.ID, func(_ context.Context, tx *domain.Transaction) error { patch(tx); return nil })
				results <- e
			}(patch)
		}
		must(<-results)
		must(<-results)
		after, err := txRepo.Get(ctx, saved.ID)
		must(err)
		if after.Comment != "edited" || after.AssetAccountID != "" || balance(bakai.ID, "USD") != 0 {
			t.Fatal("lost a partial edit or movement")
		}
		must(svc.SetDefaultTransactionAccount(ctx, tenant, user, "USD", bakai.ID))
		_, err = svc.SetArchived(ctx, tenant, bakai.ID, bakai.Version, true)
		must(err)
		tx.Type = domain.TransactionTypeExpense
		tx.UseDefaultAssetAccount = true
		tx.Amount.CurrencyCode = "USD"
		after, err = txRepo.Create(ctx, tx)
		must(err)
		if after.AssetAccountID != "" {
			t.Fatal("archived account used")
		}
	})
	t.Run("transaction lifecycle and replay", func(t *testing.T) {
		at := opening.Add(time.Hour)
		first, err := expense(bank.ID, 1000, at, "expense-key")
		must(err)
		second, err := expense(bank.ID, 1000, at, "expense-key")
		must(err)
		if first.ID != second.ID {
			t.Fatal("idempotency created a second expense")
		}
		assertBalance(bank.ID, 99000)
		if _, err = expense(bank.ID, 2000, at, "expense-key"); !errors.Is(err, domain.ErrIdempotencyConflict) {
			t.Fatalf("reused key: %v", err)
		}
		first.Amount.MinorUnits = 2000
		first.AssetAccountID = cash.ID
		first, err = txRepo.Update(ctx, first)
		must(err)
		assertBalance(bank.ID, 100000)
		assertBalance(cash.ID, 8000)
		bad := first
		bad.Amount.CurrencyCode = "USD"
		if _, err = txRepo.Update(ctx, bad); !errors.Is(err, domain.ErrAssetPrecondition) {
			t.Fatalf("uninitialized currency: %v", err)
		}
		assertBalance(cash.ID, 8000)
		must(txRepo.Delete(ctx, first.ID))
		assertBalance(cash.ID, 10000)
		_, err = expense("", 1234, at, "")
		must(err)
		assertBalance(bank.ID, 100000)
	})
	t.Run("checkpoints and time boundaries", func(t *testing.T) {
		checkpoint := time.Now().Add(-12 * time.Hour).Truncate(time.Microsecond)
		snap, err := svc.CreateSnapshot(ctx, domain.AssetSnapshot{TenantID: tenant, AccountID: bank.ID, UserID: user, Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: 50000}, Kind: "reconciliation", AsOf: checkpoint}, "")
		must(err)
		old, err := expense(bank.ID, 9999, checkpoint.Add(-time.Hour), "")
		must(err)
		assertBalance(bank.ID, 50000)
		current, err := expense(bank.ID, 2000, checkpoint.Add(time.Hour), "")
		must(err)
		assertBalance(bank.ID, 48000)
		same, err := expense(bank.ID, 777, checkpoint, "")
		must(err)
		history, _, err := repo.ListAccountHistory(ctx, tenant, bank.ID, 1, 25)
		must(err)
		found := false
		for _, h := range history {
			if h.SourceID == snap.ID {
				found = true
				if h.CalculatedAmount == nil || h.CalculatedAmount.MinorUnits != 89224 {
					t.Fatalf("calculated checkpoint = %+v", h.CalculatedAmount)
				}
			}
		}
		if !found {
			t.Fatal("checkpoint missing in history")
		}
		assertBalance(bank.ID, 48000)
		future, err := expense(bank.ID, 1000, time.Now().Add(time.Hour), "")
		must(err)
		assertBalance(bank.ID, 48000)
		old.OccurredAt = checkpoint.Add(2 * time.Hour)
		_, err = txRepo.Update(ctx, old)
		must(err)
		assertBalance(bank.ID, 38001)
		must(txRepo.Delete(ctx, old.ID))
		assertBalance(bank.ID, 48000)
		snap.Amount.MinorUnits = 40000
		updated, err := svc.UpdateSnapshot(ctx, snap)
		must(err)
		assertBalance(bank.ID, 38000)
		if _, err = svc.UpdateSnapshot(ctx, snap); !errors.Is(err, domain.ErrAssetConflict) {
			t.Fatalf("stale snapshot: %v", err)
		}
		must(svc.DeleteSnapshot(ctx, tenant, updated.ID, updated.Version))
		assertBalance(bank.ID, 97223)
		must(txRepo.Delete(ctx, current.ID))
		must(txRepo.Delete(ctx, same.ID))
		must(txRepo.Delete(ctx, future.ID))
		assertBalance(bank.ID, 100000)
	})
	t.Run("transfers valuation exchanges and atomic rollback", func(t *testing.T) {
		request := domain.AssetTransfer{TenantID: tenant, UserID: user, FromAccountID: bank.ID, ToAccountID: investment.ID, FromAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 10000}, ToAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 10000}, OccurredAt: time.Now().Add(-time.Hour).Truncate(time.Second).Add(123456789 * time.Nanosecond), RequestKey: "transfer-key"}
		transfer, err := svc.CreateTransfer(ctx, request)
		must(err)
		assertBalance(bank.ID, 90000)
		assertBalance(investment.ID, 910000)
		if !transfer.OccurredAt.Equal(request.OccurredAt.Truncate(time.Microsecond)) {
			t.Fatal("stored transfer timestamp must use PostgreSQL microsecond precision")
		}
		// A retry repeats the original request, not the rounded database response.
		_, err = svc.CreateTransfer(ctx, request)
		must(err)
		changed := request
		changed.OccurredAt = changed.OccurredAt.Add(time.Nanosecond)
		if _, err = svc.CreateTransfer(ctx, changed); !errors.Is(err, domain.ErrIdempotencyConflict) {
			t.Fatalf("changed request timestamp: %v", err)
		}
		assertBalance(bank.ID, 90000)
		valuation, err := svc.CreateSnapshot(ctx, domain.AssetSnapshot{TenantID: tenant, AccountID: investment.ID, UserID: user, Kind: "valuation", Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: 930000}, AsOf: time.Now().Add(-30 * time.Minute)}, "")
		must(err)
		assertBalance(investment.ID, 930000)
		must(svc.DeleteSnapshot(ctx, tenant, valuation.ID, valuation.Version))
		assertBalance(investment.ID, 910000)
		transfer.FromAmount.MinorUnits = 20000
		transfer.ToAmount.MinorUnits = 20000
		transfer, err = svc.UpdateTransfer(ctx, transfer)
		must(err)
		assertBalance(bank.ID, 80000)
		assertBalance(investment.ID, 920000)
		must(svc.DeleteTransfer(ctx, tenant, transfer.ID, transfer.Version))
		assertBalance(bank.ID, 100000)
		assertBalance(investment.ID, 900000)
		_, err = svc.CreateSnapshot(ctx, domain.AssetSnapshot{TenantID: tenant, AccountID: cash.ID, UserID: user, Kind: "opening", Amount: domain.Money{CurrencyCode: "USD"}, AsOf: opening}, "")
		must(err)
		exchange, err := exRepo.Create(ctx, domain.CurrencyExchange{TenantID: tenant, UserID: user, FromAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 9000}, ToAmount: domain.Money{CurrencyCode: "USD", MinorUnits: 100}, FromAssetAccountID: cash.ID, ToAssetAccountID: cash.ID, OccurredAt: opening.Add(time.Hour)})
		must(err)
		assertBalance(cash.ID, 1000)
		if balance(cash.ID, "USD") != 100 {
			t.Fatal("exchange credit missing")
		}
		exchange.FromAmount.MinorUnits = 4500
		exchange.ToAmount.MinorUnits = 50
		exchange.PreserveAssetAccounts = true
		exchange.FromAssetAccountID = ""
		exchange.ToAssetAccountID = ""
		exchange, err = exRepo.Update(ctx, exchange)
		must(err)
		assertBalance(cash.ID, 5500)
		must(exRepo.Delete(ctx, tenant, exchange.ID))
		assertBalance(cash.ID, 10000)
		if balance(cash.ID, "USD") != 0 {
			t.Fatal("exchange delete left credit")
		}
		// Fail the second ledger insert after the first one has succeeded.
		_, err = pool.DB.Exec(ctx, `CREATE FUNCTION fail_asset_credit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.leg='to' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_asset_credit BEFORE INSERT ON asset_movements FOR EACH ROW EXECUTE FUNCTION fail_asset_credit()`)
		must(err)
		_, err = svc.CreateTransfer(ctx, domain.AssetTransfer{TenantID: tenant, UserID: user, FromAccountID: bank.ID, ToAccountID: cash.ID, FromAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 1000}, ToAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 1000}, OccurredAt: time.Now()})
		if err == nil {
			t.Fatal("injected failure ignored")
		}
		assertBalance(bank.ID, 100000)
		assertBalance(cash.ID, 10000)
		_, err = pool.DB.Exec(ctx, `DROP TRIGGER fail_asset_credit ON asset_movements; DROP FUNCTION fail_asset_credit()`)
		must(err)
		history, total, err := repo.ListAccountHistory(ctx, tenant, bank.ID, 1, 25)
		must(err)
		if total == 0 || len(history) == 0 {
			t.Fatal("history is empty")
		}
	})
	t.Run("parallel expenses negative balances and tenant isolation", func(t *testing.T) {
		var wg sync.WaitGroup
		failures := make(chan error, 20)
		for i := 0; i < 20; i++ {
			wg.Add(1)
			go func() { defer wg.Done(); _, err := expense(bank.ID, 100, time.Now(), ""); failures <- err }()
		}
		wg.Wait()
		close(failures)
		for err := range failures {
			must(err)
		}
		assertBalance(bank.ID, 98000)
		_, err := expense(cash.ID, 20000, time.Now(), "")
		must(err)
		assertBalance(cash.ID, -10000)
		foreignCtx := ctxutil.WithTenantID(ctx, foreign)
		if _, err = repo.GetAccount(foreignCtx, foreign, bank.ID, time.Now()); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("cross-tenant account read: %v", err)
		}
		first, err := expense(bank.ID, 10, time.Now(), "")
		must(err)
		if _, err = txRepo.Get(foreignCtx, first.ID); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("cross-tenant transaction read: %v", err)
		}
		if err = txRepo.Delete(foreignCtx, first.ID); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("cross-tenant delete: %v", err)
		}
		foreignAccount, err := repo.CreateAccount(foreignCtx, domain.AssetAccount{TenantID: foreign, Name: "Foreign", Kind: "cash"}, []domain.AssetSnapshot{{TenantID: foreign, UserID: user, Kind: "opening", Amount: domain.Money{CurrencyCode: "RUB"}, AsOf: opening}}, "")
		must(err)
		if _, err = expense(foreignAccount.ID, 100, time.Now(), ""); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("cross-tenant linking: %v", err)
		}
		if _, err = repo.SetArchived(ctx, tenant, cash.ID, cash.Version, true); !errors.Is(err, domain.ErrAssetPrecondition) {
			t.Fatalf("nonzero archive: %v", err)
		}
	})
	t.Run("archive restore delete and protected opening", func(t *testing.T) {
		empty := create("Empty", "cash", 0)
		archived, err := svc.SetArchived(ctx, tenant, empty.ID, empty.Version, true)
		must(err)
		if !archived.Archived {
			t.Fatal("archive state missing")
		}
		if _, err = expense(empty.ID, 1, time.Now(), ""); !errors.Is(err, domain.ErrAssetPrecondition) {
			t.Fatalf("archived write: %v", err)
		}
		restored, err := svc.SetArchived(ctx, tenant, empty.ID, archived.Version, false)
		must(err)
		if restored.Archived {
			t.Fatal("restore state missing")
		}
		if err = svc.DeleteEmptyAccount(ctx, tenant, empty.ID, restored.Version); !errors.Is(err, domain.ErrAssetPrecondition) {
			t.Fatalf("delete with history: %v", err)
		}
		h, _, err := repo.ListAccountHistory(ctx, tenant, empty.ID, 1, 25)
		must(err)
		must(svc.DeleteSnapshot(ctx, tenant, h[0].Snapshot.ID, h[0].Snapshot.Version))
		must(svc.DeleteEmptyAccount(ctx, tenant, empty.ID, restored.Version))
		h, _, err = repo.ListAccountHistory(ctx, tenant, bank.ID, 1, 100)
		must(err)
		for _, v := range h {
			if v.Snapshot != nil && v.Snapshot.Kind == "opening" {
				if err = svc.DeleteSnapshot(ctx, tenant, v.Snapshot.ID, v.Snapshot.Version); !errors.Is(err, domain.ErrAssetPrecondition) {
					t.Fatalf("last opening delete: %v", err)
				}
			}
		}
	})
	t.Run("property valuations and monetary isolation", func(t *testing.T) {
		before, err := svc.GetOverview(ctx, tenant, "RUB", time.Now())
		must(err)
		property := create("Apartment", "property", 1500000000)
		after, err := svc.GetOverview(ctx, tenant, "RUB", time.Now())
		must(err)
		if after.Total.MinorUnits-before.Total.MinorUnits != 1500000000 {
			t.Fatal("property missing from total")
		}
		valuation := domain.AssetSnapshot{TenantID: tenant, AccountID: property.ID, UserID: user, Kind: "valuation", Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: 1600000000}, AsOf: time.Now().Add(-time.Hour)}
		snap, err := svc.CreateSnapshot(ctx, valuation, "property-valuation")
		must(err)
		assertBalance(property.ID, 1600000000)
		for _, invalid := range []domain.AssetSnapshot{
			{Kind: "valuation", Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: -1}},
			{Kind: "reconciliation", Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: 1}},
			{Kind: "valuation", Amount: domain.Money{CurrencyCode: "USD", MinorUnits: 1}},
		} {
			invalid.TenantID, invalid.AccountID, invalid.AsOf = tenant, property.ID, time.Now().Add(-time.Minute)
			if _, err = svc.CreateSnapshot(ctx, invalid, ""); !errors.Is(err, domain.ErrAssetInvalid) {
				t.Fatalf("invalid property valuation accepted: %v", err)
			}
		}
		if _, err = svc.CreateAccount(ctx, domain.AssetAccount{TenantID: tenant, Name: "Negative", Kind: "property", FixedCurrencyCode: "RUB"}, []domain.AssetSnapshot{{Amount: domain.Money{CurrencyCode: "RUB", MinorUnits: -1}, AsOf: opening}}, ""); !errors.Is(err, domain.ErrAssetInvalid) {
			t.Fatalf("negative opening property value: %v", err)
		}
		if _, err = expense(property.ID, 100, time.Now(), ""); !errors.Is(err, domain.ErrAssetInvalid) {
			t.Fatalf("property expense accepted: %v", err)
		}
		bankBefore := balance(bank.ID, "RUB")
		for _, ids := range [][2]string{{bank.ID, property.ID}, {property.ID, bank.ID}, {"", property.ID}} {
			_, err = svc.CreateTransfer(ctx, domain.AssetTransfer{TenantID: tenant, UserID: user, FromAccountID: ids[0], ToAccountID: ids[1], FromAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 100}, ToAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 100}, OccurredAt: time.Now()})
			if !errors.Is(err, domain.ErrAssetInvalid) {
				t.Fatalf("property transfer accepted: %v", err)
			}
		}
		_, err = exRepo.Create(ctx, domain.CurrencyExchange{TenantID: tenant, UserID: user, FromAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 100}, ToAmount: domain.Money{CurrencyCode: "USD", MinorUnits: 1}, FromAssetAccountID: property.ID, ToAssetAccountID: cash.ID, OccurredAt: time.Now()})
		if !errors.Is(err, domain.ErrAssetInvalid) {
			t.Fatalf("property exchange accepted: %v", err)
		}
		assertBalance(bank.ID, bankBefore)
		assertBalance(property.ID, 1600000000)
		var movements int
		must(pool.DB.QueryRow(ctx, `SELECT count(*) FROM asset_movements WHERE account_id=$1`, property.ID).Scan(&movements))
		if movements != 0 {
			t.Fatal("property acquired monetary movements")
		}
		snap.Amount.MinorUnits = 1700000000
		snap, err = svc.UpdateSnapshot(ctx, snap)
		must(err)
		assertBalance(property.ID, 1700000000)
		if _, err = repo.GetAccount(ctxutil.WithTenantID(ctx, foreign), foreign, property.ID, time.Now()); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("property tenant isolation: %v", err)
		}
		archived, err := svc.SetArchived(ctx, tenant, property.ID, property.Version, true)
		must(err)
		after, err = svc.GetOverview(ctx, tenant, "RUB", time.Now())
		must(err)
		if after.Total != before.Total {
			t.Fatal("archived property remains in total")
		}
		if _, err = svc.UpdateSnapshot(ctx, snap); !errors.Is(err, domain.ErrAssetPrecondition) {
			t.Fatalf("archived property valuation accepted: %v", err)
		}
		_, err = svc.SetArchived(ctx, tenant, property.ID, archived.Version, false)
		must(err)
		must(svc.DeleteSnapshot(ctx, tenant, snap.ID, snap.Version))
		assertBalance(property.ID, 1500000000)
		applyMigrations(t, ctx, pool.DB)
		assertBalance(property.ID, 1500000000)
		down, err := migrations.FS.ReadFile("0011_property_assets.down.sql")
		must(err)
		if _, err = pool.DB.Exec(ctx, string(down)); err == nil {
			t.Fatal("rollback accepted with existing property")
		}
		assertBalance(property.ID, 1500000000)
	})
	t.Run("migration can be reapplied", func(t *testing.T) { applyMigrations(t, ctx, pool.DB); assertBalance(cash.ID, -10000) })
	t.Run("conditional edit moves the debit to the new currency once", func(t *testing.T) {
		card := create("First card", "bank", 10000)
		dollars, err := svc.CreateAccount(ctx, domain.AssetAccount{TenantID: tenant, Name: "Dollar card", Kind: "bank"}, []domain.AssetSnapshot{{TenantID: tenant, UserID: user, Amount: domain.Money{CurrencyCode: "USD", MinorUnits: 10000}, AsOf: opening}}, "")
		must(err)
		saved, err := expense(card.ID, 600, opening.Add(time.Hour), "")
		must(err)
		fx := NewFxRepo(pool)
		_, err = fx.UpsertRate(ctx, "USD", "RUB", "75", opening.Add(-24*time.Hour), "manual")
		must(err)
		api := grpcadapter.NewTransactionServer(transaction.NewService(txRepo, fx, NewTenantRepo(pool), NewCategoryRepo(pool)))
		req := &pb.UpdateTransactionRequest{Id: saved.ID, ExpectedSplitVersion: &saved.SplitVersion, ExpectedAssetAccountId: &card.ID,
			Transaction: &pb.Transaction{Amount: &pb.Money{CurrencyCode: "USD", MinorUnits: 602}, AssetAccountId: dollars.ID}, UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"amount", "asset_account_id"}}}
		results := make(chan error, 2)
		for range 2 {
			go func() { _, err := api.UpdateTransaction(ctx, req); results <- err }()
		}
		outcomes := map[codes.Code]int{}
		for range 2 {
			outcomes[status.Code(<-results)]++
		}
		if outcomes[codes.OK] != 1 || outcomes[codes.Aborted] != 1 {
			t.Fatalf("concurrent edits: %v", outcomes)
		}
		after, err := txRepo.Get(ctx, saved.ID)
		must(err)
		if balance(card.ID, "RUB") != 10000 || balance(dollars.ID, "USD") != 9398 || after.BaseAmount.MinorUnits != 45150 {
			t.Fatalf("incorrect balances or valuation after currency edit: %+v", after)
		}
		var movements int
		must(pool.DB.QueryRow(ctx, `SELECT COUNT(*) FROM asset_movements WHERE transaction_id=$1`, saved.ID).Scan(&movements))
		if movements != 1 {
			t.Fatalf("movements after concurrent edits: %d", movements)
		}
	})

}

func TestAssetsMigrationPreservesLegacy_PG(t *testing.T) {
	pool, cleanup := withPg(t)
	defer cleanup()
	ctx := context.Background()
	// The legacy fixture predates investments. Unwind empty dependent schemas
	// before rolling back assets; never cascade away a data-preservation guard.
	entries, e := migrations.FS.ReadDir(".")
	if e != nil {
		t.Fatal(e)
	}
	for i := len(entries) - 1; i >= 0; i-- {
		name := entries[i].Name()
		if name >= "0012" && strings.HasSuffix(name, ".down.sql") {
			sql, e := migrations.FS.ReadFile(name)
			if e != nil {
				t.Fatal(e)
			}
			if _, e = pool.DB.Exec(ctx, string(sql)); e != nil {
				t.Fatal(name, e)
			}
		}
	}

	down, err := migrations.FS.ReadFile("0010_assets.down.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.DB.Exec(ctx, string(down)); err != nil {
		t.Fatal(err)
	}
	var tenant, user, category, id string
	for _, item := range []struct {
		sql  string
		args []any
		out  *string
	}{
		{`INSERT INTO tenants(name,default_currency_code) VALUES('Legacy','RUB') RETURNING id`, nil, &tenant},
		{`INSERT INTO users(email,password_hash) VALUES('legacy-assets@example.com','test') RETURNING id`, nil, &user},
	} {
		if err = pool.DB.QueryRow(ctx, item.sql, item.args...).Scan(item.out); err != nil {
			t.Fatal(err)
		}
	}
	if err = pool.DB.QueryRow(ctx, `INSERT INTO categories(tenant_id,kind,code) VALUES($1,'expense','legacy') RETURNING id`, tenant).Scan(&category); err != nil {
		t.Fatal(err)
	}
	if err = pool.DB.QueryRow(ctx, `INSERT INTO transactions(tenant_id,user_id,category_id,type,amount_numeric,currency_code,base_amount_numeric,base_currency_code,occurred_at,comment) VALUES($1,$2,$3,'expense',123.45,'RUB',123.45,'RUB',now(),'Legacy expense') RETURNING id`, tenant, user, category).Scan(&id); err != nil {
		t.Fatal(err)
	}
	if _, err = pool.DB.Exec(ctx, `INSERT INTO currency_exchanges(tenant_id,user_id,from_amount_numeric,from_currency_code,to_amount_numeric,to_currency_code,occurred_at) VALUES($1,$2,100,'USD',9000,'RUB',now())`, tenant, user); err != nil {
		t.Fatal(err)
	}
	up, err := migrations.FS.ReadFile("0010_assets.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = pool.DB.Exec(ctx, string(up)); err != nil {
		t.Fatal(err)
	}
	// Check the assets-only upgrade directly on its historical schema. The current
	// repository also reads recurring-payment links and requires all startup migrations.
	var amount, comment string
	var account *string
	if err = pool.DB.QueryRow(ctx, `SELECT amount_numeric::text,comment,asset_account_id::text FROM transactions WHERE tenant_id=$1 AND id=$2`, tenant, id).Scan(&amount, &comment, &account); err != nil {
		t.Fatal(err)
	}
	if amount != "123.45" || comment != "Legacy expense" || account != nil {
		t.Fatalf("assets migration changed legacy row: %s %s %v", amount, comment, account)
	}
	applyMigrations(t, ctx, pool.DB)
	tx, err := NewTransactionRepo(pool).Get(ctxutil.WithTenantID(ctx, tenant), id)
	if err != nil {
		t.Fatal(err)
	}
	if tx.Amount.MinorUnits != 12345 || tx.Comment != "Legacy expense" || tx.AssetAccountID != "" {
		t.Fatalf("legacy transaction changed: %+v", tx)
	}
	exchanges, count, err := NewCurrencyExchangeRepo(pool).List(ctx, tenant, 1, 20)
	if err != nil {
		t.Fatal(err)
	}
	if count != 1 || exchanges[0].FromAssetAccountID != "" || exchanges[0].ToAssetAccountID != "" || exchanges[0].ToAmount.MinorUnits != 900000 {
		t.Fatalf("legacy exchanges changed: %+v", exchanges)
	}
}

func TestAssetOverviewArchiveHistory_PG(t *testing.T) {
	pool, cleanup := withPg(t)
	defer cleanup()
	ctx := context.Background()
	repo := NewAssetRepo(pool)
	service := asset.NewService(repo, NewFxRepo(pool), NewTenantRepo(pool))
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	var tenant string
	must(pool.DB.QueryRow(ctx, `INSERT INTO tenants(name,default_currency_code) VALUES('Archive history','RUB') RETURNING id`).Scan(&tenant))
	beforeArchive := time.Now().Add(-time.Hour)
	account, err := service.CreateAccount(ctx, domain.AssetAccount{
		TenantID: tenant, Name: "Property", Kind: "property", FixedCurrencyCode: "RUB",
	}, []domain.AssetSnapshot{{
		TenantID: tenant,
		Amount:   domain.Money{CurrencyCode: "RUB", MinorUnits: 10000},
		AsOf:     beforeArchive.Add(-time.Hour),
	}}, "")
	must(err)

	assertOverview := func(at time.Time, want int64) {
		t.Helper()
		overview, err := service.GetOverview(ctx, tenant, "RUB", at)
		must(err)
		if overview.Total.MinorUnits != want {
			t.Fatalf("total at %v = %d, want %d", at, overview.Total.MinorUnits, want)
		}
		if want == 0 && len(overview.Accounts) != 0 ||
			want != 0 && (len(overview.Accounts) != 1 || overview.Accounts[0].Archived) {
			t.Fatalf("unexpected accounts at %v: %+v", at, overview.Accounts)
		}
	}
	assertOverview(beforeArchive, 10000)
	account, err = repo.SetArchived(ctx, tenant, account.ID, account.Version, true)
	must(err)
	var archivedAt time.Time
	must(pool.DB.QueryRow(ctx, `SELECT changed_at FROM asset_archive_history WHERE account_id=$1 AND archived`, account.ID).Scan(&archivedAt))
	assertOverview(archivedAt.Add(-time.Microsecond), 10000)
	assertOverview(archivedAt, 0)
	assertOverview(time.Time{}, 0)
	all, err := service.ListAccounts(ctx, tenant, true)
	must(err)
	if len(all) != 1 || !all[0].Archived {
		t.Fatalf("archived account not returned by the full listing: %+v", all)
	}

	_, err = repo.SetArchived(ctx, tenant, account.ID, account.Version, false)
	must(err)
	assertOverview(beforeArchive, 10000)
	assertOverview(archivedAt, 0)
	assertOverview(time.Time{}, 10000)

	// A database upgraded with an already archived account has no original date.
	down, err := migrations.FS.ReadFile("0069_asset_archive_history.down.sql")
	must(err)
	_, err = pool.DB.Exec(ctx, string(down))
	must(err)
	_, err = pool.DB.Exec(ctx, `UPDATE asset_accounts SET archived=true WHERE id=$1`, account.ID)
	must(err)
	up, err := migrations.FS.ReadFile("0069_asset_archive_history.up.sql")
	must(err)
	_, err = pool.DB.Exec(ctx, string(up))
	must(err)
	assertOverview(beforeArchive, 10000)
	assertOverview(time.Time{}, 0)
}
