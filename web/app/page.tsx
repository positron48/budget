"use client";
import { useAmountVisibility, useMoneyFormatter } from "@/components/AmountVisibility";
import CategoryIcon from "@/components/CategoryIcon";
import { useDisplayCurrency } from "@/lib/display-currency";

import GettingStarted from "@/components/GettingStarted";
import { useBudgetFeatures } from "@/components/BudgetFeatures";
import PaymentsOverview from "@/components/payments/PaymentsOverview";
import Link from "next/link";
import { useMemo } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { useClients } from "@/app/providers";
import {
  Icon,
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  TransactionStats,
  DonutChart,
  Button,
  LoadingSpinner,
} from "@/components";
import type { IconName } from "@/components/Icon";
import { TransactionType } from "@/proto/budget/v1/common_pb";
import type { ListTransactionsResponse } from "@/proto/budget/v1/transaction_pb";
import { formatCurrency, formatDateLocal } from "@/lib/utils";
import { chartPalettes } from "@/lib/theme/colors";
import { journalHref } from "@/lib/transaction-period";

function DashboardInner() {
  const { active } = useBudgetFeatures();
  const { hidden } = useAmountVisibility();
  const displayMoney = useMoneyFormatter(formatCurrency);
  const { report, transaction } = useClients();
  const t = useTranslations("home");
  const tt = useTranslations("transactions");
  const tc = useTranslations("common");
  const reports = useTranslations("reports");
  const locale = useLocale();
  const { currency, tenant } = useDisplayCurrency();
  const now = useMemo(() => new Date(), []);
  const monthReq = useMemo(
    () => ({
      locale,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      targetCurrencyCode: currency,
      timezoneOffsetMinutes: now.getTimezoneOffset(),
      excludeExtraordinary: false,
    }),
    [now, currency, locale],
  );

  const {
    data: monthly,
    isLoading: monthlyLoading,
    error: monthlyError,
    refetch: refetchMonthly,
  } = useQuery({
    queryKey: ["dashboard-monthly", tenant, monthReq],
    queryFn: async () => (await report.getMonthlySummary(monthReq as any)) as any,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const recentReq = useMemo(
    () => ({ page: { page: 1, pageSize: 5, sort: "occurred_at desc" }, targetCurrencyCode: currency }),
    [currency],
  );
  const {
    data: recent,
    isLoading: recentLoading,
    error: recentError,
    refetch: refetchRecent,
  } = useQuery({
    queryKey: ["dashboard-recent", tenant, recentReq],
    queryFn: async (): Promise<ListTransactionsResponse> => transaction.listTransactions(recentReq),
    retry: false,
    refetchOnWindowFocus: false,
  });

  const items = useMemo(() => (monthly?.items ?? []) as any[], [monthly]);
  const currencyCode = useMemo(
    () => monthly?.totalIncome?.currencyCode || monthly?.totalExpense?.currencyCode || "RUB",
    [monthly],
  );
  // Totals are kept in minor units; formatCurrency divides by 100 for display.
  const sum = (arr: any[]) => arr.reduce((s, it) => s + Number(it?.total?.minorUnits ?? 0), 0);
  const expensesItems = useMemo(() => items.filter((it) => it?.type === TransactionType.EXPENSE), [items]);
  const totalIncome = useMemo(() => sum(items.filter((it) => it?.type === TransactionType.INCOME)), [items]);
  const totalExpenses = useMemo(() => sum(expensesItems), [expensesItems]);
  const journal = useMemo(
    () => ({
      from: formatDateLocal(new Date(now.getFullYear(), now.getMonth(), 1)),
      to: formatDateLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
    }),
    [now],
  );

  const palette = chartPalettes.mixed;
  const donutData = useMemo(
    () =>
      [...expensesItems]
        .filter((it) => Number(it.total?.minorUnits) > 0)
        .sort((a, b) => Math.abs(Number(b?.total?.minorUnits ?? 0)) - Math.abs(Number(a?.total?.minorUnits ?? 0)))
        .map((it, idx) => ({
          label: `${it?.categoryName ?? it?.categoryId}`,
          value: Math.abs(Number(it?.total?.minorUnits ?? 0) / 100),
          color: palette[idx % palette.length],
          href: journalHref(journal, "expense", it.categoryId),
        })),
    [expensesItems, palette, journal],
  );

  const hasCredit = expensesItems.some((item) => Number(item.total?.minorUnits) < 0);
  const recentItems = recent?.transactions ?? [];

  const sections: { title: string; href: string; icon: IconName }[] = [
    { title: t("transactions.title"), href: "/transactions", icon: "transactions" },
    { title: t("reports.title"), href: "/reports", icon: "reports" },
    { title: t("categories.title"), href: "/categories", icon: "categories" },
    { title: t("tenants.title"), href: "/account", icon: "tenants" },
  ];

  return (
    <div className="page-body space-y-4">
      <GettingStarted />
      {/* Metrics */}
      {monthlyLoading ? (
        <LoadingSpinner text={tc("loading")} className="py-8" />
      ) : monthlyError ? (
        <p role="alert" className="text-destructive">
          {locale === "ru" ? "Не удалось пересчитать суммы." : "Could not convert totals."}{" "}
          <button type="button" className="underline" onClick={() => refetchMonthly()}>
            {t("retry")}
          </button>
        </p>
      ) : (
        <TransactionStats
          totalIncome={totalIncome}
          totalExpenses={totalExpenses}
          currencyCode={currencyCode}
          netLabel={t("monthResult")}
          journal={journal}
        />
      )}

      {active?.hasTransactions !== false || active?.hasPayments !== false ? <div className="overview-grid">
        <Card className="flex flex-col">
          <CardHeader>
            <div className="panel-heading">
              <CardTitle>{t("expenseBreakdown")}</CardTitle>
              <Link href="/reports">{t("reports.title")} ↗</Link>
            </div>
          </CardHeader>
          <CardContent className="my-auto">
            {monthlyLoading ? (
              <LoadingSpinner text={tc("loading")} />
            ) : monthlyError ? null : donutData.length > 0 ? (
              <>
                <DonutChart
                  data={donutData}
                  centerLabel={t("total")}
                  centerSubLabel={displayMoney(totalExpenses, currencyCode)}
                  valueFormatter={(v) => displayMoney(v * 100, currencyCode)}
                />
                {hasCredit && <p className="mt-2 text-xs text-muted-foreground">{reports("positiveOnly")}</p>}
              </>
            ) : (
              <p className="text-sm text-muted-foreground py-8 text-center">{t("noExpenses")}</p>
            )}
          </CardContent>
        </Card>
        <PaymentsOverview key={tenant} />
      </div> : null}
      {active?.hasTransactions !== false && <div>
        {/* Recent transactions */}
        <Card>
          <div className="panel-heading px-4 pt-4 sm:px-5 sm:pt-5 pb-2">
            <CardTitle className="text-base">{t("recentTransactions")}</CardTitle>
            <Link href="/transactions" className="text-primary hover:underline">
              {t("viewAll")}
            </Link>
          </div>
          <CardContent>
            {recentLoading ? (
              <LoadingSpinner text={tc("loading")} className="py-6" />
            ) : recentError ? (
              <div role="alert" className="py-8 text-center space-y-3">
                <p className="text-sm text-destructive">{t("recentLoadError")}</p>
                <Button variant="outline" onClick={() => refetchRecent()}>
                  {t("retry")}
                </Button>
              </div>
            ) : recentItems.length === 0 ? (
              <p className="text-sm text-muted-foreground py-8 text-center">{t("noRecent")}</p>
            ) : (
              <ul className="divide-y divide-border/60">
                {recentItems.map((tx) => {
                  const isExpense = tx?.type === TransactionType.EXPENSE && !tx.refundOf;
                  const category = items.find(item=>item.categoryId===tx.categoryId)?.categoryName;
                  const amount = Math.abs(Number(tx?.amount?.minorUnits ?? 0));
                  return (
                    <li key={tx?.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0 flex items-center gap-2">
                        <span
                          className={`inline-flex items-center justify-center size-9 rounded-lg shrink-0 ${
                            isExpense
                              ? "bg-[hsl(var(--negative)/0.15)] text-[hsl(var(--negative))]"
                              : "bg-[hsl(var(--positive)/0.15)] text-[hsl(var(--positive))]"
                          }`}
                        >
                          <CategoryIcon name={category || tx.comment || ""} income={!isExpense} size={18} />
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-foreground truncate">
                            {tx.refundOf && tt("refund") + " · "}
                            {tx?.comment || category || tt("noComment")}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {tx.comment && category && tx.comment !== category && category+" · "}
                            {tx?.occurredAt?.seconds
                              ? new Date(Number(tx.occurredAt.seconds) * 1000).toLocaleDateString(locale)
                              : ""}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`money text-sm font-medium text-right ${
                          isExpense ? "text-[hsl(var(--negative))]" : "text-[hsl(var(--positive))]"
                        }`}
                      >
                        {!hidden && (isExpense ? "−" : "+")}
                        {displayMoney(amount, tx?.amount?.currencyCode || currencyCode)}
                        {!hidden && tx.displayAmount && tx.amount?.currencyCode !== tx.displayAmount.currencyCode && (
                          <span className="block text-xs text-muted-foreground">
                            ≈{" "}
                            {displayMoney(
                              tx.refundOf
                                ? -Number(tx.displayAmount.minorUnits)
                                : Number(tx.displayAmount.minorUnits),
                              tx.displayAmount.currencyCode,
                            )}
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>}

      <nav aria-label={t("sections")} className="flex flex-wrap gap-2">
        {sections.map((s) => (
          <Link className="btn btn-outline btn-sm gap-2" key={s.href} href={s.href}>
            <Icon name={s.icon} size={15} />
            {s.title}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export default function HomePage() {
  return <DashboardInner />;
}
