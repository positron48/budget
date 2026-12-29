import { describe, expect, it } from "vitest";
import {
  Kind,
  choices,
  day,
  localDate,
  matchChoice,
  minor,
  money,
  parseExport,
  totals,
} from "../ui/model";
import { CategoryKind } from "../../web/proto/budget/v1/common_pb";
import type { Category } from "../../web/proto/budget/v1/category_pb";

const expense = {
  category: "Еда",
  remark: "Хлеб",
  amount: "1\u00a0234,56",
  currency: "RUB",
  type: "Расходы",
  account: "",
  date: "2026-03-29",
  pictures: [],
};
const income = {
  ...expense,
  category: "Зарплата",
  type: "Доходы",
  amount: "2 100",
};
const parse = (...rows: unknown[]) => parseExport(JSON.stringify(rows));

describe("Money Manager", () => {
  it("keeps currencies and operation types separate", async () => {
    const rows = await parse(income, expense, {
      ...expense,
      amount: "2.01",
      currency: "EUR",
    });
    expect(totals(rows)).toEqual([
      { currency: "RUB", expense: 123456n, income: 210000n },
      { currency: "EUR", expense: 201n, income: 0n },
    ]);
    expect(day(localDate(rows[1].date))).toBe(expense.date);
    expect(rows[1].comment).toBe("Хлеб");
  });
  it("keeps twin purchases and produces stable keys across overlapping exports", async () => {
    const [a, b] = await parse(expense, expense);
    const [, first, second] = await parse(
      income,
      { ...expense, amount: "1234.56" },
      expense,
    );
    expect(a.key).not.toBe(b.key);
    expect([first.key, second.key]).toEqual([a.key, b.key]);
    expect(a.key.length).toBeLessThan(128);
  });
  it.each([
    { currency: "USD" },
    { date: "2026-02-29" },
    { type: "Перевод" },
    { category: "" },
    { amount: "0" },
    { amount: "1,222" },
    { amount: "10 5" },
    { amount: "-5" },
    { remark: {} },
  ])("rejects the whole preview for %o", async (patch) => {
    await expect(parse(income, { ...expense, ...patch })).rejects.toThrow(
      "Строка 2",
    );
  });
  it("reuses Russian starter translations and preserves the category kind", () => {
    const cats = [
      {
        id: "g",
        kind: CategoryKind.EXPENSE,
        code: "groceries",
        isActive: true,
        translations: [{ locale: "ru", name: "Продукты" }],
      },
    ] as Category[];
    expect(matchChoice(Kind.EXPENSE, "Еда", cats).id).toBe("g");
    expect(matchChoice(Kind.INCOME, "Еда", cats).id).toBeUndefined();
    expect(
      choices(Kind.EXPENSE, cats).filter((c) => c.id === "g"),
    ).toHaveLength(1);
  });
  it("does not round minor units through floating point", () => {
    expect(minor("99\u202f999\u202f999\u202f999\u202f999,99")).toBe(
      9999999999999999n,
    );
    expect(money(-199n, "EUR")).toBe("−1,99 €");
    expect(minor("0", true)).toBe(0n);
  });
});
