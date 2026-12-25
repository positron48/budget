// Only proxy the two link operations. Never forward cookies or browser credentials.
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const empty = (status: number) => new Response(null, { status, headers });
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return empty(403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return empty(415);
  if (Number(request.headers.get("content-length")) > 1024) return empty(413);
  const input = await request.json().catch(() => null);
  if (!input || typeof input.key !== "string" || !/^[\w-]{43}$/.test(input.key)) return empty(400);
  const { key, token, code } = input;
  const complete = token !== undefined || code !== undefined;
  if (complete && (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
      typeof code !== "string" || !/^\d{6}$/.test(code))) return empty(400);

  const bot = process.env.BUDGET_BOT_URL || (process.env.KUBERNETES_SERVICE_HOST
    ? "http://budget-bot.budget-bot.svc.cluster.local:8088" : "http://127.0.0.1:8088");
  try {
    const response = await fetch(new URL("/internal/telegram/link", bot), {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, token, code }),
    });
    if (response.status === 410 || response.status === 403) return empty(response.status);
    if (complete) return empty(response.status === 204 ? 204 : 503);
    if (!response.ok) return empty(503);
    const { telegramId, username } = await response.json();
    if (typeof telegramId !== "string" || !/^[1-9]\d{0,18}$/.test(telegramId) || typeof username !== "string") {
      return empty(503);
    }
    return Response.json({ telegramId, username }, { headers });
  } catch {
    return empty(503);
  }
}
