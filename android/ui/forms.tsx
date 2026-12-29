import { useRef, useState, useMemo, type FormEvent } from "react";
import {
  CalendarDays,
  FileJson,
  FolderOpen,
  Plus,
  ChevronDown,
  Check,
} from "lucide-react";
import type {
  AssetAccount,
  TransactionAccountOption,
} from "../../web/proto/budget/v1/asset_pb";
import type { Category } from "../../web/proto/budget/v1/category_pb";
import type { Transaction } from "../../web/proto/budget/v1/transaction_pb";
import {
  CategoryBadge,
  KindSwitch,
  Note,
  Sheet,
  currencySwitch,
} from "./common";
import { editAmount, groupAmount } from "./amountInput";
import { problem, type Api } from "./api";
import {
  type Choice,
  type Currency,
  Kind,
  choices,
  day,
  localDate,
  minor,
  money,
  stamp,
  matchChoice,
  parseExport,
  planImport,
  totals,
  type Imported,
} from "./model";

export type FormProps = {
  api: Api;
  close: () => void;
  busy: boolean;
  lock: (value: boolean) => void;
  done: (message: string, date?: Date) => void;
};

export function useSave({ lock, busy, done }: FormProps) {
  const [error, setError] = useState("");
  const ref = useRef(false);
  return {
    error,
    submit: (run: () => Promise<[string, Date?]>) => async (e: FormEvent) => {
      e.preventDefault();
      if (ref.current || busy) return;
      ref.current = true;
      lock(true);
      setError("");
      try {
        done(...(await run()));
      } catch (e) {
        setError(problem(e));
      } finally {
        lock(false);
        ref.current = false;
      }
    },
  };
}
export function AmountInput({
  label,
  value,
  update,
}: {
  label: string;
  value: string;
  update: (value: string) => void;
}) {
  const shown = groupAmount(value);
  function accept(input: HTMLInputElement, inputType: string) {
    const next = editAmount(
      shown,
      input.value,
      input.selectionStart ?? input.value.length,
      inputType,
    );
    if (input.value !== next.value) {
      input.value = next.value;
      input.setSelectionRange(next.caret, next.caret);
    }
    update(next.value);
  }
  const [composing, compose] = useState<string | null>(null);
  return (
    <input
      required
      inputMode="decimal"
      aria-label={label}
      placeholder="0,00"
      className={
        shown.length > 14 ? "long" : shown.length > 10 ? "medium" : undefined
      }
      value={composing ?? shown}
      onChange={(event) => {
        const native = event.nativeEvent as InputEvent;
        if (native.isComposing) compose(event.target.value);
        else accept(event.currentTarget, native.inputType);
      }}
      onCompositionEnd={(event) => {
        compose(null);
        accept(event.currentTarget, "insertCompositionText");
      }}
    />
  );
}

export function Amount({
  currency,
  change,
  value,
  update,
}: {
  currency: Currency;
  change?: (v: Currency) => void;
  value: string;
  update: (v: string) => void;
}) {
  return (
    <div className="amount">
      <AmountInput label="Сумма" value={value} update={update} />
      {change ? currencySwitch(currency, change) : <b>{currency}</b>}
    </div>
  );
}
export function useRequest() {
  // Preserve the timestamp and key when a successful server response was lost.
  const current = useRef<{ data: string; id: string; time: Date }>(undefined);
  return (...fields: unknown[]) => {
    const data = JSON.stringify(fields);
    if (current.current?.data !== data)
      current.current = { data, id: crypto.randomUUID(), time: new Date() };
    return current.current;
  };
}

export function Entry(
  props: FormProps & {
    initial: Kind;
    accounts: TransactionAccountOption[];
    categories: Category[];
    date: Date;
    original?: Transaction;
  },
) {
  const { api, initial, close, busy, categories, original } = props;
  const [type, setType] = useState(initial);
  const [currency, setCurrency] = useState<Currency>(
    original?.amount?.currencyCode === "EUR" ? "EUR" : "RUB",
  );
  const [amount, update] = useState(
    original?.amount
      ? String(original.amount.minorUnits / 100n) +
          "," +
          String(original.amount.minorUnits % 100n).padStart(2, "0")
      : "",
  );
  const [name, select] = useState(
    choices(type, categories, true).find(
      (c) => c.id === original?.categoryId && !!original,
    )?.name || "",
  );
  const [custom, create] = useState(false);
  const [more, expand] = useState(false);
  const [comment, note] = useState(original?.comment || "");
  const [date, when] = useState(day(props.date));
  const [selected, setAccount] = useState<string | undefined>(
    original?.assetAccountId,
  );
  const accounts = props.accounts.filter((a) => a.currencyCode === currency);
  const account =
    selected ?? accounts.find((a) => a.isDefault)?.accountId ?? "";
  const items = choices(type, categories, true).filter(
    (c) =>
      !c.id ||
      c.id === original?.categoryId ||
      categories.find((a) => a.id === c.id)?.isActive,
  );
  const request = useRequest();
  const { error, submit } = useSave(props);
  const [confirm, remove] = useState(false);
  const save = submit(async () => {
    if (original && confirm) {
      await api.transactions.deleteTransaction({ id: original.id });
      return ["Операция удалена"];
    }
    const value = minor(amount);
    const chosen =
      items.find((c) => c.name === name.trim()) ||
      matchChoice(type, name.trim(), categories);
    if (!chosen.name) throw Error("Выберите категорию");
    const chosenDate = localDate(date);
    const key = request(
      type,
      chosen.name,
      amount,
      currency,
      date,
      account,
      comment,
    );
    if (!original) {
      if (
        !chosen.id &&
        choices(type, categories, true).some(
          (c) => c.id && c.name.toLowerCase() === chosen.name.toLowerCase(),
        )
      )
        throw Error("Верните скрытую категорию в разделе «Ещё».");
      api.local.add({
        requestKey: key.id,
        type,
        choice: chosen,
        units: value.toString(),
        currency,
        time: (date === day(key.time) ? key.time : chosenDate).getTime(),
        account,
        comment: comment.trim(),
      });
      if (!api.local.get().offlineSince) await api.sync(categories);
      const pending = api.local
        .get()
        .queue.find((row) => row.requestKey === key.id);
      if (pending)
        return [
          pending.error ? "Запись требует проверки" : "Сохранено на телефоне",
          chosenDate,
        ];
      return [
        type === Kind.EXPENSE ? "Расход добавлен" : "Доход добавлен",
        chosenDate,
      ];
    }
    const categoryId = await api.categoryId(type, chosen, [...categories]);
    const occurredAt =
      original && date === day(props.date)
        ? original.occurredAt
        : stamp(date === day(key.time) ? key.time : chosenDate);
    const data = {
      categoryId,
      amount: { minorUnits: value, currencyCode: currency },
      occurredAt,
      comment: comment.trim(),
      assetAccountId: account,
    };
    await api.transactions.updateTransaction({
      id: original.id,
      transaction: { ...data, type },
      expectedSplitVersion: original.splitVersion,
      expectedAssetAccountId: original.assetAccountId,
      updateMask: {
        paths: [
          "category_id",
          "amount",
          "occurred_at",
          "comment",
          "asset_account_id",
        ],
      },
    });
    return ["Изменения сохранены", chosenDate];
  });
  return (
    <Sheet
      title={original ? "Операция" : "Новая запись"}
      close={close}
      busy={busy}
    >
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          {confirm ? (
            <>
              <p>
                Удалить эту операцию из Budget? Восстановить её не получится.
              </p>
              <button className="danger primary">Удалить операцию</button>
              <button
                type="button"
                className="soft"
                onClick={() => remove(false)}
              >
                Отмена
              </button>
            </>
          ) : (
            <>
              {!original && (
                <KindSwitch
                  type={type}
                  change={(k) => {
                    setType(k);
                    select("");
                    create(false);
                    expand(false);
                  }}
                />
              )}
              <Amount
                currency={currency}
                value={amount}
                update={update}
                change={(c) => {
                  setCurrency(c);
                  if (c !== currency)
                    setAccount(
                      original
                        ? c === original.amount?.currencyCode
                          ? original.assetAccountId
                          : ""
                        : undefined,
                    );
                }}
              />
              <div className="row">
                <b>Категория</b>
                <button
                  type="button"
                  className="textbtn"
                  onClick={() => {
                    create(!custom);
                    select("");
                  }}
                >
                  {custom ? "Из списка" : "+ Своя"}
                </button>
              </div>
              {custom ? (
                <input
                  required
                  maxLength={80}
                  aria-label="Своя категория"
                  placeholder="Название категории"
                  value={name}
                  onChange={(e) => select(e.target.value)}
                />
              ) : (
                <div className="grid">
                  {items
                    .slice(
                      0,
                      more || items.findIndex((o) => o.name === name) >= 12
                        ? undefined
                        : 12,
                    )
                    .map((c: Choice) => (
                      <button
                        type="button"
                        key={c.id || c.name}
                        aria-pressed={name === c.name}
                        onClick={() => select(c.name)}
                      >
                        <CategoryBadge
                          name={c.name}
                          type={type}
                          override={c.id && api.local.icons[c.id]}
                        />
                        {c.name}
                      </button>
                    ))}
                </div>
              )}
              {!custom && items.length > 12 && !more && (
                <button
                  type="button"
                  className="more"
                  onClick={() => expand(true)}
                >
                  Все категории <ChevronDown size={16} />
                </button>
              )}
              {name && !matchChoice(type, name, categories).id && (
                <small>
                  При сохранении добавим категорию «{name}» в Budget.
                </small>
              )}
              <div className="fields">
                <label>
                  <span>
                    <CalendarDays size={15} /> Дата
                  </span>
                  <input
                    type="date"
                    aria-label="Дата"
                    required
                    value={date}
                    max={day()}
                    onChange={(e) => when(e.target.value)}
                  />
                </label>
                <label>
                  Счёт
                  <select
                    aria-label="Счёт"
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                  >
                    <option value="">Без счёта</option>
                    {account &&
                      !accounts.some((a) => a.accountId === account) && (
                        <option value={account}>
                          {original?.assetAccountName || "Текущий"}
                        </option>
                      )}
                    {accounts.map((a) => (
                      <option key={a.accountId} value={a.accountId}>
                        {a.name}
                        {a.isDefault ? " ★" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <input
                placeholder="Комментарий"
                aria-label="Комментарий"
                value={comment}
                maxLength={500}
                onChange={(e) => note(e.target.value)}
              />
              <button className="primary">
                {busy
                  ? "Сохраняем…"
                  : original
                    ? "Сохранить"
                    : type === Kind.EXPENSE
                      ? "Добавить расход"
                      : "Добавить доход"}
              </button>
              {original && (
                <button
                  type="button"
                  className="textbtn red"
                  onClick={() => remove(true)}
                >
                  Удалить
                </button>
              )}
            </>
          )}
          <Note>{error}</Note>
        </fieldset>
      </form>
    </Sheet>
  );
}

export function Balance(
  props: FormProps & { account?: AssetAccount; currency: Currency },
) {
  const { api, close, busy, account } = props;
  const [currency, setCurrency] = useState(props.currency);
  const [name, rename] = useState("");
  const [kind, pick] = useState("bank");
  const [amount, update] = useState("");
  const { error, submit } = useSave(props);
  const request = useRequest();
  const save = submit(async () => {
    const value = minor(amount, true);
    const key = request(currency, name, kind, amount);
    const data = {
      amount: { minorUnits: value, currencyCode: currency },
      asOf: stamp(key.time),
    };
    if (account)
      await api.assets.createSnapshot({
        snapshot: { ...data, accountId: account.id, kind: "reconciliation" },
        requestKey: key.id,
      });
    else {
      if (!name.trim()) throw Error("Укажите название счёта");
      await api.assets.createAccount({
        account: { name: name.trim(), kind },
        openingBalances: [{ ...data, kind: "opening" }],
        requestKey: key.id,
      });
    }
    return [account ? "Остаток обновлён" : "Счёт добавлен"];
  });
  return (
    <Sheet
      title={account ? "Сверить остаток" : "Новый счёт"}
      close={close}
      busy={busy}
    >
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          {account ? (
            <b>{account.name}</b>
          ) : (
            <>
              <input
                required
                maxLength={100}
                aria-label="Название счёта"
                placeholder="Название счёта"
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <div className="seg">
                {[
                  ["bank", "Банк"],
                  ["cash", "Наличные"],
                ].map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={kind === value}
                    onClick={() => pick(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
          <label>Сколько денег сейчас</label>
          <Amount
            currency={currency}
            change={account ? undefined : setCurrency}
            value={amount}
            update={update}
          />
          <small>
            Укажите всю сумму на счёте. Сверка не попадёт в доходы или расходы.
            Новые операции с этим счётом изменят остаток.
          </small>
          <Note>{error}</Note>
          <button className="primary">
            {account ? "Сохранить остаток" : "Добавить счёт"}
          </button>
        </fieldset>
      </form>
    </Sheet>
  );
}

export function ImportSheet(
  props: FormProps & { categories: Category[]; tenant: string },
) {
  const { api, close, busy, lock, categories, tenant } = props;
  const [rows, preview] = useState<Imported[]>([]);
  const [failure, fail] = useState("");
  const [processed, progress] = useState(0);
  const [limit, show] = useState(12);
  const plan = useMemo(() => planImport(rows, categories), [rows, categories]);
  async function pick(file?: File) {
    if (!file) return;
    preview([]);
    fail("");
    progress(0);
    lock(true);
    try {
      if (file.size > 10 * 1024 * 1024)
        throw Error("Выберите файл меньше 10 МБ");
      preview(await parseExport(await file.text()));
    } catch (e) {
      fail(problem(e));
    } finally {
      lock(false);
    }
  }
  async function start() {
    if (busy || plan.blocked) return;
    lock(true);
    fail("");
    const known = [...categories];
    let index = processed;
    try {
      for (; index < rows.length; index++) {
        await api.importRow(rows[index], known, plan.targets[index]);
        progress(index + 1);
      }
      const latest = rows.reduce((a, b) => (a.date > b.date ? a : b));
      props.done("Обработано записей — " + rows.length, localDate(latest.date));
    } catch (e) {
      fail(
        "Строка " +
          (index + 1) +
          " · " +
          problem(e) +
          " Уже принятые записи сохранены. Можно повторить.",
      );
    } finally {
      lock(false);
    }
  }
  return (
    <Sheet title="Импорт из Money Manager" busy={busy} close={close}>
      <div className="stack">
        <p>
          Операции попадут в «{tenant}» после подтверждения. Сам JSON и
          фотографии останутся на телефоне.
        </p>
        <label className="soft file">
          <FolderOpen size={19} />
          {rows.length ? "Выбрать другой файл" : "Выбрать JSON"}
          <input
            hidden
            type="file"
            accept=".json,application/json,text/plain"
            disabled={busy}
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {rows.length > 0 && (
          <>
            <b className="inline">
              <FileJson size={19} /> Записей в файле — {rows.length}
            </b>
            {totals(rows).map((t) => (
              <div key={t.currency} className="summary">
                <div className="row">
                  Доходы{" "}
                  <strong className="green">
                    {money(t.income, t.currency)}
                  </strong>
                </div>
                <div className="row">
                  Расходы <strong>{money(t.expense, t.currency)}</strong>
                </div>
                <div className="row">
                  Разница{" "}
                  <strong>{money(t.income - t.expense, t.currency)}</strong>
                </div>
              </div>
            ))}
            <small>
              Остатки на счетах не изменятся. Повторные строки из того же
              экспорта не задвоятся. Проверьте, нет ли покупок, внесённых
              вручную.
            </small>
            <details className="mapping" open={plan.mappings.length <= 6}>
              <summary>Категории · {plan.mappings.length}</summary>
              {plan.mappings.map(({ source, type, choice, hidden, count }) => (
                <div className="transaction" key={type + "-" + source}>
                  <CategoryBadge
                    name={choice.name}
                    type={type}
                    override={choice.id && api.local.icons[choice.id]}
                  />
                  <span className="desc">
                    {source === choice.name
                      ? choice.name
                      : source + " → " + choice.name}
                    <small>
                      {type === Kind.EXPENSE ? "Расходы" : "Доходы"} · {count}
                    </small>
                  </span>
                  <span className={hidden ? "red" : choice.id ? "" : "green"}>
                    {hidden ? "Скрыта" : choice.id ? "Уже есть" : "Создадим"}
                  </span>
                </div>
              ))}
            </details>
            {plan.blocked && (
              <Note>
                Сначала верните скрытые категории в «Ещё» → «Категории». Затем
                выберите файл заново.
              </Note>
            )}
            <Note>{failure}</Note>
            <button
              disabled={busy || plan.blocked}
              className="primary"
              onClick={start}
            >
              <Check size={18} />
              {busy
                ? processed + " из " + rows.length
                : processed
                  ? "Продолжить импорт"
                  : "Подтвердить импорт"}
            </button>
            {rows.slice(0, limit).map((r, i) => (
              <div className="row preview" key={r.key}>
                <CategoryBadge
                  name={plan.targets[i].name}
                  type={r.type}
                  override={api.local.icons[plan.targets[i].id || ""]}
                />
                <span className="lineInfo">
                  {plan.targets[i].name}
                  <small>
                    {r.date} {r.comment} {r.account}
                  </small>
                </span>
                <b className={r.type === Kind.INCOME ? "green" : ""}>
                  {money(r.amount, r.currency)}
                </b>
              </div>
            ))}
            {limit < rows.length && (
              <button className="soft" onClick={() => show(limit + 50)}>
                <Plus />
                Показать ещё
              </button>
            )}
          </>
        )}
        {!rows.length && <Note>{failure}</Note>}
      </div>
    </Sheet>
  );
}
