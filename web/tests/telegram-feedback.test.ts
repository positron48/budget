import { afterEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/telegram/feedback/route";

const url = "https://budget.example.test/api/telegram/feedback";
const id = "A".repeat(26);
const form = { id, answer: "01234", message: "Текст\n🙂" };

function post(body: object, site = "same-origin", type = "application/json") {
  return POST(new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": type, "Sec-Fetch-Site": site,
      "Authorization": "Bearer browser-access", "Cookie": "session=test",
    },
    body: JSON.stringify(body),
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Telegram feedback", () => {
  it("only exposes the captcha and sends the selected fields to the configured bot", async () => {
    const challenge = { id, image: "png", audio: "wav" };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ ...challenge, answer: "01234" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    vi.stubEnv("BUDGET_BOT_URL", "http://bot:8088");
    const result = await GET(new Request(url + "?lang=ru&chat_id=999"));
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toEqual(challenge);
    expect((await post({ ...form, chat_id: 999, url: "https://other.invalid", email: "private" })).status).toBe(204);
    const [get, send] = fetch.mock.calls;
    expect(get[0].toString()).toBe("http://bot:8088/internal/telegram/feedback?lang=ru");
    expect(send[0].toString()).toBe("http://bot:8088/internal/telegram/feedback");
    expect(send[1].headers).toEqual({ "Content-Type": "application/json" });
    expect(send[1].redirect).toBe("error");
    expect(JSON.parse(send[1].body)).toEqual(form);
  });

  it("rejects cross-site, oversized and incomplete requests before calling the bot", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await GET(new Request(url, { headers: { "Sec-Fetch-Site": "cross-site" } }))).status).toBe(403);
    expect((await post(form, "cross-site")).status).toBe(403);
    expect((await post(form, "same-origin", "text/plain")).status).toBe(415);
    expect((await post({ ...form, extra: "x".repeat(16384) })).status).toBe(413);
    for (const bad of [{ id: "" }, { answer: 12345 }, { answer: "0123a" }, { message: "  " }, { message: "я".repeat(2001) }]) {
      expect((await post({ ...form, ...bad })).status).toBe(400);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("preserves challenge and throttling errors and requires a confirmed send", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 422 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response("unexpected"))
      .mockRejectedValueOnce(new Error("bot offline")));
    expect((await post(form)).status).toBe(422);
    expect((await post(form)).status).toBe(429);
    expect((await post(form)).status).toBe(503);
    expect((await GET(new Request(url))).status).toBe(503);
  });
});
