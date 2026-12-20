import { formatDateLocal } from "./utils";

export function calendarDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  return formatDateLocal(new Date(value + "T00:00:00")) === value ? value : undefined;
}

export function transactionDateRange(from: string, to: string) {
  const end = new Date(to + "T00:00:00");
  end.setDate(end.getDate() + 1);
  const seconds = (date: Date) => BigInt(Math.floor(date.getTime() / 1000));
  return {
    ...(from && { from: { seconds: seconds(new Date(from + "T00:00:00")) } }),
    ...(to && { to: { seconds: seconds(end) } }),
  };
}

export type JournalPeriod = { from: string; to: string; excludeExtraordinary?: boolean };

export function journalHref(period: JournalPeriod, type?: "expense" | "income", category?: string) {
  const params = new URLSearchParams({ from: period.from, to: period.to });
  if (type) params.set("type", type);
  if (category) params.set("category", category);
  if (period.excludeExtraordinary) params.set("excludeExtraordinary", "1");
  return "/transactions?" + params;
}
