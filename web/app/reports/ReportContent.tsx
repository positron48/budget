import { useMoneyFormatter } from "@/components/AmountVisibility";
import CategoryIcon from "@/components/CategoryIcon";
import { useMemo, useState, type ReactNode } from "react";
import { DailyExpenses, monthHref, MonthTotals } from "./PeriodDetails";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Card, CombinedChart, DonutChart, InteractiveChart, TransactionStats } from "@/components";
import { chartPalettes } from "@/lib/theme/colors";
import { journalHref, type JournalPeriod } from "@/lib/transaction-period";
import { formatCurrency } from "@/lib/utils";
import { TransactionType } from "@/proto/budget/v1/common_pb";
import type { GetMonthlySummaryResponse, GetSummaryReportResponse } from "@/proto/budget/v1/report_pb";

type Report = GetSummaryReportResponse | GetMonthlySummaryResponse;

function series(data: Report, type: TransactionType) {
  const items = "items" in data ? data.items : data.categories;
  return items
    .filter((item) => item.type === type)
    .map((item) => ({
      id: item.categoryId,
      name: item.categoryName || item.categoryId,
      total: Number(item.total?.minorUnits ?? 0n) / 100,
      values: "monthlyTotals" in item ? item.monthlyTotals.map((money) => Number(money.minorUnits) / 100) : [],
    }))
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total))
    .map((item, index) => ({ ...item, color: chartPalettes.mixed[index % chartPalettes.mixed.length] }));
}

export default function ReportContent({
  data,
  period,
  currency,
  children,
}: {
  data: Report;
  period: JournalPeriod;
  currency: string;
  children?: ReactNode;
}) {
  const t = useTranslations("reports");
  const locale = useLocale();
  const expenses = useMemo(() => series(data, TransactionType.EXPENSE), [data]);
  const incomes = useMemo(() => series(data, TransactionType.INCOME), [data]);
  const code = data.totalIncome?.currencyCode || data.totalExpense?.currencyCode || currency;
  const months = useMemo(() => ("months" in data ? data.months : []), [data]);
  const labels = useMemo(
    () =>
      months.map((month) =>
        new Date(month + "-01T12:00:00").toLocaleDateString(locale, { month: "short", year: "numeric" }),
      ),
    [months, locale],
  );
  const groups = [
    { type: "expense", title: t("overallExpensesChart"), items: expenses, chart: t("expensesByMonth") },
    { type: "income", title: t("overallIncomeChart"), items: incomes, chart: t("incomeByMonth") },
  ] as const;
  const [view, setView] = useState("all");
  const home = useTranslations("home");
  const chart = months.length ? groups.find((group) => group.type === view && group.items.length > 0) : undefined;
  const empty = !expenses.length && !incomes.length;
  return (
    <div className="space-y-4">
      <TransactionStats
        totalIncome={Number(data.totalIncome?.minorUnits ?? 0n)}
        totalExpenses={Number(data.totalExpense?.minorUnits ?? 0n)}
        currencyCode={code}
        journal={period}
      />
      {children}
      {empty ? (
        <Card className="p-8 text-center text-muted-foreground">{t("noData")}</Card>
      ) : (
        <>
          {months.length > 0 && (
            <div className="space-y-2">
              <div className="segment series-switch">
                <button aria-pressed={!chart} onClick={() => setView("all")}>
                  {t("combined")}
                </button>
                {groups.map(
                  (group) =>
                    group.items.length > 0 && (
                      <button
                        key={group.type}
                        aria-pressed={chart?.type === group.type}
                        onClick={() => setView(group.type)}
                      >
                        {home(group.type === "expense" ? "expenses" : "income")}
                      </button>
                    ),
                )}
              </div>
              <div hidden={!!chart}>
                <CombinedChart
                  title={t("trends")}
                  months={labels}
                  currencyCode={code}
                  expenses={expenses}
                  incomes={incomes}
                  monthLinks={months.map((month) => monthHref(month, period))}
                />
              </div>
              {groups.map(
                (group) =>
                  group.items.length > 0 && (
                    <div hidden={chart?.type !== group.type} key={group.type}>
                      <InteractiveChart
                        key={group.items
                          .map((item) => item.id)
                          .sort()
                          .join(",")}
                        title={group.chart}
                        categories={group.items}
                        months={labels}
                        currencyCode={code}
                      />
                    </div>
                  ),
              )}
            </div>
          )}
          <div className="report-breakdown">
            {(chart ? [chart] : groups).map(
              ({ type, title, items }) =>
                items.length > 0 && <Breakdown key={type} {...{ type, title, items, period }} currency={code} />,
            )}
          </div>
          {"months" in data ? (
            <MonthTotals type={chart?.type} data={data} period={period} currency={code} />
          ) : (
            expenses.length > 0 && (
              <DailyExpenses period={period} currency={code} expected={data.totalExpense?.minorUnits ?? 0n} />
            )
          )}
        </>
      )}
    </div>
  );
}

function Breakdown({
  type,
  title,
  items,
  period,
  currency,
}: {
  type: "expense" | "income";
  title: string;
  items: ReturnType<typeof series>;
  period: JournalPeriod;
  currency: string;
}) {
  const displayMoney = useMoneyFormatter(formatCurrency);
  const t = useTranslations("reports");
  const home = useTranslations("home");
  // Refunds can exceed purchases. Keep their signed totals in the table, outside the pie.
  const positive = items.filter((item) => item.total > 0);
  const net = items.reduce((sum, item) => sum + item.total, 0);
  const total = positive.reduce((sum, item) => sum + item.total, 0);
  const money = (value: number) => displayMoney(value * 100, currency);
  const href = (id: string) => journalHref(period, type, id);
  return (
    <Card className="p-4 sm:p-5">
      <h2 className="mb-3 text-[17px] font-semibold">{title}</h2>
      {positive.length > 0 && (
        <DonutChart
          centerLabel={home("total")}
          centerSubLabel={money(net)}
          valueFormatter={money}
          data={positive.map((item) => ({
            label: item.name,
            color: item.color,
            value: item.total,
            href: href(item.id),
          }))}
        />
      )}
      {net !== total && <p className="mt-2 text-xs text-muted-foreground">{t("positiveOnly")}</p>}
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-2 text-left">{t("category")}</th>
              <th>%</th>
              <th>{t("total")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr className="border-t" key={item.id}>
                <th scope="row" className="py-2 text-left font-normal">
                  <Link href={href(item.id)} className="flex items-center gap-2 hover:underline">
                    <i className="size-2 shrink-0 rounded-full" style={{ background: item.color }} />
                    <CategoryIcon name={item.name} income={type==="income"}/> {item.name}
                  </Link>
                </th>
                <td className="px-2 text-muted-foreground">
                  {item.total > 0 ? Math.round((item.total / total) * 100) + "%" : "—"}
                </td>
                <td className="money whitespace-nowrap">
                  <Link href={href(item.id)} className="hover:underline">
                    {money(item.total)}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
