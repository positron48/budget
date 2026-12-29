import type { Category } from "../../web/proto/budget/v1/category_pb";
import { TransactionType as Kind } from "../../web/proto/budget/v1/common_pb";
export { Kind };
export type Currency = "RUB" | "EUR";
export const currencySymbol = (c: string) =>
  c === "RUB" ? "₽" : c === "EUR" ? "€" : c;
export function money(value: bigint, currency: string) {
  const num = value < 0n ? -value : value;
  const fraction = num % 100n;
  return (
    (value < 0n ? "−" : "") +
    (num / 100n).toLocaleString("ru-RU") +
    (fraction ? "," + String(fraction).padStart(2, "0") : "") +
    " " +
    currencySymbol(currency)
  );
}

export function minor(raw: string, balance = false) {
  const s = raw.trim();
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(s)) {
    throw Error("Укажите сумму, например 1 200,50");
  }
  const [whole, cents = ""] = s.replace(/[ \u00a0\u202f]/g, "").split(/[,.]/);
  const value = BigInt(whole + cents.padEnd(2, "0"));
  if ((!balance && !value) || value > 9999999999999999n)
    throw Error("Проверьте сумму");
  return value;
}

export function day(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function localDate(value: string) {
  const date = new Date(value + "T12:00:00");
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || day(date) !== value)
    throw Error("Проверьте дату");
  return date;
}
export function period(d: Date, delta = 0) {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1);
}
export const stamp = (d: Date) => ({
  seconds: BigInt(Math.floor(d.getTime() / 1000)),
  nanos: d.getMilliseconds() * 1000000,
});
export function categoryName(c: Category) {
  return (
    c.translations.find((t) => t.locale === "ru")?.name ||
    c.translations[0]?.name ||
    c.code
  );
}
export const keyName = (s: string) =>
  s.toLowerCase().trim().replace(/ё/g, "е").replace(/\s+/g, " ");
export type Choice = {
  name: string;
  code: string;
  id?: string;
  aliases?: string[];
};
export const usual: Record<number, Choice[]> = {
  [Kind.EXPENSE]: [
    { code: "groceries", name: "Продукты", aliases: ["Еда", "Супермаркет"] },
    { code: "cafes", name: "Кафе", aliases: ["Кафе и рестораны", "Рестораны"] },
    { code: "delivery", name: "Доставка", aliases: ["Доставка еды"] },
    { code: "gifts", name: "Подарки" },
    { code: "home", name: "Дом", aliases: ["Для дома"] },
    { code: "clothes", name: "Одежда" },
    { code: "transport", name: "Транспорт" },
    { code: "phone", name: "Телефон", aliases: ["Связь"] },
    { code: "beauty", name: "Красота", aliases: ["Косметика"] },
    { code: "education", name: "Образование", aliases: ["Учёба"] },
    { code: "health", name: "Здоровье" },
    { code: "leisure", name: "Досуг", aliases: ["Развлечения"] },
    { code: "other", name: "Другое", aliases: ["Прочие расходы"] },
  ],
  [Kind.INCOME]: [
    { code: "salary", name: "Зарплата", aliases: ["ЗП"] },
    {
      code: "interest",
      name: "Проценты по вкладам",
      aliases: ["Проценты", "Проценты со вкладов"],
    },
    { code: "other_income", name: "Другое", aliases: ["Прочие доходы"] },
  ],
};

function matches(c: Choice, name: string) {
  return [c.name, ...(c.aliases || [])].some(
    (n) => keyName(n) === keyName(name),
  );
}
// Remember 1.0 categories whose generated code survives a later rename.
export async function identifyTemplates(categories: Category[]) {
  const historical = new Map<string, string>();
  await Promise.all(
    Object.entries(usual).flatMap(([type, list]) =>
      list.flatMap((c) =>
        [c.name, ...(c.aliases || [])].map(async (name) => {
          historical.set(
            "pocket_" + (await hash(type + "-" + keyName(name))).slice(0, 20),
            c.code,
          );
        }),
      ),
    ),
  );
  return categories.map((c) => ({
    ...c,
    templateCode: historical.get(c.code) || c.code,
  }));
}
export function choices(
  type: Kind,
  categories: Category[],
  includeHidden = false,
): Choice[] {
  const all = categories.filter((c) => Number(c.kind) === type);
  const used = new Set<string>();
  const items: Choice[] = [];
  for (const template of usual[type]) {
    const found =
      all.find(
        (a: Category & { templateCode?: string }) =>
          (a.templateCode || a.code) === template.code,
      ) ||
      all.find((a) => !used.has(a.id) && matches(template, categoryName(a)));
    if (!found) {
      items.push(template);
      continue;
    }
    if (used.has(found.id)) continue;
    used.add(found.id);
    if (found.isActive || includeHidden)
      items.push({
        ...template,
        name: categoryName(found),
        id: found.id,
        aliases: [template.name, ...(template.aliases || [])],
      });
  }
  for (const c of all)
    if (!used.has(c.id) && (includeHidden || c.isActive))
      items.push({ name: categoryName(c), code: c.code, id: c.id });
  return items;
}
function resolveChoice(name: string, options: Choice[]): Choice {
  return (
    options.find((c) => keyName(c.name) === keyName(name)) ||
    options.find((c) => matches(c, name)) || { name, code: "custom" }
  );
}
export function matchChoice(
  type: Kind,
  name: string,
  categories: Category[],
): Choice {
  return resolveChoice(name, choices(type, categories));
}

// Use the same choices for the preview and the confirmed import. An inactive
// category must not be re-created under an alias or silently unhidden.
export function planImport(rows: Imported[], categories: Category[]) {
  const hidden = new Set(
    categories.filter((c) => !c.isActive).map((c) => c.id),
  );
  const options = new Map<Kind, Choice[]>();
  const entries = new Map<
    string,
    {
      source: string;
      type: Kind;
      choice: Choice;
      hidden: boolean;
      count: number;
    }
  >();
  const targets = rows.map((row) => {
    const key = row.type + "-" + keyName(row.category);
    let entry = entries.get(key);
    if (!entry) {
      if (!options.has(row.type))
        options.set(row.type, choices(row.type, categories, true));
      const choice = resolveChoice(row.category, options.get(row.type)!);
      entry = {
        source: row.category,
        type: row.type,
        choice,
        hidden: !!choice.id && hidden.has(choice.id),
        count: 0,
      };
      entries.set(key, entry);
    }
    entry.count++;
    return entry.choice;
  });
  const mappings = Array.from(entries.values());
  return { targets, mappings, blocked: mappings.some((m) => m.hidden) };
}

export type Imported = {
  date: string;
  type: Kind;
  category: string;
  amount: bigint;
  currency: Currency;
  comment: string;
  account: string;
  key: string;
};
export async function hash(text: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function parseExport(text: string) {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw Error("Не удалось прочитать JSON. Выберите экспорт Money Manager.");
  }
  if (!Array.isArray(data) || !data.length || data.length > 10000)
    throw Error("Ожидается от 1 до 10 000 операций Money Manager");
  const counts = new Map<string, number>();
  const rows: Imported[] = [];
  for (const [i, row] of data.entries()) {
    try {
      if (
        !row ||
        typeof row.category !== "string" ||
        !row.category.trim() ||
        row.category.length > 100
      )
        throw Error("проверьте категорию");
      if (
        typeof (row.remark ?? "") !== "string" ||
        typeof (row.account ?? "") !== "string"
      )
        throw Error("проверьте комментарий и счёт");
      if (row.currency !== "RUB" && row.currency !== "EUR")
        throw Error("поддерживаются только RUB и EUR");
      const type =
        row.type === "Расходы"
          ? Kind.EXPENSE
          : row.type === "Доходы"
            ? Kind.INCOME
            : null;
      if (!type) throw Error("поддерживаются только доходы и расходы");
      if (typeof row.amount !== "string" && typeof row.amount !== "number")
        throw Error("проверьте сумму");
      localDate(row.date);
      const amount = minor(String(row.amount));
      const category = row.category.trim(),
        account = (row.account ?? "").trim(),
        comment = (row.remark ?? "").trim();
      const canonical = JSON.stringify([
        row.date,
        type,
        keyName(category),
        String(amount),
        row.currency,
        comment,
        account,
      ]);
      // No source IDs in Money Manager. Count only identical rows, independent of file order/range.
      const copy = (counts.get(canonical) ?? 0) + 1;
      counts.set(canonical, copy);
      const key = "mm1-" + (await hash(canonical)) + "-" + copy;
      rows.push({
        date: row.date,
        type,
        category,
        amount,
        currency: row.currency,
        account,
        comment,
        key,
      });
    } catch (e) {
      throw Error("Строка " + (i + 1) + " · " + (e as Error).message);
    }
  }
  return rows;
}

export function totals(rows: Imported[]) {
  return (["RUB", "EUR"] as const)
    .map((currency) => {
      let income = 0n,
        expense = 0n;
      for (const r of rows)
        if (r.currency === currency) {
          if (r.type === Kind.INCOME) income += r.amount;
          else expense += r.amount;
        }
      return { currency, income, expense };
    })
    .filter((t) => t.income || t.expense);
}
