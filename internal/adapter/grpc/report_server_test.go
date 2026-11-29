package grpcadapter

import (
	"context"
	"errors"
	"testing"
	"time"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	budgetv1 "github.com/positron48/budget/gen/go/budget/v1"
	"github.com/positron48/budget/internal/domain"
	"github.com/positron48/budget/internal/pkg/ctxutil"
	repuse "github.com/positron48/budget/internal/usecase/report"
)

type stubReportService struct{}

func (stubReportService) GetMonthlySummary(ctx context.Context, tenantID string, from, to time.Time, locale, targetCurrencyCode string, excludeExtraordinary bool) (repuse.MonthlySummary, error) {
	return repuse.MonthlySummary{Items: []repuse.MonthlyItem{{CategoryID: "c1", CategoryName: "Food", Type: domain.TransactionTypeExpense, Total: domain.Money{CurrencyCode: "RUB", MinorUnits: 100}}}, TotalExpense: domain.Money{CurrencyCode: "RUB", MinorUnits: 100}}, nil
}

func (stubReportService) GetDateRange(ctx context.Context, tenantID string, locale string, tzOffsetMinutes int) (repuse.DateRange, error) {
	return repuse.DateRange{}, nil
}

func (stubReportService) GetSummaryReport(ctx context.Context, tenantID string, fromDate string, toDate string, locale string, targetCurrencyCode string, tzOffsetMinutes int, excludeExtraordinary bool) (repuse.SummaryReport, error) {
	return repuse.SummaryReport{}, nil
}

func TestReportServer_GetMonthlySummary(t *testing.T) {
	srv := NewReportServer(&stubReportService{})
	resp, err := srv.GetMonthlySummary(context.Background(), &budgetv1.GetMonthlySummaryRequest{Year: 2025, Month: int32(time.Now().Month())})
	if err != nil || len(resp.GetItems()) != 1 {
		t.Fatalf("unexpected: %v %#v", err, resp)
	}
}

type errReportSvc struct{}

func (errReportSvc) GetMonthlySummary(ctx context.Context, tenantID string, from, to time.Time, locale, targetCurrencyCode string, excludeExtraordinary bool) (repuse.MonthlySummary, error) {
	return repuse.MonthlySummary{}, errors.New("boom")
}

func (errReportSvc) GetDateRange(ctx context.Context, tenantID string, locale string, tzOffsetMinutes int) (repuse.DateRange, error) {
	return repuse.DateRange{}, errors.New("boom")
}

func (errReportSvc) GetSummaryReport(ctx context.Context, tenantID string, fromDate string, toDate string, locale string, targetCurrencyCode string, tzOffsetMinutes int, excludeExtraordinary bool) (repuse.SummaryReport, error) {
	return repuse.SummaryReport{}, errors.New("boom")
}

func TestReportServer_Error(t *testing.T) {
	srv := NewReportServer(errReportSvc{})
	if _, err := srv.GetMonthlySummary(context.Background(), &budgetv1.GetMonthlySummaryRequest{Year: 2025, Month: 1}); err == nil {
		t.Fatal("expected error")
	}
}

type capReportSvc struct{ got string }

func (c *capReportSvc) GetMonthlySummary(ctx context.Context, tenantID string, from, to time.Time, locale, targetCurrencyCode string, excludeExtraordinary bool) (repuse.MonthlySummary, error) {
	c.got = tenantID
	return repuse.MonthlySummary{}, nil
}

func (c *capReportSvc) GetDateRange(ctx context.Context, tenantID string, locale string, tzOffsetMinutes int) (repuse.DateRange, error) {
	c.got = tenantID
	return repuse.DateRange{}, nil
}

func (c *capReportSvc) GetSummaryReport(ctx context.Context, tenantID string, fromDate string, toDate string, locale string, targetCurrencyCode string, tzOffsetMinutes int, excludeExtraordinary bool) (repuse.SummaryReport, error) {
	c.got = tenantID
	return repuse.SummaryReport{}, nil
}

func TestReportServer_TenantFromContext(t *testing.T) {
	svc := &capReportSvc{}
	srv := NewReportServer(svc)
	ctx := ctxutil.WithTenantID(context.Background(), "t1")
	if _, err := srv.GetMonthlySummary(ctx, &budgetv1.GetMonthlySummaryRequest{Year: 2025, Month: 1}); err != nil {
		t.Fatalf("unexpected: %v", err)
	}
	if svc.got != "t1" {
		t.Fatalf("tenant id not passed: %q", svc.got)
	}
}

func TestMonthlyBounds(t *testing.T) {
	tests := []struct {
		name       string
		req        *budgetv1.GetMonthlySummaryRequest
		start, end string
	}{
		{"legacy fixed offset", &budgetv1.GetMonthlySummaryRequest{Year: 2026, Month: 11, TimezoneOffsetMinutes: -180}, "2026-10-31T21:00:00Z", "2026-11-30T21:00:00Z"},
		{"March crosses DST", &budgetv1.GetMonthlySummaryRequest{Year: 2026, Month: 3, ThroughDay: 29, TimeZone: "Europe/Madrid"}, "2026-02-28T23:00:00Z", "2026-03-29T22:00:00Z"},
		{"leap day", &budgetv1.GetMonthlySummaryRequest{Year: 2024, Month: 2, ThroughDay: 29, TimeZone: "UTC"}, "2024-02-01T00:00:00Z", "2024-03-01T00:00:00Z"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			start, end, err := monthlyBounds(tc.req)
			if err != nil || start.Format(time.RFC3339) != tc.start || end.Format(time.RFC3339) != tc.end {
				t.Fatalf("got %v..%v: %v", start, end, err)
			}
		})
	}
	for _, req := range []*budgetv1.GetMonthlySummaryRequest{
		{Year: 2025, Month: 2, ThroughDay: 29}, {Year: 2026, Month: 1, ThroughDay: -1},
		{Year: 2026, Month: 1, TimeZone: "unknown"},
	} {
		if _, _, err := monthlyBounds(req); status.Code(err) != codes.InvalidArgument {
			t.Errorf("invalid month bounds accepted: %v, %v", req, err)
		}
	}
}
