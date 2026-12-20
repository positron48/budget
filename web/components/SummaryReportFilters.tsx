"use client";

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import Button from "./Button";
import { formatDateLocal } from "@/lib/utils";
import { calendarDate } from "@/lib/transaction-period";
import { useDisplayCurrency } from "@/lib/display-currency";
import { useClients } from "@/app/providers";
import type { GetDateRangeResponse } from "@/proto/budget/v1/report_pb";

interface Props {
  from: string;
  to: string;
  onRangeChange: (from: string, to: string) => void;
}

export default function SummaryReportFilters({ from, to, onRangeChange }: Props) {
  const t = useTranslations("reports");
  const locale = useLocale();
  const { tenant } = useDisplayCurrency();
  const { report } = useClients();
  const { data, isError, refetch } = useQuery<GetDateRangeResponse>({
    queryKey: ["dateRange", tenant, locale],
    queryFn: () => report.getDateRange({ locale, timezoneOffsetMinutes: new Date().getTimezoneOffset() }),
    enabled: !!tenant,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [draft, setDraft] = useState({ from, to });
  useEffect(() => setDraft({ from, to }), [from, to]);
  const year = new Date().getFullYear();
  const first = calendarDate(data?.earliestDate ?? null);
  const last = calendarDate(data?.latestDate ?? null);
  const presets = [
    { label: t("currentYear"), from: year + "-01-01", to: year + "-12-31" },
    { label: t("lastYear"), from: year - 1 + "-01-01", to: year - 1 + "-12-31" },
    {
      label: t("allTime"),
      from: first && first.slice(0, 7) + "-01",
      to: last && formatDateLocal(new Date(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 0)),
    },
  ];
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-3">
      <div className="quick-periods flex flex-wrap gap-2">
        {presets.map((range) => (
          <Button
            size="sm"
            key={range.label}
            disabled={!range.from || !range.to}
            variant={range.from === from && range.to === to ? "primary" : "outline"}
            onClick={() => range.from && range.to && onRangeChange(range.from, range.to)}
          >
            {range.label}
          </Button>
        ))}
      </div>
      {(["from", "to"] as const).map((field) => (
        <label key={field} className="flex items-center gap-2 text-xs text-muted-foreground">
          {t(field)}
          <input
            type="date"
            className="input text-foreground"
            value={draft[field]}
            onChange={(e) => {
              const value = e.target.value;
              setDraft({ ...draft, [field]: value });
              if (calendarDate(value)) onRangeChange(field === "from" ? value : from, field === "to" ? value : to);
            }}
            onBlur={() => setDraft({ from, to })}
          />
        </label>
      ))}
      {isError && (
        <button className="underline text-destructive" onClick={() => refetch()}>
          {t("rangeError")} ↻
        </button>
      )}
    </div>
  );
}
