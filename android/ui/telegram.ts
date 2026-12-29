import type { Api } from "./api";

export function ticket(link: string) {
  const match =
    /^https:\/\/budget\.positroid\.tech\/oauth\/auth(?:\?lang=(?:ru|en))?#([\w-]{43})$/.exec(
      link.trim(),
    );
  if (!match)
    throw Error(
      "Скопируйте ссылку с кнопки «Подключить Budget» в личном чате с @PositroidBudgetBot.",
    );
  return match[1];
}
async function post(key: string, grant?: { token: string; code: string }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch("/api/telegram/link", {
      method: "POST",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, ...grant }),
      signal: controller.signal,
    });
    if (response.status === 410 || response.status === 403)
      throw Error(
        "Ссылка истекла или уже использована. Запросите новую через /login в личном чате с ботом.",
      );
    if (response.status !== (grant ? 204 : 200))
      throw Error("Бот сейчас недоступен. Повторите попытку позже.");
    return response;
  } catch (e) {
    if (e instanceof TypeError || controller.signal.aborted)
      throw Error(
        "Нет ответа от бота. Проверьте подключение и статус в Telegram командой /profile.",
      );
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
export async function previewLink(api: Pick<Api, "user">, link: string) {
  const key = ticket(link);
  const [{ user }, response] = await Promise.all([
    api.user.getMe({}),
    post(key),
  ]);
  const { telegramId, username } = await response.json();
  if (
    !user?.email ||
    typeof telegramId !== "string" ||
    !/^[1-9]\d{0,18}$/.test(telegramId) ||
    typeof username !== "string"
  )
    throw Error("Не удалось проверить аккаунты");
  return { email: user.email, key, telegramId, username };
}
export type Target = Awaited<ReturnType<typeof previewLink>>;
export async function confirmLink(api: Pick<Api, "oauth">, target: Target) {
  const { authToken } = await api.oauth.generateAuthLink({
    email: target.email,
    telegramUserId: target.telegramId,
  });
  const { verificationCode } = await api.oauth.getVerificationCode({
    authToken,
  });
  await post(target.key, { token: authToken, code: verificationCode });
}
