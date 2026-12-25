import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/telegram/link/route";

const key = "x".repeat(43);
const grant = { key, token: "a".repeat(64), code: "012345" };

function post(body: object, site = "same-origin") {
  return POST(new Request("https://budget.example.test/api/telegram/link", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Sec-Fetch-Site": site,
      "Authorization": "Bearer browser-access",
      "Cookie": "session=test",
    },
    body: JSON.stringify(body),
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Telegram connection", () => {
  it("only sends link fields to the configured bot, never browser credentials or a supplied destination", async () => {
    const recipient = { telegramId: "123", username: "test" };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...recipient, other: "ignored" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 410 }));
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("BUDGET_BOT_URL", "http://bot:8088");
    const preview = await post({ key, url: "https://other.invalid", telegramId: "999" });
    expect(preview.headers.get("cache-control")).toBe("no-store");
    expect(await preview.json()).toEqual(recipient);
    expect((await post({ ...grant, accessToken: "browser-access" })).status).toBe(204);
    expect((await post(grant)).status).toBe(410);
    for (const [url, options] of fetch.mock.calls) {
      expect(url.toString()).toBe("http://bot:8088/internal/telegram/link");
      expect(options.headers).toEqual({ "Content-Type": "application/json" });
      expect(options.redirect).toBe("error");
    }
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ key });
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(grant);
  });

  it("rejects cross-site and incomplete requests without contacting the bot", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await post(grant, "cross-site")).status).toBe(403);
    expect((await post({ key: "short" })).status).toBe(400);
    expect((await post({ key, code: grant.code })).status).toBe(400);
    expect((await post({ ...grant, code: 123456 })).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
});
