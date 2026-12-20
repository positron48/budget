import { expect, test } from "@playwright/test";
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { TransactionService } from "../proto/budget/v1/transaction_pb";
import { CategoryService } from "../proto/budget/v1/category_pb";
import { TenantService } from "../proto/budget/v1/tenant_pb";
import { AssetService } from "../proto/budget/v1/asset_pb";
import { InvestmentService } from "../proto/budget/v1/investment_pb";

test("разделение сохранённой покупки из журнала", async ({ page, context }, info) => {
  await context.addCookies([{ name: "NEXT_LOCALE", value: "ru", url: info.project.use.baseURL! }]);
  await page.addInitScript(() => { localStorage.setItem("budget/access","test"); localStorage.setItem("budget/tenant","family"); });
  const services = [TransactionService, CategoryService, TenantService, AssetService, InvestmentService];
  const money = { currencyCode: "EUR", minorUnits: 6400n };
  let categoryParts: { categoryId: string; minorUnits: bigint }[] = [];
  let writes = 0;
  await page.route("**/budget.v1.*/*", async route => {
    const path = new URL(route.request().url()).pathname;
    const service = services.find(s => path.includes(s.typeName + "/"));
    const method = service?.methods.find(m => path.endsWith("/" + m.name));
    if (!method) throw new Error(path);
    const wire = route.request().postDataBuffer()!;
    const input: any = fromBinary(method.input, wire.subarray(5, 5 + wire.readUInt32BE(1)));
    let data: any = {};
    const purchase = () => ({ id: "purchase", type: 2, categoryId: "food", amount: money, comment: "Магазин",
      occurredAt: { seconds: BigInt(Math.floor(Date.now()/1000)) }, categoryParts, splitVersion: BigInt(writes) });
    if (method.name === "ListMyTenants") data = { memberships: [{ tenant: { id: "family", name: "Family", defaultCurrencyCode: "EUR" }, role: 1 }] };
    if (method.name === "ListCategories" && input.kind === 2) data = { categories: [["food","Продукты"],["house","Бытовая химия"]].map(([id,code]) => ({ id, code, kind: 2, isActive: true })) };
    if (method.name === "ListTransactions") data = { transactions: [purchase()], page: { page: 1, pageSize: 20, totalItems: 1n, totalPages: 1 } };
    if (method.name === "GetTransactionsTotals") data = { totalExpense: money };
    if (method.name === "SetTransactionSplit") {
      expect(input.id).toBe("purchase");
      expect(input.expectedVersion).toBe(0n);
      expect(input.categoryParts.map((p: any) => [p.categoryId,p.minorUnits])).toEqual([["house",1500n]]);
      categoryParts = input.categoryParts; writes++; data = { transaction: purchase() };
    }
    const body = Buffer.from(toBinary(method.output,create(method.output, data)));
    const trailer = Buffer.from("grpc-status: 0\r\n");
    const head = Buffer.alloc(5), end = Buffer.alloc(5); head.writeUInt32BE(body.length,1); end[0]=128; end.writeUInt32BE(trailer.length,1);
    await route.fulfill({ status: 200, contentType: "application/grpc-web+proto", body: Buffer.concat([head, body, end, trailer]) });
  });
  await page.goto("/transactions");
  const row = page.getByRole("row").filter({ hasText: "Магазин" });
  await row.getByRole("button",{name:/Действия/}).click();
  await page.getByRole("button",{name:"Разделить чек", exact:true}).click();
  const dialog = page.getByRole("dialog", { name: "Разделение чека" });
  await dialog.getByRole("combobox").selectOption("house");
  await dialog.getByRole("textbox").fill("15");
  await expect(dialog.getByText(/Остаётся в/)).toContainText("49,00");
  await dialog.getByRole("button", { name:"Сохранить" }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByRole("listitem").filter({hasText:"Бытовая химия"})).toContainText("15,00");
  await expect(row.getByRole("listitem").filter({hasText:"Продукты"})).toContainText("49,00");
  expect(writes).toBe(1);
});
