package report

import (
	"context"
	"testing"
	"time"

	"github.com/positron48/budget/internal/domain"
	txuse "github.com/positron48/budget/internal/usecase/transaction"
)

type stubTxService struct{ items []domain.Transaction }

func (s stubTxService) List(ctx context.Context, tenantID string, filter txuse.ListFilter) ([]domain.Transaction, int64, error) {
	return s.items, int64(len(s.items)), nil
}

func (s stubTxService) GetDateRange(ctx context.Context, tenantID string) (earliest, latest time.Time, err error) {
	return time.Time{}, time.Time{}, nil
}

type fxRepoStub struct{}

func (fxRepoStub) GetRateAsOf(ctx context.Context, from, to string, asOf time.Time) (string, string, error) {
	return "2.0", "test", nil
}

type tRepoStub struct{ base string }

func (t tRepoStub) GetByID(ctx context.Context, id string) (domain.Tenant, error) {
	return domain.Tenant{ID: id, DefaultCurrencyCode: t.base}, nil
}

type cRepoStub struct{}

func (cRepoStub) Get(ctx context.Context, id string) (domain.Category, error) {
	return domain.Category{ID: id, Code: id, Translations: []domain.CategoryTranslation{{Locale: "en", Name: id}}}, nil
}

func (cRepoStub) GetMany(ctx context.Context, ids []string) (map[string]domain.Category, error) {
	m := map[string]domain.Category{}
	for _, id := range ids {
		m[id] = domain.Category{ID: id, Code: id, Translations: []domain.CategoryTranslation{{Locale: "en", Name: id}}}
	}
	return m, nil
}

func TestReport_MonthlySummary(t *testing.T) {
	// two expense tx in base RUB
	items := []domain.Transaction{
		{CategoryID: "food", Type: domain.TransactionTypeExpense, BaseAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 10000}, OccurredAt: time.Now()},
		{CategoryID: "books", Type: domain.TransactionTypeExpense, BaseAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 5000}, OccurredAt: time.Now()},
	}
	rep := Service{fx: fxRepoStub{}, tenants: tRepoStub{base: "RUB"}, cats: cRepoStub{}, txsvc: stubTxService{items: items}}
	sum, err := rep.GetMonthlySummary(context.Background(), "t1", time.Date(2025, 2, 1, 0, 0, 0, 0, time.UTC), time.Date(2025, 3, 1, 0, 0, 0, 0, time.UTC), "en", "", false)
	if err != nil {
		t.Fatalf("summary: %v", err)
	}
	if sum.TotalIncome.MinorUnits != 0 || sum.TotalExpense.MinorUnits != 15000 {
		t.Fatalf("unexpected sums: %+v", sum)
	}
}

func TestReport_TargetDiffersFromBase(t *testing.T) {
	// one expense in EUR base, target USD with fx 2.0
	items := []domain.Transaction{{CategoryID: "rent", Type: domain.TransactionTypeExpense, BaseAmount: domain.Money{CurrencyCode: "EUR", MinorUnits: 10000}, OccurredAt: time.Now()}}
	rep := Service{fx: fxRepoStub{}, tenants: tRepoStub{base: "EUR"}, cats: cRepoStub{}, txsvc: stubTxService{items: items}}
	sum, err := rep.GetMonthlySummary(context.Background(), "t1", time.Date(2025, 2, 1, 0, 0, 0, 0, time.UTC), time.Date(2025, 3, 1, 0, 0, 0, 0, time.UTC), "en", "USD", false)
	if err != nil {
		t.Fatalf("summary: %v", err)
	}
	if sum.TotalExpense.MinorUnits != 20000 || sum.TotalExpense.CurrencyCode != "USD" {
		t.Fatalf("conversion failed: %+v", sum)
	}
}

func TestReportsUseOriginalAmountAndPreserveSnapshot(t *testing.T) {
	items := []domain.Transaction{
		{CategoryID: "food", Type: domain.TransactionTypeExpense, Amount: domain.Money{CurrencyCode: "EUR", MinorUnits: 2000}, BaseAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 222223}, Fx: &domain.FxInfo{RateDecimal: "111.1115"}, OccurredAt: time.Date(2026, 10, 1, 12, 0, 0, 0, time.UTC)},
		{CategoryID: "food", Type: domain.TransactionTypeExpense, Amount: domain.Money{CurrencyCode: "USD", MinorUnits: 1000}, BaseAmount: domain.Money{CurrencyCode: "RUB", MinorUnits: 100000}, Fx: &domain.FxInfo{RateDecimal: "100"}, OccurredAt: time.Date(2026, 10, 2, 12, 0, 0, 0, time.UTC)},
	}
	rep := NewService(stubTxService{items: items}, fxRepoStub{}, tRepoStub{base: "RUB"}, cRepoStub{})
	for _, tc := range []struct {
		currency string
		want     int64
	}{{"EUR", 4000}, {"RUB", 322223}} {
		monthly, err := rep.GetMonthlySummary(context.Background(), "t1", time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC), time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC), "en", tc.currency, false)
		if err != nil || monthly.TotalExpense.MinorUnits != tc.want {
			t.Fatalf("monthly %+v %v", monthly, err)
		}
		report, err := rep.GetSummaryReport(context.Background(), "t1", "2026-10-01", "2026-10-31", "en", tc.currency, 0, false)
		if err != nil || report.TotalExpense.MinorUnits != tc.want || report.Categories[0].Total.MinorUnits != tc.want {
			t.Fatalf("report %+v %v", report, err)
		}
	}
}

type rangeCapture struct {
	stubTxService
	filter txuse.ListFilter
}

func (r *rangeCapture) List(_ context.Context, _ string, f txuse.ListFilter) ([]domain.Transaction, int64, error) {
	r.filter = f
	return nil, 0, nil
}
func TestMonthlyAndSummaryShareLocalCalendarBounds(t *testing.T) {
	for _, offset := range []int{-120, -180, 240} {
		capture := &rangeCapture{}
		svc := NewService(capture, fxRepoStub{}, tRepoStub{base: "RUB"}, cRepoStub{})
		start := time.Date(2026, 10, 1, 0, 0, 0, 0, time.FixedZone("client", -offset*60))
		_, err := svc.GetMonthlySummary(context.Background(), "t1", start, start.AddDate(0, 1, 0), "en", "EUR", false)
		if err != nil {
			t.Fatal(err)
		}
		monthly := capture.filter
		summary, err := svc.GetSummaryReport(context.Background(), "t1", "2026-10-01", "2026-10-31", "en", "EUR", offset, false)
		if err != nil {
			t.Fatal(err)
		}
		if !monthly.From.Equal(*capture.filter.From) || !monthly.To.Equal(*capture.filter.To) {
			t.Fatalf("offset %d monthly %v..%v summary %v..%v", offset, monthly.From, monthly.To, capture.filter.From, capture.filter.To)
		}
		if len(summary.Months) != 1 || summary.Months[0] != "2026-10" {
			t.Fatal(summary.Months)
		}
	}
}
