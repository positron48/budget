import { describe, it, expect } from "vitest";
import { icons, iconGroups, findIcons } from "../ui/iconCatalog";
import { badgeCode } from "../ui/common";
import { Kind, planImport, type Imported } from "../ui/model";
import { categorySymbol } from "../../web/lib/categorySymbols";
import type { Category } from "../../web/proto/budget/v1/category_pb";
import { CategoryKind } from "../../web/proto/budget/v1/common_pb";

const food = {
  id: "id",
  kind: CategoryKind.EXPENSE,
  code: "groceries",
  isActive: true,
  translations: [{ locale: "ru", name: "Продукты" }],
} as Category;
const row = (category: string, type: Kind = Kind.EXPENSE) =>
  ({ category, type }) as Imported;
describe("category preview", () => {
  it("groups aliases by source and type, maps to existing IDs or new categories", () => {
    const plan = planImport(
      [row("Еда"), row("еда"), row("Еда", Kind.INCOME), row("Такси")],
      [food],
    );
    expect(plan.blocked).toBe(false);
    expect(
      plan.mappings.map((m) => [m.choice.name, m.count, m.choice.id]),
    ).toEqual([
      ["Продукты", 2, "id"],
      ["Еда", 1, undefined],
      ["Такси", 1, undefined],
    ]);
    expect(plan.targets[0]).toBe(plan.targets[1]);
  });
  it("does not create an alias of a hidden category", () => {
    const plan = planImport(
      [row("Супермаркет")],
      [{ ...food, isActive: false }],
    );
    expect(plan.blocked).toBe(true);
    expect(plan.targets[0].id).toBe(food.id);
  });
  it("prefers an exact category name to an alias", () => {
    const explicit = {
      ...food,
      id: "exact",
      code: "mine",
      translations: [{ locale: "ru", name: "Еда" }],
    } as Category;
    expect(planImport([row("Еда")], [food, explicit]).targets[0].id).toBe(
      "exact",
    );
  });
});
describe("mobile artwork and journal rules", () => {
  it.each([
    ["Такси", "transport", "transport"],
    ["Транспорт", "transport", "transport"],
    ["Дом", "household", "home"],
    ["Подарки", "gifts", "gifts"],
    ["Зарплата", "salary", "salary"],
    ["Образование", "education", "education"],
    ["Аренда квартиры", "rent", "rent"],
    ["Доставка еды", "dining", "cafes"],
    ["Питомцы", "pets", "pets"],
  ])("%s follows the journal", (name, symbol, code) => {
    expect(categorySymbol(name)).toBe(symbol);
    expect(badgeCode(name, Kind.EXPENSE)).toBe(code);
    expect(icons[code]).toBeDefined();
  });
  it("preserves local overrides and supports returning to automatic mode", () => {
    expect(badgeCode("Такси", Kind.EXPENSE, "gifts")).toBe("gifts");
    expect(badgeCode("Такси", Kind.EXPENSE, "")).toBe("transport");
    expect(badgeCode("Такси", Kind.EXPENSE, "invalid")).toBe("transport");
    expect(badgeCode("Неизвестно", Kind.INCOME)).toBe("other_income");
    expect(badgeCode("Неизвестно", Kind.EXPENSE)).toBe("other");
  });
});
describe("icon picker", () => {
  const results = (q: string, group?: string) =>
    findIcons(q, group).flatMap((g) => g.items.map((i) => i.code));
  it("keeps all artwork individually selectable with stable codes", () => {
    const all = iconGroups.flatMap((g) => g.items);
    expect(iconGroups).toHaveLength(18);
    expect(all.length).toBeGreaterThanOrEqual(200);
    expect(new Set(all.map((i) => i.glyph)).size).toBe(all.length);
    expect(Object.keys(icons)).toHaveLength(all.length);
    for (const code of [
      "other",
      "groceries",
      "cafes",
      "delivery",
      "gifts",
      "home",
      "clothes",
      "transport",
      "phone",
      "beauty",
      "education",
      "health",
      "leisure",
      "salary",
      "interest",
      "other_income",
      "rent",
      "utilities",
      "coffee",
      "housing",
      "travel",
      "repairs",
      "hobbies",
      "fuel",
      "books",
      "pets",
      "sport",
      "freelance",
    ]) {
      expect(badgeCode("", Kind.EXPENSE, code)).toBe(code);
    }
  });
  it("matches Russian titles, words, aliases and selected groups", () => {
    expect(results("  Ногти  ")).toEqual(["polish"]);
    expect(results("расческа")).toEqual(["comb"]);
    expect(results("самокат")).toContain("scooter");
    expect(results("курьер", "Доставка")).toEqual(["scooter", "delivery"]);
    expect(results("курьер", "Шоппинг")).toEqual([]);
    expect(results("шоппинг")).toHaveLength(15);
    expect(results("доставка еда")).toContain("sushi");
    expect(results("прочее")).toContain("rainbow");
  });
});
