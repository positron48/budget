export const goal = 100;
export const gifts = [
  {
    scene: "hug",
    title: "Сто обнимашек тебе!",
    hint: "Всё моё сердечко теперь твоё",
  },
  {
    scene: "flowers",
    title: "Букет для тебя!",
    hint: "Каждый цветочек вырос из твоих поглаживаний",
  },
  {
    scene: "party",
    title: "Праздник в твою честь!",
    hint: "Загадывай желание, пока летят звёзды",
  },
] as const;
export type Progress = { hearts: number; version: string; gift: number };
export function isProgress(v: unknown): v is Progress {
  if (!v || typeof v !== "object") return false;
  const { hearts, version, gift } = v as Progress;
  return (
    Number.isInteger(hearts) &&
    hearts >= 0 &&
    hearts <= goal &&
    typeof version === "string" &&
    Number.isSafeInteger(gift) &&
    gift >= 0
  );
}
export function enterVersion(saved: Progress, version: string): Progress {
  if (saved.version === version) return saved;
  // A new build changes the unlocked scene without resetting saved hearts.
  return {
    ...saved,
    version,
    gift: saved.hearts === goal ? (saved.gift + 1) % gifts.length : saved.gift,
  };
}
export function pat(progress: Progress): Progress {
  return progress.hearts < goal
    ? { ...progress, hearts: progress.hearts + 1 }
    : progress;
}

export function encouragement(hearts: number) {
  if (hearts >= 95) return "Чуть-чуть осталось!";
  if (hearts >= 90) return "Как же хорошо…";
  if (hearts >= 80) return "Мурчу на весь дом!";
  if (hearts >= 75) return "Не останавливайся!";
  if (hearts >= 60) return "Как же ты мне нравишься!";
  if (hearts >= 50) return "Я уже таю…";
  if (hearts >= 40) return "Можно я на ручки?";
  if (hearts >= 30) return "Какие тёплые ладошки";
  if (hearts >= 20) return "Моторчик завёлся!";
  if (hearts >= 10) return "У тебя талант!";
  if (hearts > 0) return "Мур-р-р… Ещё!";
  return "Мур! Ты меня нашла";
}
