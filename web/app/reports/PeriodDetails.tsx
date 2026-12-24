import { useMoneyFormatter } from "@/components/AmountVisibility";
import { useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { useClients } from "@/app/providers";
import { useDisplayCurrency } from "@/lib/display-currency";
import { assetMoney } from "@/lib/assets";
import { journalHref, transactionDateRange, type JournalPeriod } from "@/lib/transaction-period";
import { formatDateLocal } from "@/lib/utils";
import { TransactionType } from "@/proto/budget/v1/common_pb";
import type { GetSummaryReportResponse } from "@/proto/budget/v1/report_pb";
import type { ListTransactionsResponse } from "@/proto/budget/v1/transaction_pb";

export function monthHref(month: string, period: JournalPeriod) {
  const [year, value] = month.split("-");
  return `/reports?tab=monthly&year=${year}&month=${Number(value)}&excludeExtraordinary=${period.excludeExtraordinary ? 1 : 0}`;
}

export function MonthTotals({
  type,
  data,
  period,
  currency,
}: {
  type?: "income" | "expense";
  data: GetSummaryReportResponse;
  period: JournalPeriod;
  currency: string;
}) {
  const displayAssetMoney = useMoneyFormatter(assetMoney);
  const t = useTranslations("reports");
  const home = useTranslations("home");
  const locale = useLocale();
  const columns = type ? [type] : (["income", "expense", "net", "cumulative"] as const);
  const titles = { income: home("income"), expense: home("expenses"), net: home("net"), cumulative: t("accumulated") };
  let cumulative = 0n;
  const rows = data.months.map((month, i) => {
    let income = 0n;
    let expense = 0n;
    for (const item of data.categories) {
      const amount = item.monthlyTotals[i]?.minorUnits ?? 0n;
      if (item.type === TransactionType.EXPENSE) expense += amount;
      if (item.type === TransactionType.INCOME) income += amount;
    }
    const net = income - expense;
    cumulative += net;
    return { month, income, expense, net, cumulative };
  });
  return (
    <section className="card p-4 sm:p-5 month-totals">
      <div className="panel-heading mb-3">
        <h2 className="text-[17px] font-semibold">{t("monthTotals")}</h2>
        <Link href={journalHref(period, type)}>{home("transactions.title")} ↗</Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-2 text-left">{t("month")}</th>
              {columns.map(key => <th key={key}>{titles[key]}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr className="border-t" key={row.month}>
                <th scope="row" className="py-2 text-left font-medium">
                  <Link className="capitalize text-primary hover:underline" href={monthHref(row.month, period)}>
                    {new Date(row.month + "-01T12:00:00").toLocaleDateString(locale, {
                      month: "long",
                      year: "numeric",
                    })}{" "}
                    ›
                  </Link>
                </th>
                {columns.map((key) => (
                  <td key={key} className={`money pl-4 ${row[key] < 0n ? "text-[hsl(var(--negative))]" : ""}`}>
                    {displayAssetMoney(row[key], currency, locale)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function DailyExpenses({
  period,
  currency,
  expected,
}: {
  period: JournalPeriod;
  currency: string;
  expected: bigint;
}) {
  const displayAssetMoney = useMoneyFormatter(assetMoney);
  const { transaction } = useClients();
  const { tenant } = useDisplayCurrency();
  const [expanded, setExpanded] = useState(false);
  const t = useTranslations("reports");
  const home = useTranslations("home");
  const common = useTranslations("common");
  const locale = useLocale();
  // Monthly summaries only contain categories. Read the expense journal on demand,
  // using its signed, historically valued amounts once per receipt.
  const query = useQuery({
    queryKey: ["transactions", tenant, "daily", period, currency],
    enabled: !!tenant && expanded,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const days = new Map<string, bigint>();
      let sum = 0n;
      for (let page = 1; ; page++) {
        const response: ListTransactionsResponse = await transaction.listTransactions(
          {
            dateRange: transactionDateRange(period.from, period.to),
            type: TransactionType.EXPENSE,
            excludeExtraordinary: period.excludeExtraordinary,
            targetCurrencyCode: currency,
            page: { page, pageSize: 200, sort: "occurred_at asc" },
          },
          { signal },
        );
        for (const item of response.transactions) {
          const money = item.displayAmount ?? item.amount;
          if (!item.occurredAt || !money || money.currencyCode !== currency) return null;
          const day = formatDateLocal(new Date(Number(item.occurredAt.seconds) * 1000));
          if (day < period.from || day > period.to) return null;
          days.set(day, (days.get(day) ?? 0n) + money.minorUnits);
          sum += money.minorUnits;
        }
        if (page >= (response.page?.totalPages ?? 1)) break;
      }
      return { days, sum };
    },
  });
  const values = Array.from({ length: Number(period.to.slice(-2)) }, (_, i) => {
    const day = period.from.slice(0, 8) + String(i + 1).padStart(2, "0");
    return { day, amount: query.data?.days.get(day) ?? 0n };
  });
  const maximum = Math.max(1, ...values.map((v) => Math.abs(Number(v.amount))));
  return (
    <details className="card p-4 sm:p-5" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary className="text-[17px] font-semibold">{t("daily")}</summary>
      {expanded &&
        (query.isPending ? (
          <p role="status">{common("loading")}</p>
        ) : query.isError || query.data?.sum !== expected ? (
          <p role="alert" className="mt-3">
            {t("dailyMismatch")}{" "}
            <button className="underline" onClick={() => query.refetch()}>
              {home("retry")}
            </button>
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <div className="daily-plot">
              {values.map(({ day, amount }, i) => {
                const label = day + " · " + displayAssetMoney(amount, currency, locale);
                return (
                  <Link
                    key={day}
                    href={journalHref({ ...period, from: day, to: day }, "expense")}
                    title={label}
                    aria-label={label}
                  >
                    <i
                      className={
                        amount < 0n
                          ? "bg-[hsl(var(--chart-mixed-1))]"
                          : amount === 0n
                            ? "bg-secondary"
                            : "bg-[hsl(var(--chart-mixed-2))]"
                      }
                      style={{ height: Math.max(2, (Math.abs(Number(amount)) / maximum) * 100) }}
                    />
                    {i + 1}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
    </details>
  );
}
