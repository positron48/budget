"use client";
import {useDisplayCurrency} from "@/lib/display-currency";

import { useClients } from "@/app/providers";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { TransactionType } from "@/proto/budget/v1/common_pb";
import { useTranslations } from "next-intl";
import LoadingSpinner from "@/components/LoadingSpinner";
import { 
  Card, 
  CardContent, 
  CardHeader, 
  CardTitle, 
  CardDescription, 
  DonutChart, 
  Button, 
  Icon, 
  Select,
  Tabs,
  SummaryReportFilters,
  CategoryToggleChart,
  InteractiveChart,
  CombinedChart
} from "@/components";
import { formatAmountWithSpaces, formatDateLocal } from "@/lib/utils";
import { getCategoryColor } from "@/lib/categoryColors";
import { useLocale } from "next-intl";
import { chartPalettes } from "@/lib/theme/colors";

import { ExpenseChanges, useMonthlyReport } from "./ExpenseChanges";
import { comparisonPeriods } from "@/lib/expense-changes";

// Monthly Report Component
function MonthlyReportInner() {
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const today = useMemo(() => new Date(), []);
  const [year, setYear] = useState<number>(today.getFullYear());
  const [month, setMonth] = useState<number>(today.getMonth() + 1); // 1..12
  const {currency, tenant} = useDisplayCurrency();
  const [includeExtraordinary, setIncludeExtraordinary] = useState(true);
  const locale = useLocale();
  const req = { year, month, locale, throughDay: 0, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    targetCurrencyCode: currency, timezoneOffsetMinutes: today.getTimezoneOffset(), excludeExtraordinary: !includeExtraordinary };
  const periods = comparisonPeriods(year, month, today);
  const years = useMemo(() => {
    const current = today.getFullYear();
    const start = current - 5;
    return Array.from({ length: 11 }, (_, i) => start + i);
  }, [today]);
  const months = useMemo(() => {
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(2000, i, 1);
      let label = d.toLocaleString(locale, { month: "long" });
      if ((locale || "").toLowerCase().startsWith("ru") && label) {
        label = label.charAt(0).toUpperCase() + label.slice(1);
      }
      return { value: i + 1, label };
    });
  }, [locale]);

  const changeMonth = (delta: number) => {
    let m = month + delta;
    let y = year;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    setYear(y);
    setMonth(m);
  };
  const { data, isPending, error } = useMonthlyReport(tenant, req);

  const items = useMemo(() => (data?.items ?? []) as any[], [data]);
  const expenses = useMemo(() => items.filter((it) => it?.type === TransactionType.EXPENSE), [items]);
  const incomes = useMemo(() => items.filter((it) => it?.type === TransactionType.INCOME), [items]);
  const currencyCode = useMemo(() => data?.totalIncome?.currencyCode || data?.totalExpense?.currencyCode || "", [data]);
  const sumAmount = (arr: any[]) => arr.reduce((s, it) => s + Math.abs(Number(it?.total?.minorUnits ?? 0) / 100), 0);
  const positiveExpenses = useMemo(() => expenses.reduce((sum, item) => sum + Math.max(0, Number(item.total?.minorUnits ?? 0) / 100), 0), [expenses]);
  const totalIncomes = useMemo(() => sumAmount(incomes), [incomes]);
  const expensesSorted = useMemo(() =>
    [...expenses].sort((a, b) => Math.abs(Number(b?.total?.minorUnits ?? 0)) - Math.abs(Number(a?.total?.minorUnits ?? 0))),
    [expenses]
  );
  const incomesSorted = useMemo(() =>
    [...incomes].sort((a, b) => Math.abs(Number(b?.total?.minorUnits ?? 0)) - Math.abs(Number(a?.total?.minorUnits ?? 0))),
    [incomes]
  );

  const coolPalette = chartPalettes.cool;
  const warmPalette = chartPalettes.warm;
  
  return (
    <div>
      {/* Filters */}
      <Card className="mb-6 border border-border bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/60">
        <CardContent>
          <div className="grid grid-cols-1 gap-4">
            <div className="flex flex-wrap items-end gap-6">
              {/* Year */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">{t("year")}</label>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="md" onClick={() => setYear((y) => (years.includes(y - 1) ? y - 1 : y - 1))}>
                    <Icon name="chevron-left" />
                  </Button>
                  <Select
                    className="w-32"
                    value={year}
                    onChange={(v) => setYear(Number(v))}
                    options={years.map((y) => ({ value: y, label: String(y) }))}
                  />
                  <Button variant="outline" size="md" onClick={() => setYear((y) => (years.includes(y + 1) ? y + 1 : y + 1))}>
                    <Icon name="chevron-right" />
                  </Button>
                </div>
              </div>

              {/* Month */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-foreground">{t("month")}</label>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="md" onClick={() => changeMonth(-1)}>
                    <Icon name="chevron-left" />
                  </Button>
                  <Select
                    className="w-44"
                    value={month}
                    onChange={(v) => setMonth(Number(v))}
                    options={months.map((m) => ({ value: m.value, label: m.label }))}
                  />
                  <Button variant="outline" size="md" onClick={() => changeMonth(1)}>
                    <Icon name="chevron-right" />
                  </Button>
                </div>
              </div>
            </div>
            <label className="flex items-center gap-3 text-sm text-foreground">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[hsl(var(--primary))]"
                checked={includeExtraordinary}
                onChange={(e) => setIncludeExtraordinary(e.target.checked)}
              />
              <span>{t("includeExtraordinary")}</span>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Content */}
      {isPending && (
        <LoadingSpinner text={tc("loading")} className="py-12" />
      )}

      {error && (
        <Card className="border-destructive/20 bg-destructive/5">
          <CardContent>
            <p className="text-destructive">{(error as any).message}</p>
          </CardContent>
        </Card>
      )}

      {!isPending && !error && data && (
        <div className="space-y-6">
          {/* Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <CardContent className="text-center pt-6">
                <div className="text-2xl font-bold text-[hsl(var(--positive))]">
                  {formatAmountWithSpaces(Number(data?.totalIncome?.minorUnits ?? 0) / 100)} {data?.totalIncome?.currencyCode ?? ""}
                </div>
                <div className="text-sm text-muted-foreground">{t("totalIncome")}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="text-center pt-6">
                <div className="text-2xl font-bold text-[hsl(var(--negative))]">
                  {formatAmountWithSpaces(Number(data?.totalExpense?.minorUnits ?? 0) / 100)} {data?.totalExpense?.currencyCode ?? ""}
                </div>
                <div className="text-sm text-muted-foreground">{t("totalExpense")}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="text-center pt-6">
                <div
                  className={`text-2xl font-bold ${
                    (Number(data?.totalIncome?.minorUnits ?? 0) - Number(data?.totalExpense?.minorUnits ?? 0)) >= 0
                      ? "text-[hsl(var(--positive))]"
                      : "text-[hsl(var(--negative))]"
                  }`}
                >
                  {formatAmountWithSpaces((Number(data?.totalIncome?.minorUnits ?? 0) - Number(data?.totalExpense?.minorUnits ?? 0)) / 100)} {data?.totalIncome?.currencyCode ?? ""}
                </div>
                <div className="text-sm text-muted-foreground">{t("netIncome")}</div>
              </CardContent>
            </Card>
          </div>

          {periods && <ExpenseChanges key={year + "-" + month} tenant={tenant} request={req} periods={periods} />}

          {/* Charts */}
          {(expenses.length === 0 && incomes.length === 0) ? (
            <Card>
              <CardContent>
                <div className="text-sm text-muted-foreground">{t("noData")}</div>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {expenses.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{`${t("categoryBreakdown")} — ${t("expense")}`}</CardTitle>
                      <CardDescription className="text-sm">{t("description")}</CardDescription>
                    </CardHeader>
                    <CardContent>
                    <DonutChart
                        data={expensesSorted.filter(it => Number(it.total?.minorUnits) > 0).map((it: any, idx: number) => ({
                          label: `${it?.categoryName ?? it?.categoryId}`,
                          value: Math.abs(Number(it?.total?.minorUnits ?? 0) / 100),
                          color: warmPalette[idx % warmPalette.length],
                      }))}
                        className="flex flex-col items-center"
                      valueFormatter={(v) => formatAmountWithSpaces(v)}
                      />
                    </CardContent>
                  </Card>
                )}

                {incomes.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{`${t("categoryBreakdown")} — ${t("income")}`}</CardTitle>
                      <CardDescription className="text-sm">{t("description")}</CardDescription>
                    </CardHeader>
                    <CardContent>
                    <DonutChart
                        data={incomesSorted.map((it: any, idx: number) => ({
                          label: `${it?.categoryName ?? it?.categoryId}`,
                          value: Math.abs(Number(it?.total?.minorUnits ?? 0) / 100),
                          color: coolPalette[idx % coolPalette.length],
                      }))}
                        className="flex flex-col items-center"
                      valueFormatter={(v) => formatAmountWithSpaces(v)}
                      />
                    </CardContent>
                  </Card>
                )}
              </div>

              {/* Details Tables */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {expensesSorted.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{`${t("categoryBreakdown")} — ${t("expense")}`}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <table className="w-full">
                        <thead>
                          <tr className="border-b">
                            <th className="text-left py-2 font-medium">{t("category")}</th>
                            <th className="text-right py-2 font-medium">%</th>
                            <th className="text-right py-2 font-medium">{t("total")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {expensesSorted.map((it: any, i: number) => {
                            const val = Number(it?.total?.minorUnits ?? 0) / 100;
                            const pct = val > 0 && positiveExpenses ? Math.round((val / positiveExpenses) * 100) + "%" : "—";
                            return (
                              <tr key={`exp-${i}`} className="border-b">
                                <td className="py-2">
                                  <div className="flex items-center gap-2">
                                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[hsl(var(--negative)/0.15)]">
                                      <Icon name="trending-down" size={12} className="text-[hsl(var(--negative))]" />
                                    </span>
                                    <span>{it?.categoryName ?? it?.categoryId}</span>
                                  </div>
                                </td>
                                <td className="py-2 text-right text-muted-foreground text-sm">{pct}</td>
                                <td className="py-2 text-right text-[hsl(var(--negative))] font-medium">
                                  {formatAmountWithSpaces(val)} {it?.total?.currencyCode ?? ""}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </CardContent>
                  </Card>
                )}

                {incomesSorted.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">{`${t("categoryBreakdown")} — ${t("income")}`}</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <table className="w-full">
                        <thead>
                          <tr className="border-b">
                            <th className="text-left py-2 font-medium">{t("category")}</th>
                            <th className="text-right py-2 font-medium">%</th>
                            <th className="text-right py-2 font-medium">{t("total")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {incomesSorted.map((it: any, i: number) => {
                            const val = Math.abs(Number(it?.total?.minorUnits ?? 0) / 100);
                            const pct = totalIncomes ? Math.round((val / totalIncomes) * 100) : 0;
                            return (
                              <tr key={`inc-${i}`} className="border-b">
                                <td className="py-2">
                                  <div className="flex items-center gap-2">
                                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[hsl(var(--positive)/0.15)]">
                                      <Icon name="trending-up" size={12} className="text-[hsl(var(--positive))]" />
                                    </span>
                                    <span>{it?.categoryName ?? it?.categoryId}</span>
                                  </div>
                                </td>
                                <td className="py-2 text-right text-muted-foreground text-sm">{pct}%</td>
                                <td className="py-2 text-right text-[hsl(var(--positive))] font-medium">
                                  {formatAmountWithSpaces(val)} {it?.total?.currencyCode ?? ""}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </CardContent>
                  </Card>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Summary Report Component
function SummaryReportInner() {
  const { report } = useClients();
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  
  // Default to current year
  const getCurrentYearRange = () => {
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), 0, 1);
    const lastDay = new Date(now.getFullYear(), 11, 31);
    
    return {
      from: formatDateLocal(firstDay),
      to: formatDateLocal(lastDay)
    };
  };

  const [from, setFrom] = useState<string>(getCurrentYearRange().from);
  const [to, setTo] = useState<string>(getCurrentYearRange().to);
  const {currency, tenant} = useDisplayCurrency();
  const [includeExtraordinary, setIncludeExtraordinary] = useState(true);
  
  const req = useMemo(() => ({ 
    fromDate: from, 
    toDate: to, 
    targetCurrencyCode: currency, 
    timezoneOffsetMinutes: new Date().getTimezoneOffset(),
    excludeExtraordinary: !includeExtraordinary,
  } as any), [from, to, currency, includeExtraordinary]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["summary", tenant, req],
    queryFn: async () => (await report.getSummaryReport(req)) as any,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const categories = useMemo(() => (data?.categories ?? []) as any[], [data]);
  const months = useMemo(() => (data?.months ?? []) as string[], [data]);
  const currencyCode = useMemo(() => data?.totalIncome?.currencyCode || data?.totalExpense?.currencyCode || "", [data]);

  const expenses = useMemo(() => categories.filter((cat) => cat?.type === TransactionType.EXPENSE), [categories]);
  const incomes = useMemo(() => categories.filter((cat) => cat?.type === TransactionType.INCOME), [categories]);

  const expensesData = useMemo(() => {
    const result = expenses.map((cat: any) => ({
      id: cat.categoryId,
      name: cat.categoryName || cat.categoryId,
      color: getCategoryColor(cat.categoryName || cat.categoryId, 'expense'),
      values: (cat.monthlyTotals || []).map((money: any) => {
        const value = Number(money?.minorUnits ?? 0) / 100;
        return value;
      }),
      total: Number(cat?.total?.minorUnits ?? 0) / 100,
    }));
    
    return result;
  }, [expenses]);

  const incomesData = useMemo(() => {
    return incomes.map((cat: any) => ({
      id: cat.categoryId,
      name: cat.categoryName || cat.categoryId,
      color: getCategoryColor(cat.categoryName || cat.categoryId, 'income'),
      values: (cat.monthlyTotals || []).map((money: any) => Math.abs(Number(money?.minorUnits ?? 0) / 100)),
      total: Math.abs(Number(cat?.total?.minorUnits ?? 0) / 100),
    }));
  }, [incomes]);

  const totalExpensesValue = useMemo(
    () => Number(data?.totalExpense?.minorUnits ?? 0) / 100,
    [data]
  );

  const expensesDonutData = useMemo(
    () =>
      [...expensesData]
        .filter(cat => cat.total > 0)
        .sort((a, b) => b.total - a.total)
        .map((cat) => ({
          label: cat.name,
          value: cat.total,
          color: cat.color,
        })),
    [expensesData]
  );

  const incomesDonutData = useMemo(
    () =>
      [...incomesData]
        .sort((a, b) => b.total - a.total)
        .map((cat) => ({
          label: cat.name,
          value: cat.total,
          color: cat.color,
        })),
    [incomesData]
  );

  return (
    <div>
      {/* Filters */}
      <Card className="mb-6 border border-border bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/60">
        <CardContent className="p-6">
          <SummaryReportFilters
            from={from}
            to={to}
            includeExtraordinary={includeExtraordinary}
            onFromChange={setFrom}
            onToChange={setTo}
            onIncludeExtraordinaryChange={setIncludeExtraordinary}
          />
        </CardContent>
      </Card>

      {/* Content */}
      {isLoading && (
        <LoadingSpinner text={tc("loading")} className="py-12" />
      )}

      {error && (
        <Card className="border-destructive/20 bg-destructive/5">
          <CardContent>
            <p className="text-destructive">{(error as any).message}</p>
          </CardContent>
        </Card>
      )}

      {!isLoading && !error && data && (
        <div className="space-y-6">
          {/* Summary */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card>
              <CardContent className="text-center pt-6">
                <div className="text-2xl font-bold text-[hsl(var(--positive))]">
                  {formatAmountWithSpaces(Number(data?.totalIncome?.minorUnits ?? 0) / 100)} {data?.totalIncome?.currencyCode ?? ""}
                </div>
                <div className="text-sm text-muted-foreground">{t("totalIncome")}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="text-center pt-6">
                <div className="text-2xl font-bold text-[hsl(var(--negative))]">
                  {formatAmountWithSpaces(Number(data?.totalExpense?.minorUnits ?? 0) / 100)} {data?.totalExpense?.currencyCode ?? ""}
                </div>
                <div className="text-sm text-muted-foreground">{t("totalExpense")}</div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="text-center pt-6">
                <div
                  className={`text-2xl font-bold ${
                    (Number(data?.totalIncome?.minorUnits ?? 0) - Number(data?.totalExpense?.minorUnits ?? 0)) >= 0
                      ? "text-[hsl(var(--positive))]"
                      : "text-[hsl(var(--negative))]"
                  }`}
                >
                  {formatAmountWithSpaces((Number(data?.totalIncome?.minorUnits ?? 0) - Number(data?.totalExpense?.minorUnits ?? 0)) / 100)} {data?.totalIncome?.currencyCode ?? ""}
                </div>
                <div className="text-sm text-muted-foreground">{t("netIncome")}</div>
              </CardContent>
            </Card>
          </div>

          {/* Charts */}
          {(expensesData.length === 0 && incomesData.length === 0) ? (
            <Card>
              <CardContent>
                <div className="text-sm text-muted-foreground">{t("noData")}</div>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-6">
              {(expensesDonutData.length > 0 || incomesDonutData.length > 0) && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {expensesDonutData.length > 0 && (
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-base">{t("overallExpensesChart")}</CardTitle>
                        <CardDescription className="text-sm">{t("overallExpensesDescription")}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <DonutChart
                          data={expensesDonutData}
                          className="flex flex-col items-center"
                          valueFormatter={(value) => formatAmountWithSpaces(value)}
                        />
                      </CardContent>
                    </Card>
                  )}
                  {incomesDonutData.length > 0 && (
                    <Card>
                      <CardHeader>
                        <CardTitle className="text-base">{t("overallIncomeChart")}</CardTitle>
                        <CardDescription className="text-sm">{t("overallIncomeDescription")}</CardDescription>
                      </CardHeader>
                      <CardContent>
                        <DonutChart
                          data={incomesDonutData}
                          className="flex flex-col items-center"
                          valueFormatter={(value) => formatAmountWithSpaces(value)}
                        />
                      </CardContent>
                    </Card>
                  )}
                </div>
              )}

              {/* Combined Chart */}
              {(expensesData.length > 0 || incomesData.length > 0) && (
                <CombinedChart
                  title={t("summaryTitle")}
                  description={t("monthlyTrends")}
                  expenses={expensesData}
                  incomes={incomesData}
                  months={months}
                  currencyCode={currencyCode}
                />
              )}

              {/* Individual Charts */}
              {expensesData.length > 0 && (
                <InteractiveChart
                  title={t("expensesByMonth")}
                  description={t("monthlyTrends")}
                  categories={expensesData}
                  months={months}
                  currencyCode={currencyCode}
                />
              )}

              {incomesData.length > 0 && (
                <InteractiveChart
                  title={t("incomeByMonth")}
                  description={t("monthlyTrends")}
                  categories={incomesData}
                  months={months}
                  currencyCode={currencyCode}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Main Reports Page
function ReportsPageInner() {
  const t = useTranslations("reports");
  const [activeTab, setActiveTab] = useState<string>("monthly");

  const tabs = [
    {
      id: "monthly",
      label: t("monthly"),
      content: <MonthlyReportInner />
    },
    {
      id: "summary",
      label: t("summary"),
      content: <SummaryReportInner />
    }
  ];

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-foreground">{t("title")}</h1>
        <p className="text-muted-foreground mt-1">{t("description")}</p>
      </div>

      {/* Tabs */}
      <Tabs
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
      />
    </div>
  );
}

export default function ReportsPage() {
  return (
    <ReportsPageInner />
  );
}
