package postgres

import (
	"context"
	"testing"
	"time"

	aauth "github.com/positron48/budget/internal/adapter/auth"
	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/pkg/ctxutil"
	"github.com/positron48/budget/internal/usecase/auth"
	"github.com/positron48/budget/internal/usecase/fximport"
	txuse "github.com/positron48/budget/internal/usecase/transaction"
)

type starterIdentity struct{}

func (starterIdentity) VerifyIDToken(context.Context, string) (auth.GoogleClaims, error) {
	return auth.GoogleClaims{Email: "starter@example.test", Name: "Test", Locale: "ru", EmailVerified: true}, nil
}

func TestNewBudgetFirstSteps_PG(t *testing.T) {
	pool, cleanup := withPg(t)
	defer cleanup()
	ctx := context.Background()
	svc := auth.NewService(NewUserRepo(pool), NewRefreshTokenRepo(pool), aauth.NewArgon2Hasher(), aauth.NewJWTIssuer("test"), time.Minute, time.Hour)
	svc.SetGoogleVerifier(starterIdentity{})
	user, roles, tenant, tokens, err := svc.GoogleAuth(ctx, "test", "en", "")
	if err != nil {
		t.Fatal(err)
	}
	if tenant == nil || tenant.Name != "My Budget" || user.Locale != "en" || len(roles) != 1 || roles[0].TenantID != tenant.ID || !roles[0].IsDefault || tokens.AccessToken == "" {
		t.Fatal("missing default budget, locale or session")
	}
	returning, memberships, created, _, err := svc.GoogleAuth(ctx, "test", "en", "")
	if err != nil || created != nil || returning.ID != user.ID || len(memberships) != 1 || memberships[0].TenantID != tenant.ID {
		t.Fatalf("unexpected repeat login: %v", err)
	}
	ctx = ctxutil.WithUserID(ctxutil.WithTenantID(ctx, tenant.ID), user.ID)
	categories := NewCategoryRepo(pool)
	var cafe string
	for kind, count := range map[domain.CategoryKind]int{domain.CategoryKindExpense: 6, domain.CategoryKindIncome: 2} {
		list, err := categories.List(ctx, tenant.ID, kind, false)
		if err != nil || len(list) != count {
			t.Fatalf("%s categories: got %d, err=%v", kind, len(list), err)
		}
		for _, c := range list {
			if len(c.Translations) != 2 || c.Translations[0].Locale != "en" || c.Translations[1].Locale != "ru" || c.Translations[0].Name == "" || c.Translations[1].Name == "" {
				t.Fatalf("missing translations: %+v", c)
			}
			if c.Code == "cafes" {
				cafe = c.ID
			}
		}
	}
	tenants := NewTenantRepo(pool)
	check := func(recorded, foreign bool) {
		t.Helper()
		rows, err := tenants.ListForUser(ctx, user.ID)
		if err != nil || len(rows) != 1 || rows[0].HasTransactions != recorded || rows[0].UsesForeignCurrency != foreign || rows[0].HasPayments {
			t.Fatalf("unexpected budget state: %+v, %v", rows, err)
		}
	}
	check(false, false)
	fx := NewFxRepo(pool)
	when := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)
	if err := fx.SaveCBRRates(ctx, []fximport.Quote{{Currency: "EUR", Rate: "100", Date: when}}); err != nil {
		t.Fatal(err)
	}
	service := txuse.NewService(NewTransactionRepo(pool), fx, tenants, categories)
	for _, currency := range []string{"RUB", "EUR"} {
		_, err = service.CreateForUser(ctx, tenant.ID, user.ID, domain.TransactionTypeExpense, cafe, domain.Money{CurrencyCode: currency, MinorUnits: 250}, when, "Coffee", false)
		if err != nil {
			t.Fatal(err)
		}
		check(true, currency != "RUB")
	}
}
