import { TransactionType } from "@/proto/budget/v1/common_pb";
import type { MonthlyCategorySummaryItem } from "@/proto/budget/v1/report_pb";
import { formatDateLocal } from "./utils";

export function comparisonPeriods(year: number, month: number, today: Date) {
  const start = new Date(year, month - 1, 1);
  const previousStart = new Date(year, month - 2, 1);
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  if (start > thisMonth) return null;

  const previousDays = new Date(year, month - 1, 0).getDate();
  const days = +start === +thisMonth ? Math.min(today.getDate(), previousDays) : 0;
  function period(first: Date) {
    const y = first.getFullYear();
    const m = first.getMonth() + 1;
    const last = new Date(y, m, 0);
    const throughDay = days === last.getDate() ? 0 : days;
    const end = throughDay ? new Date(y, m - 1, throughDay) : last;
    return { year: y, month: m, throughDay, from: formatDateLocal(first), to: formatDateLocal(end) };
  }
  return { previous: period(previousStart), current: period(start) };
}

type ExpenseItem = Pick<MonthlyCategorySummaryItem, "type" | "categoryId" | "categoryName" | "total">;

export function expenseChanges(previous: ExpenseItem[], current: ExpenseItem[]) {
  const rows = new Map<string, {id: string; name: string; previous: bigint; current: bigint}>();
  for (const period of ["previous", "current"] as const) {
    for (const item of period === "previous" ? previous : current) {
      if (item.type !== TransactionType.EXPENSE) continue;
      const row = rows.get(item.categoryId) ?? { id: item.categoryId, name: item.categoryId, previous: 0n, current: 0n };
      if (item.categoryName) row.name = item.categoryName;
      row[period] = item.total?.minorUnits ?? 0n;
      rows.set(row.id, row);
    }
  }
  const magnitude = (n: bigint) => n < 0n ? -n : n;
  return Array.from(rows.values(), row => ({ ...row, delta: row.current - row.previous }))
    .filter(row => row.delta !== 0n)
    .sort((a, b) => {
      const diff = magnitude(b.delta) - magnitude(a.delta);
      return diff > 0n ? 1 : diff < 0n ? -1 : a.name.localeCompare(b.name);
    });
}
