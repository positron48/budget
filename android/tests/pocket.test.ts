import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { ConnectError, Code } from "@connectrpc/connect";
import { LocalBudget, namespace, type Draft } from "../ui/offline";
import { Kind, choices, identifyTemplates, hash } from "../ui/model";
import type { Category } from "../../web/proto/budget/v1/category_pb";
import { CategoryKind } from "../../web/proto/budget/v1/common_pb";
import { confirmLink, previewLink, ticket } from "../ui/telegram";
import type { Api } from "../ui/api";

const row: Draft = {
  type: Kind.EXPENSE,
  choice: { name: "Дом", code: "home" },
  time: 123456,
  requestKey: "uuid",
  currency: "EUR",
  units: "123456789012345",
  account: "selected",
  comment: "",
};
function vault() {
  const records = new Map<string, string>();
  return {
    readData: (key: string) => records.get(key) || "",
    writeData: (key: string, value: string) => {
      records.set(key, value);
      return true;
    },
  };
}
const offline = new ConnectError("no response", Code.Unavailable);
const failure = async () => {
  throw offline;
};
beforeEach(() => vi.stubGlobal("navigator", { onLine: true }));
afterEach(() => vi.unstubAllGlobals());

describe("encrypted storage boundary and queue", () => {
  it("uses the same namespace after refresh, separates accounts and budgets", () => {
    const jwt = (sub: string) =>
      "header." + btoa(JSON.stringify({ sub })) + ".";
    expect(namespace(jwt("a") + "one", "t")).toEqual(
      namespace(jwt("a") + "two", "t"),
    );
    expect(namespace(jwt("b"), "t")).not.toEqual(namespace(jwt("a"), "t"));
    expect(namespace(jwt("a"), "v")).not.toEqual(namespace(jwt("a"), "t"));
    expect(() => namespace("bad", "t")).toThrow();
  });
  it("reopens encrypted snapshots without rounding and refuses permission fallback", async () => {
    const store = vault();
    const local = new LocalBudget("a", store);
    const payload = { n: 123456789012345678n, note: "$bigint" };
    await local.read("base", async () => payload);
    for (let i = 0; i < 30; i++) await local.read("page" + i, async () => i);
    const fresh = new LocalBudget("a", store);
    await expect(fresh.read("base", failure)).resolves.toEqual(payload);
    await expect(fresh.read("page0", failure)).rejects.toThrow();
    await expect(
      new LocalBudget("b", store).read("base", failure),
    ).rejects.toThrow();
    const denied = new ConnectError("denied", Code.PermissionDenied);
    await expect(
      fresh.read("base", async () => {
        throw denied;
      }),
    ).rejects.toBe(denied);
    await expect(fresh.read("base", failure)).rejects.toThrow();
  });
  it("persists the resolved category, amount, account, date and key across a lost response and restart", async () => {
    const store = vault(),
      local = new LocalBudget("a", store);
    local.add(row);
    local.add(row);
    const first = vi.fn(failure),
      resolve = vi.fn(async () => "real-id");
    await local.flush(resolve, first, String);
    const again = new LocalBudget("a", store),
      send = vi.fn(async () => {});
    expect(again.get().queue).toEqual([
      { ...row, choice: { ...row.choice, id: "real-id" } },
    ]);
    expect(new LocalBudget("b", store).get().queue).toEqual([]);
    await Promise.all([
      again.flush(resolve, send, String),
      again.flush(resolve, send, String),
    ]);
    expect(first.mock.calls).toEqual(send.mock.calls);
    expect(send).toHaveBeenCalledOnce();
    expect(resolve).toHaveBeenCalledOnce();
    expect(new LocalBudget("a", store).get().queue).toHaveLength(0);
  });
  it("keeps rejected entries for explicit retry, without blocking others", async () => {
    const local = new LocalBudget("a", vault());
    local.add(row);
    local.add({ ...row, requestKey: "next", account: "" });
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ConnectError("bad", Code.InvalidArgument))
      .mockResolvedValue({});
    expect(await local.flush(async () => "id", send, String)).toBe(1);
    expect(local.get().queue[0].error).toContain("bad");
    await local.flush(failure, send, String);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await local.flush(failure, send, String, true)).toBe(1);
  });
  it("does not claim a save when storage is unavailable", () => {
    const local = new LocalBudget("x", {
      readData: () => "",
      writeData: () => false,
    });
    expect(() => local.add(row)).toThrow();
    expect(local.get().queue).toHaveLength(0);
  });
});

describe("Telegram private chat handoff", () => {
  const key = "x".repeat(43),
    link = "https://budget.positroid.tech/oauth/auth?lang=ru#" + key;
  it("accepts only the Budget fragment, never a user id or a forwarded redirect URL", () => {
    expect(ticket(link)).toEqual(key);
    expect(ticket(link.replace("?lang=ru", "?lang=en"))).toEqual(key);
    for (const bad of [
      link + "0",
      link.slice(0, -1),
      link.replace("https:", "http:"),
      link.replace(".tech/", ".tech.evil/"),
      link.replace("lang=ru", "telegramId=1"),
      link.replace("#", "&key="),
    ])
      expect(() => ticket(bad)).toThrow();
  });
  it("previews first, uses authenticated user and chat only after approval", async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ telegramId: "123", username: "local" }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", post);
    const generateAuthLink = vi.fn(async () => ({ authToken: "token" }));
    const api = {
      user: { getMe: async () => ({ user: { email: "user@example.test" } }) },
      oauth: {
        generateAuthLink,
        getVerificationCode: async () => ({ verificationCode: "000001" }),
      },
    } as unknown as Api;
    const target = await previewLink(api, link);
    expect(generateAuthLink).not.toHaveBeenCalled();
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual({ key });
    await confirmLink(api, target);
    expect(generateAuthLink).toHaveBeenCalledWith({
      email: "user@example.test",
      telegramUserId: "123",
    });
    expect(post.mock.calls[1][0]).toBe("/api/telegram/link");
    expect(JSON.parse(post.mock.calls[1][1].body)).toEqual({
      key,
      token: "token",
      code: "000001",
    });
    post.mockResolvedValueOnce(new Response(null, { status: 410 }));
    await expect(previewLink(api, link)).rejects.toThrow(/истекла/);
    expect(generateAuthLink).toHaveBeenCalledOnce();
  });
});

it("does not resurrect renamed or inactive categories created by 1.0", async () => {
  const code =
    "pocket_" + (await hash(Kind.EXPENSE + "-доставка")).slice(0, 20);
  const categories = await identifyTemplates([
    {
      id: "one",
      isActive: false,
      code,
      kind: CategoryKind.EXPENSE,
      translations: [{ locale: "ru", name: "Заказы" }],
    } as Category,
  ]);
  expect(
    choices(Kind.EXPENSE, categories).some((c) => c.code === "delivery"),
  ).toBe(false);
  expect(
    choices(Kind.EXPENSE, categories, true)
      .filter((c) => c.code === "delivery")
      .map((c) => c.name),
  ).toEqual(["Заказы"]);
});
