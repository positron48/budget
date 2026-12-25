// Only send the fields selected by each route, never browser headers or cookies.
export function callBot(path: "link" | "feedback" | "feedback?lang=ru" | "feedback?lang=en", data?: object) {
  const bot = process.env.BUDGET_BOT_URL || (process.env.KUBERNETES_SERVICE_HOST
    ? "http://budget-bot.budget-bot.svc.cluster.local:8088" : "http://127.0.0.1:8088");
  return fetch(new URL(`/internal/telegram/${path}`, bot), {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
    ...(data && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  });
}
