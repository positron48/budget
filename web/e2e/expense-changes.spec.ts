import { expect, test } from "@playwright/test";
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { ReportService } from "../proto/budget/v1/report_pb";
import { TransactionService } from "../proto/budget/v1/transaction_pb";
import { TenantService } from "../proto/budget/v1/tenant_pb";
import { CategoryService } from "../proto/budget/v1/category_pb";
import { AssetService } from "../proto/budget/v1/asset_pb";
import { InvestmentService } from "../proto/budget/v1/investment_pb";

test.use({ timezoneId: "Europe/Madrid" });

test("из сравнения расходов открываются операции обоих периодов с теми же фильтрами", async ({ page, context }, info) => {
  await page.clock.setFixedTime(new Date("2026-03-30T12:00:00Z"));
  await context.addCookies([{ name: "NEXT_LOCALE", value: "ru", url: info.project.use.baseURL! }]);
  await page.addInitScript(() => {
    localStorage.setItem("budget/access", "test");
    localStorage.setItem("budget/tenant", "family");
    localStorage.setItem("budget:display-currency:family", "EUR");
  });
  const services = [ReportService, TransactionService, TenantService, CategoryService, AssetService, InvestmentService];
  const checked = new Set<string>();
  await page.route("**/budget.v1.*/*", async route => {
    const path = new URL(route.request().url()).pathname;
    const method = services.find(s => path.includes(s.typeName + "/"))?.methods.find(m => path.endsWith("/" + m.name));
    if (!method) throw new Error(path);
    const wire = route.request().postDataBuffer()!;
    const input: any = fromBinary(method.input, wire.subarray(5, 5 + wire.readUInt32BE(1)));
    const money = (minorUnits: bigint) => ({ currencyCode: "EUR", minorUnits });
    let data: any = {};
    if (method.name === "ListMyTenants") data = { memberships: [{ tenant: { id: "family", name: "Family", defaultCurrencyCode: "EUR" }, role: 1 }] };
    if (method.name === "GetMonthlySummary") {
      expect(input.timeZone).toBe("Europe/Madrid");
      expect(input.locale).toBe("ru");
      // March 29–31 and one-off purchases must not contribute to the comparison.
      const amount = input.month === 2 ? 500n : input.throughDay === 28 ? (input.excludeExtraordinary ? 1750n : 4750n) : 8500n;
      data = { totalExpense: money(amount), items: [{ type: 2, categoryName: "Продукты", categoryId: "food", total: money(amount) }] };
    }
    if (method.name === "ListCategories" && input.kind === 2) data = { categories: [{ id: "food", kind: 2, code: "Продукты", isActive: true }] };
    if (method.name === "ListTransactions" || method.name === "GetTransactionsTotals") {
      expect(input.categoryIds).toEqual(["food"]);
      expect(input.type).toBe(2);
      expect(input.excludeExtraordinary).toBe(true);
      const from = new Date(Number(input.dateRange.from.seconds) * 1000).toISOString();
      const to = new Date(Number(input.dateRange.to.seconds) * 1000).toISOString();
      const previous = from === "2026-01-31T23:00:00.000Z";
      expect(from).toBe(previous ? "2026-01-31T23:00:00.000Z" : "2026-02-28T23:00:00.000Z");
      expect(to).toBe(previous ? "2026-02-28T23:00:00.000Z" : "2026-03-28T23:00:00.000Z");
      checked.add(method.name + (previous ? "February" : "March"));
      const amount = money(previous ? 500n : 1750n);
      if (method.name === "ListTransactions") data = {
        transactions: [{ id: "purchase", type: 2, categoryId: "food", amount, comment: "Mercado", occurredAt: input.dateRange.from }],
        page: { page: 1, totalItems: 1n, totalPages: 1 },
      };
      else data = { totalExpense: amount };
    }
    const body = Buffer.from(toBinary(method.output, create(method.output, data)));
    const trailer = Buffer.from("grpc-status: 0\r\n");
    const head = Buffer.alloc(5), end = Buffer.alloc(5);
    head.writeUInt32BE(body.length, 1);
    end[0] = 128;
    end.writeUInt32BE(trailer.length, 1);
    await route.fulfill({ contentType: "application/grpc-web+proto", body: Buffer.concat([head, body, end, trailer]) });
  });
  for (const [index, month] of [[0, "February"], [1, "March"]] as const) {
    await page.goto("/reports");
    await expect(page.getByText(/Расходы выросли на 42,50/)).toBeVisible();
    await page.getByRole("checkbox", { name: "Учитывать разовые операции" }).uncheck();
    await expect(page.getByText(/Расходы выросли на 12,50/)).toBeVisible();
    await page.getByRole("link", { name: /Продукты.*открыть операции/ }).nth(index).click();
    await expect(page.getByText("Mercado")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Учитывать разовые операции" })).not.toBeChecked();
    await expect.poll(() => checked.has("ListTransactions" + month) && checked.has("GetTransactionsTotals" + month)).toBe(true);
  }
});
