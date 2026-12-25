"use client";
import { FirstStep } from "@/components/GettingStarted";
import { useBudgetFeatures } from "@/components/BudgetFeatures";


import { Suspense, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useClients } from "@/app/providers";
import { Button, Icon, LoadingSpinner, SummaryReportFilters, Tabs } from "@/components";
import { useDisplayCurrency } from "@/lib/display-currency";
import { comparisonPeriods } from "@/lib/expense-changes";
import { calendarDate } from "@/lib/transaction-period";
import { formatDateLocal } from "@/lib/utils";
import type { GetSummaryReportResponse } from "@/proto/budget/v1/report_pb";
import { ExpenseChanges, useMonthlyReport } from "./ExpenseChanges";
import ReportContent from "./ReportContent";

function Reports() {
  const params = useSearchParams();
  const t = useTranslations("reports");
  const locale = useLocale();
  const today = useMemo(() => new Date(), []);
  const currentYear = today.getFullYear();
  const tab = params.get("tab");
  const mode = tab === "year" || tab === "summary" ? tab : "monthly";
  const year =
    /^\d{4}$/.test(params.get("year") ?? "") && Number(params.get("year")) >= 1000
      ? Number(params.get("year"))
      : currentYear;
  const month = /^(?:[1-9]|1[0-2])$/.test(params.get("month") ?? "")
    ? Number(params.get("month"))
    : today.getMonth() + 1;
  const exclude = params.get("excludeExtraordinary") === "1";
  // Keep the selected report in browser history when following a category or month.
  function change(values: Record<string, string | number>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(values)) next.set(key, String(value));
    window.history.replaceState(null, "", "/reports?" + next);
  }
  const years = Array.from({ length: 11 }, (_, i) => year + i - 5).filter((y) => y >= 1000 && y <= 9999);
  function stepMonth(delta: number) {
    const date = new Date(year, month - 1 + delta, 1);
    change({ year: date.getFullYear(), month: date.getMonth() + 1 });
  }
  const from = mode === "summary" ? (calendarDate(params.get("from")) ?? currentYear + "-01-01") : year + "-01-01";
  const to = mode === "summary" ? (calendarDate(params.get("to")) ?? currentYear + "-12-31") : year + "-12-31";
  const controls = (
    <div className="card report-controls">
      {mode === "summary" ? (
        <SummaryReportFilters from={from} to={to} onRangeChange={(from, to) => change({ from, to })} />
      ) : (
        <div className="flex flex-wrap gap-3">
          <div className="period-step">
            <button
              aria-label={t("previousYear")}
              disabled={year === 1000}
              onClick={() => change({ year: year - 1 })}
            >
              <Icon name="chevron-left" size={16} />
            </button>
            <select aria-label={t("year")} value={year} onChange={(e) => change({ year: e.target.value })}>
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
            <button aria-label={t("nextYear")} disabled={year === 9999} onClick={() => change({ year: year + 1 })}>
              <Icon name="chevron-right" size={16} />
            </button>
          </div>
          {mode === "monthly" && (
            <div className="period-step">
              <button
                aria-label={t("previousMonth")}
                disabled={year === 1000 && month === 1}
                onClick={() => stepMonth(-1)}
              >
                <Icon name="chevron-left" size={16} />
              </button>
              <select aria-label={t("month")} value={month} onChange={(e) => change({ month: e.target.value })}>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    {new Date(2000, i, 1).toLocaleString(locale, { month: "long" })}
                  </option>
                ))}
              </select>
              <button
                aria-label={t("nextMonth")}
                disabled={year === 9999 && month === 12}
                onClick={() => stepMonth(1)}
              >
                <Icon name="chevron-right" size={16} />
              </button>
            </div>
          )}
        </div>
      )}
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4"
          checked={!exclude}
          onChange={(e) => change({ excludeExtraordinary: e.target.checked ? 0 : 1 })}
        />
        {t("includeExtraordinary")}
      </label>
    </div>
  );
  const { active } = useBudgetFeatures();
  const w = useTranslations("welcome");
  if (active?.hasTransactions === false) return <div className="page-body">
    <FirstStep section="reports"><a href="/transactions" className="btn btn-primary btn-md">{w("journal")}</a></FirstStep>
  </div>;
  const summary = <Summary from={from} to={to} exclude={exclude} />;
  return (
    <div className="page-body">
      <Tabs
        activeTab={mode}
        onTabChange={(tab) => change({ tab })}
        tabs={[
          {
            id: "monthly",
            label: t("month"),
            content: <Monthly year={year} month={month} exclude={exclude} today={today} />,
          },
          { id: "year", label: t("year"), content: summary },
          { id: "summary", label: t("summary"), content: summary },
        ]}
        controls={controls}
      />
    </div>
  );
}

function Monthly({ year, month, exclude, today }: { year: number; month: number; exclude: boolean; today: Date }) {
  const locale = useLocale();
  const tc = useTranslations("common");
  const { currency, tenant } = useDisplayCurrency();
  const request = {
    year,
    month,
    locale,
    throughDay: 0,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    targetCurrencyCode: currency,
    timezoneOffsetMinutes: today.getTimezoneOffset(),
    excludeExtraordinary: exclude,
  };
  const periods = comparisonPeriods(year, month, today);
  const { data, isPending, error, refetch } = useMonthlyReport(tenant, request);
  if (isPending) return <LoadingSpinner text={tc("loading")} className="py-12" />;
  if (error) return <ReportError message={error.message} retry={refetch} />;
  const period = {
    from: formatDateLocal(new Date(year, month - 1, 1)),
    to: formatDateLocal(new Date(year, month, 0)),
    excludeExtraordinary: exclude,
  };
  return (
    <ReportContent data={data} period={period} currency={currency}>
      {periods && <ExpenseChanges key={year + "-" + month} tenant={tenant} request={request} periods={periods} />}
    </ReportContent>
  );
}

function Summary({ from, to, exclude }: { from: string; to: string; exclude: boolean }) {
  const { report } = useClients();
  const tc = useTranslations("common");
  const t = useTranslations("reports");
  const { currency, tenant } = useDisplayCurrency();
  const req = {
    fromDate: from,
    toDate: to,
    locale: useLocale(),
    targetCurrencyCode: currency,
    timezoneOffsetMinutes: new Date().getTimezoneOffset(),
    excludeExtraordinary: exclude,
  };
  const { data, isPending, error, refetch } = useQuery<GetSummaryReportResponse>({
    queryKey: ["summary", tenant, req],
    queryFn: () => report.getSummaryReport(req),
    enabled: !!tenant && from <= to,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (from > to)
    return (
      <p role="alert" className="text-destructive">
        {t("invalidRange")}
      </p>
    );
  if (isPending) return <LoadingSpinner text={tc("loading")} className="py-12" />;
  if (error) return <ReportError message={error.message} retry={refetch} />;
  return <ReportContent data={data} period={{ from, to, excludeExtraordinary: exclude }} currency={currency} />;
}

function ReportError({ message, retry }: { message: string; retry: () => void }) {
  const home = useTranslations("home");
  return (
    <div className="card flex items-center justify-between p-4">
      <p role="alert" className="text-destructive">
        {message}
      </p>
      <Button variant="outline" onClick={() => retry()}>
        {home("retry")}
      </Button>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense>
      <Reports />
    </Suspense>
  );
}
