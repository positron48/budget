import { test, expect, type Page } from "@playwright/test";
import { UserService } from "../proto/budget/v1/user_pb";
import { OAuthService } from "../proto/budget/v1/oauth_pb";
import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import { TenantService } from "../proto/budget/v1/tenant_pb";
import { AssetService } from "../proto/budget/v1/asset_pb";

async function budget(page: Page, existing = false) {
  await page.addInitScript(() => {
    localStorage.setItem("budget/access", "test." + btoa(JSON.stringify({ sub: "member" })) + ".test");
    localStorage.setItem("budget/tenant", "family");
  });
  await page.route("**/budget.v1.*/*", async route => {
    const name = new URL(route.request().url()).pathname.split("/").pop();
    let data: Uint8Array = new Uint8Array();
    if (name === "GetMe") {
      const schema = UserService.method.getMe.output;
      data = toBinary(schema, create(schema, { user: { id: "member", email: "owner@example.test" } }));
    }
    if (name === "GenerateAuthLink") {
      const { input, output } = OAuthService.method.generateAuthLink;
      const request = fromBinary(input, route.request().postDataBuffer()!.subarray(5));
      expect(request).toMatchObject({ telegramUserId: "123", email: "owner@example.test" });
      data = toBinary(output, create(output, { authToken: "a".repeat(64) }));
    }
    if (name === "GetVerificationCode") {
      const schema = OAuthService.method.getVerificationCode.output;
      data = toBinary(schema, create(schema, { verificationCode: "012345" }));
    }
    if (name === "ListMyTenants") {
      const schema = TenantService.method.listMyTenants.output;
      data = toBinary(schema, create(schema, { memberships: [{
        tenant: { id: "family", name: "Family" }, role: 1,
        hasTransactions: existing, hasPayments: false, usesForeignCurrency: existing,
      }] }));
    }
    if (name === "ListTransactionAccounts" && existing) {
      const schema = AssetService.method.listTransactionAccounts.output;
      data = toBinary(schema, create(schema, { accounts: [{ accountId: "bank", name: "Card", currencyCode: "RUB" }] }));
    }
    const header = Buffer.alloc(5);
    header.writeUInt32BE(data.length, 1);
    const trailer = Buffer.from("grpc-status: 0\r\n");
    const end = Buffer.alloc(5);
    end[0] = 128;
    end.writeUInt32BE(trailer.length, 1);
    await route.fulfill({ contentType: "application/grpc-web+proto", body: Buffer.concat([header, data, end, trailer]) });
  });
}

for (const locale of ["en", "ru"]) {
  test.describe(locale, () => {
    test.beforeEach(async ({ context, baseURL }) => {
      await context.addCookies([{ name: "NEXT_LOCALE", value: locale, url: baseURL! }]);
    });

    test("guest sees a localised tour without private API calls", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const calls: string[] = [];
      page.on("request", r => { if (r.url().includes("budget.v1.")) calls.push(r.url()); });
      await page.route("https://accounts.google.com/gsi/client", r => r.fulfill({ body: "" }));
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator(".tour-tabs button")).toHaveCount(4);
      await page.locator(".tour-tabs button").nth(2).click();
      await page.locator(".tour-screen").click();
      await expect(page.locator("dialog img")).toHaveAttribute("src", "/tour/" + locale + "-report.webp");
      await expect.poll(() => page.locator("dialog img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(1000);
      await page.keyboard.press("Escape");
      await page.locator(".tour-actions button").click();
      await expect(page.locator("dialog video")).toHaveAttribute("src", "/tour/budget-" + locale + ".mp4");
      await expect.poll(() => page.locator("video").evaluate(v => (v as HTMLVideoElement).duration)).toBeCloseTo(30, 0);
      await page.locator("dialog button").click();
      await expect(page.locator("video")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await page.locator(".tour-actions a").click();
      await expect(page).toHaveURL(/\/register$/);
      await expect(page.locator("details input")).toBeHidden();
      expect(calls).toEqual([]);
    });

    test("feedback keeps the draft after an invalid code and a delivery failure", async ({ page }) => {
      const guest = locale === "ru";
      if (!guest) await budget(page);
      await page.setViewportSize({ width: 390, height: 844 });
      let issued = 0;
      const sent: object[] = [];
      await page.route("**/api/telegram/feedback*", async route => {
        const req = route.request();
        if (req.method() === "GET") {
          expect(new URL(req.url()).searchParams.get("lang")).toBe(locale);
          const image = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
          return route.fulfill({ json: { id: String(++issued), image, audio: "" } });
        }
        sent.push(req.postDataJSON());
        return route.fulfill({ status: [422, 503, 204][sent.length - 1] });
      });
      await page.goto("/");
      if (!guest) await page.locator(".app-bar .menu-toggle").click();
      const name = guest ? "Обратная связь" : "Feedback";
      await page.locator(guest ? "footer" : "aside").getByRole("button", { name }).click();
      const dialog = page.getByRole("dialog", { name });
      const send = dialog.locator("button[type=submit]");
      const code = dialog.locator("input");
      const message = "Вопрос о Budget\nMy idea 💬";
      await expect(code).toBeEnabled();
      await code.fill("12345");
      await expect(send).toBeDisabled();
      await dialog.locator("textarea").fill(message);
      await dialog.getByRole("button", { name: guest ? "Обновить код" : "Get a new code" }).click();
      for (const error of [/Код неверный|incorrect/, /подтвердить отправку|confirm delivery/, null]) {
        await expect(code).toBeEnabled();
        await expect(code).toHaveValue("");
        await expect(dialog.locator("textarea")).toHaveValue(message);
        await expect(send).toBeDisabled();
        await code.fill("01234");
        await send.click();
        if (error) await expect(dialog.getByRole("alert")).toHaveText(error);
      }
      await expect(dialog).toBeHidden();
      await expect(page.getByRole("status")).toContainText(/отправлено|sent/);
      expect(sent).toEqual(["2", "3", "4"].map(id => ({ id, message, answer: "01234" })));
      await expect(page.locator("body")).toHaveCSS("overflow", "visible");
    });

    test("bot registration and login links override an earlier browser locale", async ({ page }) => {
      const language = locale === "ru" ? "en" : "ru";
      await page.route("https://accounts.google.com/gsi/client", r => r.fulfill({ body: "" }));
      await page.goto("/register?lang=" + language);
      await expect(page.locator("html")).toHaveAttribute("lang", language);
      await page.goto("/oauth/auth?token=sample&lang=" + locale);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.locator("main h1")).toHaveText(locale === "ru" ? "Подключите Telegram" : "Connect Telegram");
      await expect(page.locator("main strong")).toHaveCount(0);
    });

    test("opening a Telegram link only previews the recipient until the owner confirms", async ({ page }) => {
      await budget(page);
      const key = "x".repeat(43);
      let connected = false;
      const grants: string[] = [];
      page.on("request", r => { if (r.url().includes("OAuthService/")) grants.push(r.url()); });
      await page.route("**/api/telegram/link", async route => {
        if (connected) return route.fulfill({ status: 410 });
        const body = route.request().postDataJSON();
        if (body.token) {
          expect(body).toEqual({ key, token: "a".repeat(64), code: "012345" });
          connected = true;
          return route.fulfill({ status: 204 });
        }
        expect(body).toEqual({ key });
        return route.fulfill({ json: { telegramId: "123", username: "my_telegram" } });
      });
      const response = await page.goto("/oauth/auth?lang=" + locale + "#" + key);
      expect(response!.headers()["x-frame-options"]).toEqual("DENY");
      const card = page.locator("main");
      await expect(card).toContainText("@my_telegram");
      await expect(card).toContainText("owner@example.test");
      for (const language of [locale === "ru" ? "en" : "ru", locale]) {
        await page.locator("header").getByRole("button", { name: language.toUpperCase(), exact: true }).click();
        await expect(card.locator("h1")).toHaveText(language === "ru" ? "Подключите Telegram" : "Connect Telegram");
        await expect(card).toContainText("@my_telegram");
        expect(new URL(page.url()).hash).toBe("#" + key);
      }
      expect(grants).toEqual([]);
      await card.getByRole("button", { name: locale === "ru" ? "Подключить" : "Connect", exact: true }).click();
      await expect(card.locator("h1")).toHaveText(locale === "ru" ? "Telegram подключён" : "Telegram connected");
      await expect(card).not.toContainText("012345");
      await page.reload();
      await expect(card.getByRole("alert")).toContainText("/login");
      expect(grants).toHaveLength(2);
    });

    test("first transaction needs no account or currency setup", async ({ page }) => {
      await budget(page);
      await page.goto("/");
      const guide = page.locator(".start-guide");
      await expect(guide.locator("li")).toHaveCount(3);
      await expect(guide.locator('a[target="_blank"]')).toHaveAttribute("href", "https://t.me/PositroidBudgetBot");
      await expect(page.locator("header select")).toHaveCount(0);
      await guide.locator("li button").click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.locator('input[inputmode="decimal"]')).toBeVisible();
      await expect(dialog.locator("select")).toHaveCount(0);
      await dialog.getByRole("button", { name: locale === "ru" ? "Другая валюта" : "Other currency" }).click();
      await dialog.locator("select").selectOption("EUR");
      await expect(dialog.locator("select")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await guide.locator("button").first().click();
      await page.reload();
      await expect(page.locator(".bar-create")).toBeVisible();
      await expect(guide).toHaveCount(0);
      await page.locator('aside a[href="/?guide=1"]').click();
      await expect(guide).toBeVisible();
      for (const path of ["/reports", "/transactions", "/payments", "/fx", "/investments"]) {
        await page.goto(path);
        await expect(page.locator(".first-step")).toBeVisible();
      }
      await expect(page.locator(".portfolio-scope")).toHaveCount(0);
      await page.goto("/assets");
      await expect(page.locator(".asset-empty")).toBeVisible();
      await expect(page.locator(".asset-summary")).toHaveCount(0);
    });
  });
}

test("existing budget keeps currencies and only offers compatible accounts", async ({ page }) => {
  await budget(page, true);
  await page.goto("/");
  await expect(page.locator("header select")).toBeVisible();
  await expect(page.locator(".start-guide")).toHaveCount(0);
  await page.locator(".bar-create").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("select")).toHaveCount(2);
  await expect(dialog.locator('option[value="bank"]')).toHaveText("Card");
  await dialog.locator("select").first().selectOption("EUR");
  await expect(dialog.locator("select")).toHaveCount(1);
});
