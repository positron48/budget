import { describe, expect, it } from "vitest";
import { comparisonPeriods, expenseChanges } from "@/lib/expense-changes";
import { create } from "@bufbuild/protobuf";
import { MonthlyCategorySummaryItemSchema } from "@/proto/budget/v1/report_pb";
import { TransactionType } from "@/proto/budget/v1/common_pb";

describe("monthly expense comparisons", () => {
  it("compares completed months in full across years", () => {
    const p = comparisonPeriods(2026, 1, new Date(2026, 10, 29))!;
    expect([p.previous.from, p.previous.to, p.current.from, p.current.to]).toEqual(["2025-12-01", "2025-12-31", "2026-01-01", "2026-01-31"]);
  });
  it("uses the same inclusive cutoff in both periods, including a shorter February", () => {
    for (const [year, day] of [[2024, 29], [2026, 28]]) {
      const p = comparisonPeriods(year, 3, new Date(year, 2, 30))!;
      expect([p.previous.to, p.current.to]).toEqual([`${year}-02-${day}`, `${year}-03-${day}`]);
      expect([p.previous.throughDay, p.current.throughDay]).toEqual([0, day]);
    }
    const p = comparisonPeriods(2026, 1, new Date(2026, 0, 1))!;
    expect([p.previous.to, p.current.to]).toEqual(["2025-12-01", "2026-01-01"]);
    expect(comparisonPeriods(2026, 2, new Date(2026, 0, 29))).toBeNull();
  });
  it("ranks signed changes including refunds, new and missing categories, and excludes income", () => {
    const item = (categoryId: string, minorUnits: bigint, type = TransactionType.EXPENSE) =>
      create(MonthlyCategorySummaryItemSchema, { categoryId, type, total: { currencyCode: "EUR", minorUnits } });
    const previous = [item("food", 500n), item("train", 700n), item("bills", 300n), item("same", 2n)];
    const current = [item("food", -250n), item("bills", 1300n), item("new", 150n), item("same", 2n), item("salary", 100000n, TransactionType.INCOME)];
    expect(expenseChanges(previous, current).map(({id, delta}) => [id, delta]))
      .toEqual([["bills", 1000n], ["food", -750n], ["train", -700n], ["new", 150n]]);
  });
});
