"use client";
import { useRelativeScale } from "@/components/AmountVisibility";

import { useMoneyFormatter } from "@/components/AmountVisibility";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useClients } from "@/app/providers";
import { assetMoney, valueAssetAccounts } from "@/lib/assets";
import { chartScale } from "@/lib/portfolio-chart";
import type { GetOverviewResponse } from "@/proto/budget/v1/asset_pb";

type Month = { label: string; end: Date };

function monthsEndingIn(date: Date): Month[] {
  return Array.from({ length: 13 }, (_, index) => {
    const year = date.getFullYear();
    const month = date.getMonth() + index - 12;
    const start = new Date(year, month, 1);
    return {
      label: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`,
      end: new Date(new Date(year, month + 1, 1).getTime() - 1),
    };
  });
}

function balance(overview: GetOverviewResponse, currency: string, includeProperty: boolean) {
  const accounts = overview.accounts.filter(account => includeProperty || account.kind !== "property");
  const rates = new Map(overview.rates.map(rate => [rate.fromCurrencyCode, rate.rateDecimal]));
  const { total, incomplete } = valueAssetAccounts(accounts, rates, currency);
  const known = accounts.some(account => account.balances.length > 0);
  return { total, known, incomplete };
}

type Point = { label: string; total?: bigint; change?: bigint };

function MonthlyBalances({ points, currency }: { points: Point[]; currency: string }) {
  const displayAssetMoney = useMoneyFormatter(assetMoney);
  const t = useTranslations("assets");
  const locale = useLocale();
  const [selected, setSelected] = useState<string>();
  const active = points.find(point => point.label === selected);
  const values = points.flatMap(point => [Number(point.total ?? 0n) / 100, Number(point.change ?? 0n) / 100]);
  const { min, max, ticks } = chartScale(Math.min(0, ...values), Math.max(0, ...values));
  const x = (index: number) => 126 + index * 72;
  const y = (value: number) => 20 + 190 * (max - value) / (max - min);
  const relative = useRelativeScale(Math.max(0, ...values.map(Math.abs)));
  const axis = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const pointLabel = (point: Point) => [
    point.label,
    point.total === undefined ? t("balanceChartUnavailable") : relative?.format(Number(point.total) / 100) ?? displayAssetMoney(point.total, currency, locale),
    ...(point.change === undefined ? [] : [t("balanceChartChange", {
      amount: relative?.format(Number(point.change) / 100) ?? displayAssetMoney(point.change, currency, locale),
    })]),
  ].join(" · ");

  let previousKnown = false;
  const line = points.map((point, index) => {
    const command = previousKnown ? "L" : "M";
    previousKnown = point.total !== undefined;
    return point.total === undefined ? "" : `${command}${x(index)},${y(Number(point.total) / 100)}`;
  }).join(" ");

  return (
    <div className="relative">
      {relative && <p className="text-xs text-muted-foreground">{relative.label}</p>}
      <div className="overflow-x-auto">
        <svg viewBox="0 0 960 244" className="w-full min-w-[640px]" role="group" aria-label={t("balanceChartTitle")}>
          {ticks.map(tick => (
            <g key={tick} aria-hidden="true">
              <line x1="94" x2="950" y1={y(tick)} y2={y(tick)} stroke="currentColor" opacity={tick === 0 ? 0.4 : 0.12} />
              <text x="88" y={y(tick) + 4} textAnchor="end" fontSize="11" className="fill-muted-foreground">
                {relative?.format(tick) ?? axis.format(tick)}
              </text>
            </g>
          ))}
          {points.map((point, index) => {
            const change = Number(point.change ?? 0n) / 100;
            return change === 0 ? null : (
              <rect key={point.label} x={x(index) - 13} y={Math.min(y(0), y(change))}
                width="26" height={Math.abs(y(0) - y(change))} rx="3"
                fill={change > 0 ? "hsl(var(--chart-mixed-1))" : "hsl(var(--chart-mixed-4))"} opacity="0.28" />
            );
          })}
          <path d={line} fill="none" stroke="hsl(var(--chart-mixed-2))" strokeWidth="3" strokeLinejoin="round" />
          {points.map((point, index) => (
            <g key={point.label} tabIndex={0} role="img" aria-label={pointLabel(point)}
              onFocus={() => setSelected(point.label)} onBlur={() => setSelected(undefined)}
              onPointerEnter={() => setSelected(point.label)} onPointerLeave={() => setSelected(undefined)}
              onClick={() => setSelected(point.label)}>
              {point.total !== undefined && (
                <circle cx={x(index)} cy={y(Number(point.total) / 100)} r={active === point ? 6 : 4}
                  fill={point.total >= 0n ? "hsl(var(--chart-mixed-1))" : "hsl(var(--chart-mixed-4))"} stroke="hsl(var(--card))" strokeWidth="2" />
              )}
              <text x={x(index)} y="232" textAnchor="middle" fontSize="11" className="fill-muted-foreground">
                {point.label}
              </text>
              <rect x={x(index) - 32} y="14" width="64" height="226" fill="transparent" />
            </g>
          ))}
        </svg>
      </div>
      {active && (
        <p aria-hidden="true" className="pointer-events-none absolute right-3 top-1 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm">
          {pointLabel(active)}
        </p>
      )}
    </div>
  );
}

export default function AssetBalanceChart({ tenant, currency, includeProperty, overview }: {
  tenant: string;
  currency: string;
  includeProperty: boolean;
  overview: GetOverviewResponse;
}) {
  const t = useTranslations("assets");
  const { asset } = useClients();
  const asOf = overview.asOf;
  const months = monthsEndingIn(asOf ? new Date(Number(asOf.seconds) * 1000) : new Date());
  const history = useQuery({
    queryKey: ["assets", "balance-chart", tenant, currency, months.at(-1)?.label],
    enabled: !!asOf,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const results: GetOverviewResponse[] = [];
      const closed = months.slice(0, -1);
      // Historical overviews may also value investment portfolios. Bound the number in flight.
      for (let index = 0; index < closed.length; index += 3) {
        signal.throwIfAborted();
        const batch = await Promise.all(closed.slice(index, index + 3).map(({ end }) =>
          asset.getOverview({
            targetCurrencyCode: currency,
            asOf: { seconds: BigInt(Math.floor(end.getTime() / 1000)), nanos: 999_999_000 },
          }, { signal }),
        ));
        results.push(...batch);
      }
      return results;
    },
  });
  if (!asOf) return null;

  let hasBalanceHistory = false;
  const balances = history.data?.concat(overview).map(value => {
    const { total, known, incomplete } = balance(value, currency, includeProperty);
    hasBalanceHistory ||= known;
    return { total: hasBalanceHistory && !incomplete ? total : undefined, incomplete };
  });
  const points = balances?.slice(1).map((current, index): Point => {
    const previous = balances[index].total;
    return {
      label: months[index + 1].label,
      total: current.total,
      change: previous === undefined || current.total === undefined ? undefined : current.total - previous,
    };
  });

  return (
    <section className="card my-4 p-4 sm:p-5" aria-labelledby="asset-balance-chart-title">
      <h2 id="asset-balance-chart-title" className="text-[17px] font-semibold">{t("balanceChartTitle")}</h2>
      <p className="mb-3 text-xs text-muted-foreground">{t("balanceChartDescription", { currency })}</p>
      {history.isError ? (
        <div role="alert" className="flex items-center gap-3 text-sm">
          {t("balanceChartError")}
          <button type="button" className="underline" onClick={() => void history.refetch()}>{t("retry")}</button>
        </div>
      ) : points ? (
        <>
          {points.some(point => point.total !== undefined)
            ? <MonthlyBalances key={currency} points={points} currency={currency} />
            : <p role="status" className="text-sm text-muted-foreground">{t("balanceChartUnavailable")}</p>}
          {balances?.some(value => value.incomplete) && (
            <p className="text-xs text-muted-foreground">{t("balanceChartIncomplete")}</p>
          )}
        </>
      ) : <p role="status" className="text-sm text-muted-foreground">{t("balanceChartLoading")}</p>}
    </section>
  );
}
