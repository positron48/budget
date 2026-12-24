import { useAmountVisibility, useMoneyFormatter } from "@/components/AmountVisibility";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useClients } from "@/app/providers";
import { Card, CardHeader, CardContent, CardTitle, Button } from "@/components";
import { assetMoney } from "@/lib/assets";
import { comparisonPeriods, expenseChanges } from "@/lib/expense-changes";
import type { GetMonthlySummaryResponse } from "@/proto/budget/v1/report_pb";
import { TransactionType } from "@/proto/budget/v1/common_pb";

type MonthRequest = {
  year: number; month: number; locale: string; targetCurrencyCode: string;
  timeZone: string; timezoneOffsetMinutes: number; excludeExtraordinary: boolean; throughDay: number;
};

export function useMonthlyReport(tenant: string | undefined, request: MonthRequest) {
  const { report } = useClients();
  return useQuery<GetMonthlySummaryResponse>({
    queryKey: ["monthly", tenant, request],
    queryFn: () => report.getMonthlySummary(request),
    enabled: !!tenant,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });
}

type Periods = NonNullable<ReturnType<typeof comparisonPeriods>>;

export function ExpenseChanges({ tenant, request, periods }: {
  tenant: string | undefined; request: MonthRequest; periods: Periods;
}) {
  const { hidden } = useAmountVisibility();
  const displayAssetMoney = useMoneyFormatter(assetMoney);
  const t = useTranslations("reports");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [expanded, setExpanded] = useState(false);
  const periodRequest = ({ year, month, throughDay }: Periods["current"]) => ({ ...request, year, month, throughDay });
  const previous = useMonthlyReport(tenant, periodRequest(periods.previous));
  const current = useMonthlyReport(tenant, periodRequest(periods.current));
  const formatter = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" });
  const label = (p: Periods["current"]) => formatter.formatRange(new Date(p.from + "T00:00:00"), new Date(p.to + "T00:00:00"));
  const money = (value: bigint) => displayAssetMoney(value, request.targetCurrencyCode, locale);
  const signed = (value: bigint) => (!hidden && value > 0n ? "+" : "") + money(value);
  const rows = expenseChanges(previous.data?.items ?? [], current.data?.items ?? []);
  const delta = (current.data?.totalExpense?.minorUnits ?? 0n) - (previous.data?.totalExpense?.minorUnits ?? 0n);
  function purchases(id: string, period: Periods["current"]) {
    const params = new URLSearchParams({ category: id, from: period.from, to: period.to, type: "expense" });
    if (request.excludeExtraordinary) params.set("excludeExtraordinary", "1");
    return "/transactions?" + params;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("expenseChanges")}</CardTitle>
        <p className="text-sm text-muted-foreground">{t("comparedPeriods", { current: label(periods.current), previous: label(periods.previous) })}</p>
      </CardHeader>
      <CardContent>
        {previous.isError || current.isError ? <p role="alert">{t("comparisonError")}</p>
          : !previous.data || !current.data ? <p>{tc("loading")}</p> : <>
            <p className="text-lg font-semibold">{delta === 0n ? t("unchangedTotal") : t(delta > 0n ? "expensesUp" : "expensesDown", { amount: money(delta > 0n ? delta : -delta) })}</p>
            {!previous.data.items.some(item => item.type === TransactionType.EXPENSE) &&
              <p className="mt-1 text-sm text-muted-foreground">{t("emptyPreviousExpenses")}</p>}
            {rows.length > 0 && <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-muted-foreground">
                  <th scope="col" className="py-2 text-left">{t("category")}</th>
                  <th scope="col" className="px-2 text-right">{t("previousPeriod")}</th>
                  <th scope="col" className="px-2 text-right">{t("selectedPeriod")}</th>
                  <th scope="col" className="py-2 text-right">{t("difference")}</th>
                </tr></thead>
                <tbody>{(expanded ? rows : rows.slice(0, 5)).map(row => (
                  <tr key={row.id} className="border-b last:border-0">
                    <th scope="row" className="py-2 text-left font-medium">{row.name}</th>
                    {(["previous", "current"] as const).map(side => <td className="px-2 text-right tabular-nums" key={side}>
                      <Link className="underline decoration-dotted underline-offset-4" href={purchases(row.id, periods[side])}
                        aria-label={t("openCategoryPurchases", { category: row.name, period: label(periods[side]), amount: money(row[side]) })}>
                        {money(row[side])}
                      </Link>
                    </td>)}
                    <td className="py-2 text-right font-medium tabular-nums">{signed(row.delta)}</td>
                  </tr>
                ))}</tbody>
              </table>
              {rows.length > 5 && <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? t("showFewerChanges") : t("showAllChanges", { count: rows.length })}
              </Button>}
            </div>}
          </>}
      </CardContent>
    </Card>
  );
}
