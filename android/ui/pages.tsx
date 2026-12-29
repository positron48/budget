import { useState } from "react";
import {
  ArrowRightLeft,
  Star,
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  Landmark,
  Wallet,
  Plus,
  PawPrint,
  RefreshCw,
  ReceiptText,
  ChartPie,
} from "lucide-react";
import type { AssetAccount } from "../../web/proto/budget/v1/asset_pb";
import type { Category } from "../../web/proto/budget/v1/category_pb";
import type { Transaction } from "../../web/proto/budget/v1/transaction_pb";
import {
  CategoryBadge,
  DateNav,
  KindSwitch,
  months,
  Note,
  Pending,
  useLoad,
} from "./common";
import { problem, type Api } from "./api";
import { day, Kind, money, categoryName, type Currency } from "./model";

export type PageProps = {
  api: Api;
  currency: Currency;
  date: Date;
  change: (date: Date) => void;
  reload: () => void;
  revision: number;
  pet: () => void;
};
export const occurred = (t: Transaction) =>
  new Date(Number(t.occurredAt?.seconds) * 1000);
function Empty({ chart = false }: { chart?: boolean }) {
  return (
    <div className="empty">
      {chart ? <ChartPie /> : <ReceiptText />}
      <h3>{chart ? "Нет данных за период" : "Пока нет записей"}</h3>
      <p>
        {chart
          ? "Выберите другой период или тип операций."
          : "Нажмите «+», чтобы добавить первую операцию."}
      </p>
    </div>
  );
}

export function Journal({
  api,
  currency,
  date,
  change,
  reload,
  revision,
  pet,
  add,
  edit,
  categories,
  showQueue,
}: PageProps & {
  showQueue: () => void;
  add: (kind: Kind) => void;
  edit: (t: Transaction) => void;
  categories: Category[];
}) {
  const summary = useLoad(
    () => api.summary(date, currency),
    [api, date, currency, revision],
  );
  const list = useLoad(() => api.history(date, 1), [api, date, revision]);
  const [extra, append] = useState<Transaction[]>([]);
  const [page, next] = useState(2);
  const [busy, lock] = useState(false);
  const [error, setError] = useState("");
  const names = new Map(categories.map((c) => [c.id, categoryName(c)]));
  const waiting = api.local
    .get()
    .queue.filter((r) => {
      const d = new Date(r.time);
      return (
        d.getFullYear() === date.getFullYear() &&
        d.getMonth() === date.getMonth()
      );
    })
    .reverse();
  const rows = list.data ? [...list.data.transactions, ...extra] : [];
  const income = summary.data?.totalIncome?.minorUnits ?? 0n,
    expense = summary.data?.totalExpense?.minorUnits ?? 0n;
  const display = (v: bigint) => (summary.data ? money(v, currency) : "—");
  async function more() {
    setError("");
    lock(true);
    try {
      const data = await api.history(date, page);
      append((old) => [...old, ...data.transactions]);
      next(page + 1);
    } catch (e) {
      setError(problem(e));
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <DateNav date={date} change={change} />
      <div className="hero">
        <span>Баланс за месяц</span>
        <strong className={display(income - expense).length > 12 ? "long" : ""}>
          {display(income - expense)}
        </strong>
        <button aria-label="Лапка" className="paw" onClick={pet}>
          <PawPrint size={53} fill="currentColor" />
        </button>
        <div className="heroActions">
          <button onClick={() => add(Kind.EXPENSE)}>
            <span>
              <ArrowUpRight size={17} /> Расходы <Plus size={15} />
            </span>
            <b>{display(expense)}</b>
          </button>
          <button onClick={() => add(Kind.INCOME)}>
            <span>
              <ArrowDownLeft size={17} /> Доходы <Plus size={15} />
            </span>
            <b>{display(income)}</b>
          </button>
        </div>
      </div>
      <Note>{summary.error}</Note>
      <div className="row section">
        <h2>Операции</h2>
        <button className="round" aria-label="Обновить" onClick={reload}>
          <RefreshCw size={17} />
        </button>
      </div>
      {waiting.map((row) => (
        <button
          key={row.requestKey}
          className="transaction"
          disabled={api.local.get().syncing}
          onClick={showQueue}
        >
          <CategoryBadge
            name={row.choice.name}
            type={row.type}
            override={row.choice.id && api.local.icons[row.choice.id]}
          />
          <span className="desc">
            {row.choice.name}
            <small>
              {row.error ? "Проверьте очередь" : "На телефоне"} ·{" "}
              {new Date(row.time).toLocaleDateString("ru-RU")}
              {row.comment && " · " + row.comment}
            </small>
          </span>
          <strong>
            {row.type === Kind.INCOME ? "+" : "−"}
            {money(BigInt(row.units), row.currency)}
          </strong>
        </button>
      ))}
      {!list.data ? (
        <Pending error={list.error} retry={reload} />
      ) : !rows.length && !waiting.length ? (
        <Empty />
      ) : (
        rows.map((t, i) => {
          const date = occurred(t);
          const name = names.get(t.categoryId) || "Другое";
          const minor = t.amount?.minorUnits || 0n;
          const positive = t.type === Kind.INCOME ? minor >= 0n : minor < 0n;
          const detail = [
            t.refundOf ? "Возврат" : null,
            t.comment,
            t.categoryParts.length ? "Несколько категорий" : "",
            t.assetAccountName,
          ]
            .filter(Boolean)
            .join(" · ");
          const editable =
            !t.refundOf &&
            !t.refundedMinorUnits &&
            !t.categoryParts.length &&
            minor > 0n &&
            ["RUB", "EUR"].includes(t.amount?.currencyCode || "");
          return (
            <div key={t.id}>
              {(!i || day(occurred(rows[i - 1])) !== day(date)) && (
                <h4>
                  {date.toLocaleDateString("ru-RU", {
                    day: "numeric",
                    month: "long",
                    weekday: "short",
                  })}
                </h4>
              )}
              <button
                className="transaction"
                disabled={!editable}
                onClick={() => edit(t)}
              >
                <CategoryBadge
                  name={name}
                  type={t.type}
                  override={api.local.icons[t.categoryId]}
                />
                <span className="desc">
                  {name}
                  {detail && <small>{detail}</small>}
                </span>
                <strong className={positive ? "green" : ""}>
                  {positive ? "+" : "−"}
                  {money(
                    minor < 0n ? -minor : minor,
                    t.amount?.currencyCode || "",
                  )}
                </strong>
              </button>
            </div>
          );
        })
      )}
      {page <= (list.data?.page?.totalPages || 0) && (
        <button disabled={busy} className="soft" onClick={more}>
          Показать ещё
        </button>
      )}
      <Note>{error}</Note>
    </>
  );
}

const colors = [
  "#25856e",
  "#f39a65",
  "#8f83d3",
  "#e47791",
  "#5c9dcc",
  "#e7bd51",
  "#70b6a2",
  "#a7694a",
  "#ac729f",
  "#616a99",
  "#b3be70",
  "#71c9d6",
];
export function Charts({
  api,
  currency,
  date,
  change,
  reload,
  revision,
}: PageProps) {
  const [annual, toggle] = useState(false);
  const [type, select] = useState(Kind.EXPENSE);
  const { data, error } = useLoad(async () => {
    if (annual) return (await api.year(date, currency)).categories;
    return (await api.summary(date, currency)).items.map((item) => ({
      ...item,
      monthlyTotals: [],
    }));
  }, [api, annual, currency, date, revision]);
  const parts = (data || [])
    .filter((i) => i.type === type && i.total?.minorUnits)
    .map((i) => ({ ...i, amount: i.total!.minorUnits }))
    .sort((a, b) => (a.amount > b.amount ? -1 : 1));
  const total = parts.reduce((sum, c) => sum + c.amount, 0n);
  const donut = parts.every((c) => c.amount > 0n);
  const bars = months.map((_, i) =>
    parts.reduce((v, c) => v + (c.monthlyTotals[i]?.minorUnits ?? 0n), 0n),
  );
  const max = Math.max(1, ...bars.map((v) => Math.abs(Number(v))));
  let offset = 0;
  return (
    <>
      <div className="row chartHeader">
        <h2>Графики</h2>
        <div className="seg">
          <button aria-pressed={!annual} onClick={() => toggle(false)}>
            Месяц
          </button>
          <button aria-pressed={annual} onClick={() => toggle(true)}>
            Год
          </button>
        </div>
      </div>
      <DateNav annual={annual} date={date} change={change} />
      <KindSwitch type={type} change={select} />
      {!data ? (
        <Pending error={error} retry={reload} />
      ) : !parts.length ? (
        <Empty chart />
      ) : (
        <>
          <div className="donut">
            {donut && (
              <svg viewBox="0 0 120 120" aria-hidden>
                {parts.map((p, i) => {
                  const length = (Number(p.amount) * 100) / Number(total);
                  const start = offset;
                  offset += length;
                  return (
                    <circle
                      key={p.categoryId}
                      cx="60"
                      cy="60"
                      r="52"
                      pathLength="100"
                      fill="none"
                      stroke={colors[i % colors.length]}
                      strokeWidth="13"
                      strokeDasharray={
                        Math.max(
                          0,
                          length -
                            (parts.length === 1
                              ? 0
                              : Math.min(length * 0.08, 0.55)),
                        ) + " 100"
                      }
                      strokeDashoffset={-start}
                    />
                  );
                })}
              </svg>
            )}
            <div>
              <small>{type === Kind.EXPENSE ? "Потрачено" : "Получено"}</small>
              <strong>{money(total, currency)}</strong>
            </div>
          </div>
          {!donut && (
            <small>
              Суммы с учётом возвратов. Для отрицательных сумм диаграмма скрыта.
            </small>
          )}
          {annual && (
            <div className="bars">
              {bars.map((v, i) => (
                <button
                  aria-label={months[i] + " · " + money(v, currency)}
                  key={i}
                  onClick={() => {
                    toggle(false);
                    change(new Date(date.getFullYear(), i, 1));
                  }}
                >
                  <i
                    className={v < 0n ? "negative" : ""}
                    style={{
                      height: Math.max(2, (Math.abs(Number(v)) / max) * 72),
                    }}
                  />
                  {months[i].slice(0, 1)}
                </button>
              ))}
            </div>
          )}
          <h2 className="section">По категориям</h2>
          {parts.map((c, i) => {
            const percent =
              total > 0n ? (Number(c.amount) * 100) / Number(total) : 0;
            return (
              <div className="transaction chartRow" key={c.categoryId}>
                <CategoryBadge
                  name={c.categoryName}
                  type={type}
                  override={api.local.icons[c.categoryId]}
                />
                <div className="desc">
                  <div className="row">
                    {c.categoryName}
                    <strong>{money(c.amount, currency)}</strong>
                  </div>
                  {total > 0n && (
                    <div className="row">
                      <div className="track">
                        <div
                          style={{
                            width: Math.min(100, Math.max(0, percent)) + "%",
                            background: colors[i % colors.length],
                          }}
                        />
                      </div>
                      <small>
                        {percent.toLocaleString("ru-RU", {
                          maximumFractionDigits: 2,
                        })}
                        %
                      </small>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </>
      )}
    </>
  );
}

export function Accounts({
  api,
  currency,
  revision,
  reload,
  pet,
  open,
  defaults,
  transfer,
}: PageProps & {
  defaults: () => void;
  transfer: (accounts: AssetAccount[]) => void;
  open: (account?: AssetAccount, c?: Currency) => void;
}) {
  const { data, error } = useLoad(
    () => api.overview(currency),
    [api, currency, revision],
  );
  const kindNames: Record<string, string> = {
    bank: "Банк",
    cash: "Наличные",
    investment: "Инвестиции",
    deposit: "Вклад",
    property: "Имущество",
  };
  return (
    <>
      <h2 className="section">Мои счета</h2>
      {!data ? (
        <Pending error={error} retry={reload} />
      ) : (
        <>
          <div className="hero savings">
            <span>
              {data.incomplete ? "Частичная оценка" : "Всего на счетах"}
            </span>
            <strong>{money(data.total?.minorUnits ?? 0n, currency)}</strong>
            <button className="paw" aria-label="Лапка" onClick={pet}>
              <PawPrint size={51} fill="currentColor" />
            </button>
          </div>
          <div className="accountActions">
            <button className="soft" onClick={() => transfer(data.accounts)}>
              <ArrowRightLeft size={18} />
              Перевести
            </button>
            <button className="soft" onClick={defaults}>
              <Star size={18} />
              По умолчанию
            </button>
          </div>
          {data.incomplete && (
            <Note>
              Часть данных недоступна. Проверьте оценки и курсы{" "}
              {data.missingCurrencies.join(", ")}.
            </Note>
          )}
          <div className="row section">
            <h3>Остатки</h3>
            <button className="round" aria-label="Обновить" onClick={reload}>
              <RefreshCw size={17} />
            </button>
          </div>
          {data.accounts.flatMap((a) =>
            a.balances.map((b) => {
              const c = b.amount?.currencyCode || "";
              const editable =
                ["cash", "bank", "deposit"].includes(a.kind) &&
                ["RUB", "EUR"].includes(c);
              return (
                <button
                  key={a.id + c}
                  disabled={!editable}
                  className="transaction"
                  onClick={() => open(a, c as Currency)}
                >
                  <span className="badge bank">
                    {a.kind === "cash" ? <Wallet /> : <Landmark />}
                  </span>
                  <span className="desc">
                    {a.name}
                    <small>
                      {kindNames[a.kind] || a.kind} · {c}
                    </small>
                  </span>
                  <strong>{money(b.amount?.minorUnits ?? 0n, c)}</strong>
                  {editable && <ChevronRight size={16} />}
                </button>
              );
            }),
          )}
          <button className="primary section" onClick={() => open()}>
            <Plus size={20} /> Добавить счёт
          </button>
          <p>
            {data.accounts.length
              ? "Нажмите на счёт, чтобы указать фактический остаток."
              : "Добавьте наличные или деньги в банке. Можно ввести остатки вручную."}
          </p>
        </>
      )}
    </>
  );
}
