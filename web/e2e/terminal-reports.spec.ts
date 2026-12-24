import { expect, test } from "@playwright/test";
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { ReportService } from "../proto/budget/v1/report_pb";
import { TransactionService } from "../proto/budget/v1/transaction_pb";
import { TenantService } from "../proto/budget/v1/tenant_pb";
import { CategoryService } from "../proto/budget/v1/category_pb";
import { AssetService } from "../proto/budget/v1/asset_pb";
import { InvestmentService } from "../proto/budget/v1/investment_pb";
import { RecurringPaymentService } from "../proto/budget/v1/recurring_payment_pb";

test.use({ timezoneId: "Europe/Madrid" });

test("год, сводный отчёт и журнал сохраняют период, категории, валюту и разовые операции", async ({
  page,
  context,
}, info) => {
  const services = [
    ReportService,
    TransactionService,
    TenantService,
    CategoryService,
    AssetService,
    InvestmentService,
    RecurringPaymentService,
  ];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date("2026-12-19T12:00:00Z"));
  await context.addCookies(
    ["NEXT_LOCALE", "budget_theme"].map((name, i) => ({
      name,
      value: i ? "light" : "ru",
      url: info.project.use.baseURL!,
    })),
  );
  await page.addInitScript(() => {
    localStorage.setItem("budget/access", "fixture");
    localStorage.setItem("budget/tenant", "family");
  });
  const monthly = [
    ["salary", "Зарплата", 175000],
    ["bonus", "Подработка", 25000],
    ["rent", "Жильё", 61000],
    ["food", "Продукты", 34500],
    ["travel", "Путешествия", 16700],
    ["cafe", "Кафе", 11400],
    ["car", "Транспорт", 8600],
    ["books", "Книги", 4900],
    ["refund", "Возвраты", -2100],
  ] as const;
  let dense = false;
  const crowded = [
    ["salary", "Зарплата", 55000],
    ["bonus", "Подработка", 12200.75],
    ["rent", "Аренда", 120436.52],
    ["food", "Питание", 65000],
    ["travel", "Путешествия", 51000],
    ["house", "Дом", 22000],
    ["gift", "Подарки", 17000],
    ["utilities", "Коммунальные услуги", 14000],
    ["cafe", "Кафе/Ресторан", 13000],
    ["service", "Услуги", 12000],
    ["health", "Здоровье/медицина", 4600],
    ["hobby", "Хобби", 3900],
    ["transport", "Транспорт", 3500],
    ["clothes", "Одежда", 1500],
    ["fun", "Развлечения", 500],
  ] as const;
  const calls: { method: string; input: any }[] = [];
  await page.route("**/budget.v1.*/*", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = services
      .find((s) => path.includes(s.typeName + "/"))
      ?.methods.find((m) => path.endsWith("/" + m.name));
    if (!method) throw new Error(path);
    const wire = route.request().postDataBuffer()!;
    const input: any = fromBinary(method.input, wire.subarray(5, 5 + wire.readUInt32BE(1)));
    calls.push({ method: method.name, input });
    const money = (amount: number) => ({
      currencyCode: input.targetCurrencyCode || "RUB",
      minorUnits: BigInt(Math.round(amount * 100)),
    });
    const categories = (dense ? crowded : monthly).map(([categoryId, categoryName, amount], i) => {
      const values = Array.from({ length: 12 }, (_, m) =>
        input.fromDate ? amount + (i === 4 && m === 6 ? 99000 : i === 1 && m % 2 ? 5200 : 0) : amount,
      );
      return {
        categoryId,
        categoryName,
        type: i < 2 ? 1 : 2,
        monthlyTotals: values.map(money),
        total: money(input.fromDate ? values.reduce((a, b) => a + b, 0) : amount),
      };
    });
    const sum = (type: number) =>
      money(
        categories.filter((c) => c.type === type).reduce((a, c) => a + Number(c.total.minorUnits) / 100, 0),
      );
    const totals = { totalExpense: sum(2), totalIncome: sum(1) };
    let data: any = {};
    if (method.name === "ListMyTenants")
      data = {
        memberships: [{ tenant: { id: "family", name: "Семья", defaultCurrencyCode: "RUB" }, role: 1 }],
      };
    if (method.name === "GetMonthlySummary") data = { ...totals, items: categories };
    if (method.name === "GetSummaryReport")
      data = {
        ...totals,
        categories,
        months: Array.from(
          { length: 12 },
          (_, m) => input.fromDate.slice(0, 4) + "-" + String(m + 1).padStart(2, "0"),
        ),
      };
    if (method.name === "GetDateRange") data = { earliestDate: "2024-02-01", latestDate: "2026-12-19" };
    if (method.name === "ListCategories")
      data = {
        categories: categories
          .filter((c) => c.type === input.kind)
          .map((c) => ({ id: c.categoryId, code: c.categoryName, kind: c.type, isActive: true })),
      };
    if (method.name === "ListTransactions") {
      const rows = categories
        .filter(
          (c) =>
            (!input.type || c.type === input.type) &&
            (!input.categoryIds.length || input.categoryIds.includes(c.categoryId)),
        )
        .slice(0, input.page.pageSize);
      data = {
        transactions: rows.map((c, i) => ({
          id: c.categoryId,
          categoryId: c.categoryId,
          type: c.type,
          comment: c.categoryName,
          occurredAt: {
            seconds: (input.dateRange?.from?.seconds ?? 1796083200n) + BigInt((18 - i) * 86400 + 43200),
          },
          amount: c.total,
        })),
        page: { page: 1, pageSize: input.page.pageSize, totalItems: BigInt(rows.length), totalPages: 1 },
      };
    }
    if (method.name === "GetPaymentOverview")
      data = {
        summary: { exact: money(2850), estimated: money(0), total: 2, outstanding: 2 },
        occurrences: ["Интернет", "Страховка"].map((name, i) => ({
          id: String(i),
          name,
          currencyCode: "RUB",
          expectedAmount: i ? 195000n : 90000n,
          estimateSource: "exact",
          dueDate: i ? "2026-12-25" : "2026-12-21",
          status: "planned",
        })),
      };
    const body = Buffer.from(toBinary(method.output, create(method.output, data)));
    const trailer = Buffer.from("grpc-status: 0\r\n");
    const start = Buffer.alloc(5),
      end = Buffer.alloc(5);
    start.writeUInt32BE(body.length, 1);
    end[0] = 128;
    end.writeUInt32BE(trailer.length, 1);
    await route.fulfill({
      contentType: "application/grpc-web+proto",
      body: Buffer.concat([start, body, end, trailer]),
    });
  });

  const last = (name: string) => calls.findLast((c) => c.method === name)?.input;
  const capture = async (name: string) => {
    if (process.env.E2E_SCREENSHOT_DIR) {
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({
        path: process.env.E2E_SCREENSHOT_DIR + "/" + name + ".png",
        animations: "disabled",
      });
    }
  };
  const fit = async (width: number) => {
    await page.setViewportSize({ width, height: 970 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(0);
  };
  await page.goto("/");
  await expect(page.locator(".donut-label")).toHaveCount(6);
  await expect(page.getByText("Страховка")).toBeVisible();
  const hide = page.getByRole("button", { name: "Скрыть суммы" });
  const show = page.getByRole("button", { name: "Показать суммы" });
  await fit(320);
  expect(Math.abs((await hide.boundingBox())!.y - (await page.locator(".menu-toggle").boundingBox())!.y)).toBeLessThan(5);
  await hide.click();
  await expect(page.locator(".balance-panel")).toContainText("···");
  await expect(page.locator("main")).not.toContainText("₽");
  await expect(page.locator(".balance-ratio")).toContainText("%");
  await page.reload();
  await expect(page.getByText("Страховка")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("₽");
  await show.click();
  await expect(page.locator(".balance-panel")).toContainText("₽");
  for (const width of [320, 390, 768, 1024, 1360]) {
    await fit(width);
    await capture("overview-" + width);
  }
  await page.getByRole("button", { name: "Тёмная тема" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await capture("overview-dark");
  await page.getByRole("button", { name: "Светлая тема" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.locator("header nav").getByRole("link", { name: "Отчёты" }).click();
  await page.getByRole("tab", { name: "Год", exact: true }).click();
  await page.getByRole("button", { name: "Предыдущий год" }).click();
  await page.getByLabel("Учитывать разовые операции").uncheck();
  await expect(page.locator(".month-axis-link")).toHaveCount(12);
  await expect
    .poll(() => last("GetSummaryReport"))
    .toMatchObject({
      fromDate: "2025-01-01",
      toDate: "2025-12-31",
      targetCurrencyCode: "RUB",
      excludeExtraordinary: true,
    });
  const totals = await page.locator(".balance-panel").innerText();
  await expect(page.locator(".report-breakdown tr").filter({ hasText: "Возвраты" })).toContainText("—");
  await expect(page.locator(".report-breakdown tr").filter({ hasText: "Возвраты" })).toContainText("-25");
  await expect(page.locator("details summary").filter({hasText:"Итоги по категориям"})).toHaveCount(0);
  await expect(page.locator(".report-breakdown h2")).toHaveCount(2);
  await hide.click();
  await expect(page.getByText(/максимум по модулю/).first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("₽");
  await expect(page.locator("main [aria-label*='₽'], main [title*='₽']")).toHaveCount(0);
  await expect(page.locator(".balance-metric .money")).toHaveText(["+29%", "···", "···"]);
  await capture("year-hidden");
  await show.click();
  await expect(page.locator(".balance-panel")).toHaveText(totals, { useInnerText: true });
  await capture("year");
  if (process.env.E2E_SCREENSHOT_DIR) await page.locator(".report-breakdown").screenshot({path:process.env.E2E_SCREENSHOT_DIR+"/breakdown.png"});
  await page.locator(".series-switch").getByRole("button", {name:"Доходы"}).click();
  await expect(page.locator(".report-breakdown h2")).toHaveCount(1);
  await expect(page.locator(".report-breakdown")).toContainText("Зарплата");
  await expect(page.locator(".month-totals thead th")).toHaveCount(2);
  await expect(page.locator(".month-totals thead")).toContainText("Доходы");
  await expect(page.locator(".month-totals .panel-heading a")).toHaveAttribute("href", /type=income/);
  await page.getByRole("button", { name: "Расходы", exact: true }).click();
  await expect(page.locator(".report-breakdown h2")).toHaveCount(1);
  await expect(page.locator(".report-breakdown")).not.toContainText("Зарплата");
  await expect(page.locator(".month-totals thead")).toContainText("Расходы");
  await expect(page.locator(".month-totals .panel-heading a")).toHaveAttribute("href", /type=expense/);
  const rent = page.getByRole("button", { name: "Жильё", exact: true });
  await rent.click();
  await expect(rent).toHaveAttribute("aria-pressed", "false");
  await rent.click();
  await page.getByRole("button", { name: "Области", exact: true }).click();
  await page.getByRole("button", { name: "Среднее", exact: true }).click();
  await expect(page.getByRole("button", { name: "Среднее", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Общий", exact: true }).click();
  await expect(page.locator(".report-breakdown h2")).toHaveCount(2);
  await expect(page.locator(".month-totals thead th")).toHaveCount(5);
  await page.getByRole("button", { name: "Накопительная чистая прибыль" }).click();
  await expect(page.getByTestId("cumulative-net-line")).toBeVisible();
  await page.locator(".month-axis-link").nth(6).click();
  await expect(page.getByRole("combobox", { name: "Месяц" })).toHaveValue("7");
  await page.locator("summary").filter({ hasText: "Расходы по дням" }).click();
  await expect(page.locator(".daily-plot a")).toHaveCount(31);
  await page.goBack();
  await expect(page.getByRole("tab", { name: "Год", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /Сводный/ }).click();
  await page.getByRole("button", { name: "Прошлый год" }).click();
  await expect(page.locator(".balance-panel")).toHaveText(totals, { useInnerText: true });
  await page.getByRole("button", { name: "Все время" }).click();
  await expect
    .poll(() => last("GetSummaryReport"))
    .toMatchObject({ fromDate: "2024-02-01", toDate: "2026-12-31" });
  await page.getByRole("tab", { name: "Год", exact: true }).click();
  for (const code of ["USD", "EUR"]) {
    await page.getByLabel("Валюта отображения").selectOption(code);
    await expect.poll(() => last("GetSummaryReport")?.targetCurrencyCode).toBe(code);
  }
  await fit(390);
  await capture("year-mobile");
  await page.locator(".donut-label").filter({ hasText: "Зарплата" }).click();
  await expect(page).toHaveURL(/transactions\?.*type=income/);
  await expect(page.locator(".journal-table").getByRole("row").filter({ hasText: "Зарплата" })).toBeVisible();
  await expect(page.locator(".balance-panel")).toHaveCount(0);
  expect(last("GetTransactionsTotals")).toBeUndefined();
  const input = last("ListTransactions");
  expect(input).toMatchObject({
    type: 1,
    categoryIds: ["salary"],
    excludeExtraordinary: true,
    targetCurrencyCode: "EUR",
  });
  expect(Number(input.dateRange.from.seconds) * 1000).toBe(Date.parse("2025-01-01T00:00:00+01:00"));
  expect(Number(input.dateRange.to.seconds) * 1000).toBe(Date.parse("2026-01-01T00:00:00+01:00"));
  await page.setViewportSize({ width: 320, height: 970 });
  await capture("journal-mobile");
  await fit(320);
  await fit(1360);
  await page.getByRole("button", { name: "Очистить фильтры", exact: true }).first().click();
  await expect(page.getByLabel("Учитывать разовые операции")).toBeChecked();
  const columns = ["type", "occurred_at", "comment", "category_code", "amount_numeric", "is_extraordinary"];
  for (const [index, field] of columns.entries()) {
    const column = page.locator("th[aria-sort]").nth(index);
    await column.getByRole("button").press("Enter");
    const descending = field === "is_extraordinary" || field === "occurred_at";
    await expect(column).toHaveAttribute("aria-sort", descending ? "descending" : "ascending");
    // The initial descending date order can be served entirely from the query cache.
    if (field === "occurred_at") {
      await column.getByRole("button").press("Enter");
      await expect(column).toHaveAttribute("aria-sort", "ascending");
    }
    await expect
      .poll(() => last("ListTransactions")?.page.sort)
      .toBe(field + (field === "is_extraordinary" ? " desc" : " asc"));
  }
  await expect(page.locator("th[aria-sort=descending]")).toHaveCount(1);
  await capture("journal");
  const category = page.getByRole("textbox", { name: "Категория", exact: true });
  for (const name of ["Продукты", "Кафе"]) {
    await category.fill(name);
    await category.press("Enter");
  }
  await expect.poll(() => last("ListTransactions")?.categoryIds).toEqual(["food", "cafe"]);
  await page.getByRole("textbox", { name: "Поиск", exact: true }).fill("Тест");
  await expect.poll(() => last("ListTransactions")?.search).toBe("Тест");
  dense = true;
  await page.goto("/");
  await fit(1680);
  await page.getByLabel("Валюта отображения").selectOption("RUB");
  await expect(page.locator(".donut-label")).toHaveCount(13);
  await expect(page.locator(".donut-label .category-symbol")).toHaveCount(13);
  await expect(page.locator(".balance-ratio")).toContainText("489%");
  await expect(page.locator(".balance-key")).toContainText("Сверх дохода");
  await expect(page.locator(".balance-meter.over")).toHaveCSS("mask-image", /repeating-linear-gradient/);
  const covered = await page.locator(".balance-meter.over div").evaluate((el) => parseFloat(el.style.getPropertyValue("--fill")));
  expect(covered).toBeCloseTo((100 * 67200.75) / 328436.52);
  for (const width of [1680, 1024, 520, 390, 320]) {
    await fit(width);
    await expect.poll(() => page.locator(".left-label").count()).toBeGreaterThanOrEqual(6);
    expect(await page.locator(".left-label").count()).toBeLessThanOrEqual(7);
    await expect.poll(() => page.locator(".donut-label").evaluateAll(nodes => {
      const boxes = nodes.map(node => node.getBoundingClientRect());
      return boxes.every((a, i) => boxes.slice(i+1).every(b =>
        a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right
      ));
    })).toBe(true);
    await capture("dense-" + width);
  }
  await fit(1440);
  await page.goto("/transactions");
  const tabs = page.locator(".journal-query .segment button");
  for (const type of [1, 2]) {
    await tabs.nth(type).click();
    await expect(tabs.nth(type)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => last("ListTransactions")?.type).toBe(type);
  }
  await page.locator(".journal-more").first().click();
  await expect(page.locator(".entry-actions")).toContainText("Разделить чек");
  await capture("actions");
  await fit(390);
  await expect(page.locator(".journal-more").first()).toBeInViewport();
  await page.locator(".entry-actions").scrollIntoViewIfNeeded();
  await capture("actions-mobile");
  await tabs.first().click();
  await expect(tabs.first()).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});
