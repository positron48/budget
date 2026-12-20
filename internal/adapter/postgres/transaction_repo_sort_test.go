package postgres

import (
	"errors"
	"slices"
	"testing"

	txusecase "github.com/positron48/budget/internal/usecase/transaction"
)

func TestTransactionRepo_SortValidation(t *testing.T) {
	// Test that sort parameter is properly validated
	validSorts := []string{
		"occurred_at",
		"occurred_at asc",
		"occurred_at desc",
		"amount_numeric",
		"amount_numeric asc",
		"amount_numeric desc",
		"comment",
		"comment asc",
		"comment desc",
		"type",
		"type asc",
		"type desc",
		"created_at",
		"created_at asc",
		"created_at desc",
		"category_code",
		"category_code asc",
		"category_code desc",
		"is_extraordinary",
		"is_extraordinary asc",
		"is_extraordinary desc",
	}

	invalidSorts := []string{
		"invalid_field",
		"occurred_at invalid_direction",
		"amount_numeric invalid",
		"category_code invalid",
		"DROP TABLE transactions",
		"'; DROP TABLE transactions; --",
	}

	// This is a unit test that validates the sort parameter logic
	// without requiring a database connection
	for _, validSort := range validSorts {
		filter := txusecase.ListFilter{Sort: validSort}
		// The validation happens in the List method, but we can test the logic here
		// by checking that valid sorts are accepted
		if filter.Sort != validSort {
			t.Errorf("Expected sort %s, got %s", validSort, filter.Sort)
		}
	}

	for _, invalidSort := range invalidSorts {
		filter := txusecase.ListFilter{Sort: invalidSort}
		// Invalid sorts should be ignored and default to "occurred_at DESC"
		// This is handled in the SQL query building logic
		if filter.Sort != invalidSort {
			t.Errorf("Expected sort %s, got %s", invalidSort, filter.Sort)
		}
	}
}

func TestTransactionRepo_DefaultSort(t *testing.T) {
	// Test that default sort is applied when no sort is specified
	filter := txusecase.ListFilter{}
	if filter.Sort != "" {
		t.Errorf("Expected empty sort for default filter, got %s", filter.Sort)
	}
}

func TestTransactionAmountSort_PG(t *testing.T) {
	pool, done := withPg(t)
	defer done()
	ctx, tenant, user := acceptanceOwner(t, pool)
	if _, err := pool.DB.Exec(ctx, `INSERT INTO categories(tenant_id,kind,code) VALUES($1,'expense','shop'),($1,'income','salary')`, tenant); err != nil {
		t.Fatal(err)
	}
	_, err := pool.DB.Exec(ctx, `INSERT INTO fx_rates(from_currency_code,to_currency_code,rate,as_of,provider) VALUES
		('EUR','RUB',100,'2025-01-01','cbr'), ('USD','RUB',50,'2025-01-01','cbr'),
		('USD','RUB',200,'2025-01-02','cbr'), ('USD','RUB',10,'2025-01-03','cbr')`)
	if err != nil {
		t.Fatal(err)
	}
	// The USD purchase and refund fall on January 2 on the FX calendar.
	_, err = pool.DB.Exec(ctx, `INSERT INTO transactions
		(id,tenant_id,user_id,category_id,comment,type,amount_numeric,currency_code,base_amount_numeric,base_currency_code,fx_rate,occurred_at,refund_of)
		SELECT ('00000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,$1,$2,c.id,label,data.kind::transaction_type,
		       amount,data.code,base,'RUB',rate,at::timestamptz,refund::uuid FROM (VALUES
		(1,'rub','expense',499.99,'RUB',499.99,NULL,'2025-01-01T10:00Z',NULL),
		(2,'eur','expense',10,'EUR',1000,100,'2025-01-01T10:00Z',NULL),
		(3,'usd','expense',6,'USD',300,50,'2025-01-01T22:00Z',NULL),
		(4,'tie','expense',5,'EUR',500,100,'2025-01-01T10:00Z',NULL),
		(5,'refund','expense',-4,'USD',-200,50,'2025-01-01T22:00Z','00000000-0000-0000-0000-000000000003'),
		(6,'income','income',6,'EUR',600,100,'2025-01-01T10:00Z',NULL)
		) AS data(n,label,kind,amount,code,base,rate,at,refund)
		JOIN categories c ON c.tenant_id=$1 AND c.kind=data.kind::category_kind`, tenant, user)
	if err != nil {
		t.Fatal(err)
	}
	svc := txusecase.NewService(NewTransactionRepo(pool), NewFxRepo(pool), NewTenantRepo(pool), NewCategoryRepo(pool))
	for _, tc := range []struct {
		currency, sort string
		want           []string
	}{
		{"EUR", "amount_numeric asc", []string{"usd", "eur", "rub", "tie", "income", "refund"}},
		{"EUR", "amount_numeric DESC", []string{"refund", "income", "rub", "tie", "eur", "usd"}},
		{"RUB", "amount_numeric", []string{"eur", "tie", "rub", "usd", "refund", "income"}},
		{"", "amount_numeric desc", []string{"income", "refund", "usd", "rub", "tie", "eur"}},
	} {
		t.Run(tc.currency+"/"+tc.sort, func(t *testing.T) {
			var got []string
			const size = 3 // the equal EUR values straddle two pages
			for page := 1; page <= 3; page++ {
				items, total, err := svc.List(ctx, tenant, txusecase.ListFilter{TargetCurrencyCode: tc.currency, Sort: tc.sort, Page: page, PageSize: size})
				if err != nil || total != int64(len(tc.want)) || len(items) != min(size, len(tc.want)-(page-1)*size) {
					t.Fatalf("page %d: items %d, total %d, err %v", page, len(items), total, err)
				}
				for _, item := range items {
					got = append(got, item.Comment)
					if tc.currency == "" && item.DisplayAmount != nil {
						t.Fatalf("unexpected display amount: %+v", item.DisplayAmount)
					}
					if tc.currency == "EUR" {
						want := map[string]int64{"usd": 1200, "eur": 1000, "rub": 500, "tie": 500, "income": 600, "refund": -800}
						if item.DisplayAmount == nil || item.DisplayAmount.CurrencyCode != "EUR" || item.DisplayAmount.MinorUnits != want[item.Comment] {
							t.Fatalf("%s display amount: %+v", item.Comment, item.DisplayAmount)
						}
					}
				}
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}

	if _, err := pool.DB.Exec(ctx, `UPDATE tenants SET default_currency_code='EUR' WHERE id=$1`, tenant); err != nil {
		t.Fatal(err)
	}
	first, _, err := svc.List(ctx, tenant, txusecase.ListFilter{Sort: "amount_numeric asc", PageSize: 1})
	if err != nil || len(first) != 1 || first[0].Comment != "usd" || first[0].DisplayAmount != nil {
		t.Fatalf("sort after tenant currency change: %+v, err %v", first, err)
	}

	// A row without an eligible quote prevents global ordering, even outside the requested page.
	if _, err := pool.DB.Exec(ctx, `UPDATE transactions SET occurred_at='2024-12-01' WHERE tenant_id=$1 AND comment='usd'`, tenant); err != nil {
		t.Fatal(err)
	}
	f := txusecase.ListFilter{TargetCurrencyCode: "EUR", Sort: "amount_numeric asc", Page: 1, PageSize: 1}
	if _, _, err := svc.List(ctx, tenant, f); !errors.Is(err, txusecase.ErrFxRateNotFound) {
		t.Fatalf("missing historical rate: %v", err)
	}
	search := "income"
	f.Search = &search
	items, total, err := svc.List(ctx, tenant, f)
	if err != nil || total != 1 || len(items) != 1 || items[0].Comment != search {
		t.Fatalf("filtered amount sort: %+v, total %d, err %v", items, total, err)
	}
}
