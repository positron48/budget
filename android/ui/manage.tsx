import { useEffect, useRef, useState } from "react";
import {
  ArrowRightLeft,
  ChevronRight,
  ClipboardPaste,
  Send,
  ShieldCheck,
  CloudUpload,
} from "lucide-react";
import type {
  AssetAccount,
  TransactionAccountOption,
} from "../../web/proto/budget/v1/asset_pb";
import type { Category } from "../../web/proto/budget/v1/category_pb";
import { CategoryKind } from "../../web/proto/budget/v1/common_pb";
import { icons } from "./iconCatalog";
import { IconPicker } from "./IconPicker";
import { problem } from "./api";
import {
  CategoryBadge,
  KindSwitch,
  Note,
  Sheet,
  currencySwitch,
} from "./common";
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
  keyName,
} from "./model";
import {
  type FormProps,
  Amount,
  AmountInput,
  useRequest,
  useSave,
} from "./forms";
import { previewLink, confirmLink, type Target } from "./telegram";

export function Telegram(props: FormProps & { link?: string }) {
  const { api, busy, lock, done, close } = props;
  const [target, set] = useState<Target>();
  const [error, fail] = useState("");
  const running = useRef(false);
  async function inspect(link: string) {
    if (running.current) return;
    running.current = true;
    lock(true);
    fail("");
    set(undefined);
    try {
      set(await previewLink(api, link));
    } catch (e) {
      fail(problem(e));
    } finally {
      lock(false);
      running.current = false;
    }
  }
  useEffect(() => {
    window.pasted = inspect;
    if (props.link) void inspect(props.link);
    return () => {
      delete window.pasted;
    };
  }, [props.link]);
  async function approve() {
    if (!target || running.current) return;
    running.current = true;
    lock(true);
    try {
      await confirmLink(api, target);
      done("Telegram подключён");
    } catch (e) {
      fail(problem(e));
      set(undefined);
    } finally {
      lock(false);
      running.current = false;
    }
  }
  return (
    <Sheet title="Подключить Telegram" busy={busy} close={close}>
      <fieldset disabled={busy}>
        {target ? (
          <>
            <div className="pair">
              <ShieldCheck />
              <b>{target.email}</b>
              <small>Будет доступен в Telegram</small>
              <b>
                {target.username && "@" + target.username + " · "}ID{" "}
                {target.telegramId}
              </b>
            </div>
            <p>
              Подтвердите, только если это ваш аккаунт и вы сами запросили
              ссылку в личном чате с ботом. Бот сможет читать и менять данные
              Budget.
            </p>
            <button className="primary" onClick={approve}>
              Подтвердить привязку
            </button>
            <button className="soft" onClick={close}>
              Отмена
            </button>
          </>
        ) : (
          <>
            <p>
              Откройте личный чат с @PositroidBudgetBot и нажмите «Старт». Если
              бот уже знаком с вами, отправьте /login.
            </p>
            <button
              className="primary"
              onClick={() => window.Pocket.telegram()}
            >
              <Send size={18} />
              Открыть бота
            </button>
            <p>
              Зажмите кнопку «Подключить Budget» в чате, скопируйте ссылку и
              вернитесь сюда. Если Android предложит открыть ссылку в Копилке,
              выберите её.
            </p>
            <button className="soft" onClick={() => window.Pocket.pasteLink()}>
              <ClipboardPaste size={18} />
              Вставить ссылку
            </button>
            <small>
              Ссылка действует 5 минут. Не пересылайте её. Подключение нужно
              подтвердить на следующем шаге.
            </small>
          </>
        )}
        {busy && <small>Проверяем подключение…</small>}
        <Note>{error}</Note>
      </fieldset>
    </Sheet>
  );
}

export function Defaults(
  props: FormProps & {
    accounts: TransactionAccountOption[];
    currency: Currency;
  },
) {
  const { api, accounts, close, busy } = props;
  const [currency, pick] = useState(props.currency);
  const options = accounts.filter((a) => a.currencyCode === currency);
  const [selected, select] = useState<string>();
  const accountId =
    selected ?? options.find((a) => a.isDefault)?.accountId ?? "";
  const { error, submit } = useSave(props);
  return (
    <Sheet title="Счёт по умолчанию" close={close} busy={busy}>
      <form
        onSubmit={submit(async () => {
          await api.assets.setDefaultTransactionAccount({
            currencyCode: currency,
            accountId,
          });
          return [accountId ? "Счёт по умолчанию выбран" : "Выбор счёта снят"];
        })}
      >
        <fieldset disabled={busy}>
          <div className="row">
            <b>Валюта операции</b>
            {currencySwitch(currency, (c) => {
              pick(c);
              select(undefined);
            })}
          </div>
          <label>
            Для доходов и расходов
            <select
              aria-label="Счёт по умолчанию"
              value={accountId}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">Без счёта</option>
              {options.map((a) => (
                <option key={a.accountId} value={a.accountId}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <small>
            {options.length
              ? "Ваш выбор действует в этом бюджете в Копилке, на сайте и в боте. При вводе можно выбрать другой счёт."
              : "Добавьте банковский счёт или наличные в этой валюте."}
          </small>
          <Note>{error}</Note>
          <button className="primary" disabled={!options.length}>
            Сохранить для {currency}
          </button>
        </fieldset>
      </form>
    </Sheet>
  );
}

export function Transfer(props: FormProps & { accounts: AssetAccount[] }) {
  const { api, busy, close } = props;
  const options = props.accounts
    .filter((a) => !a.archived && ["bank", "cash", "deposit"].includes(a.kind))
    .flatMap((a) =>
      a.balances.flatMap((b) => {
        const code = b.amount?.currencyCode;
        if (!b.amount || (code !== "RUB" && code !== "EUR")) return [];
        return [
          {
            key: a.id + code,
            id: a.id,
            currency: code as Currency,
            label: a.name + " · " + money(b.amount.minorUnits, code),
          },
        ];
      }),
    );
  const [source, from] = useState(options[0]?.key);
  const [dest, to] = useState(
    options.find((a) => a.id !== options[0]?.id)?.key,
  );
  const a = options.find((o) => o.key === source),
    b = options.find((o) => o.key === dest);
  const [amount, update] = useState(""),
    [receive, credit] = useState(""),
    [date, when] = useState(day()),
    [note, comment] = useState("");
  const { error, submit } = useSave(props);
  const request = useRequest();
  const exchange = a?.currency !== b?.currency;
  const save = submit(async () => {
    if (!a || !b || a.id === b.id) throw Error("Выберите два разных счёта");
    const key = request(source, dest, amount, receive, date, note);
    const amounts = {
      fromAmount: { currencyCode: a.currency, minorUnits: minor(amount) },
      toAmount: {
        currencyCode: b.currency,
        minorUnits: minor(exchange ? receive : amount),
      },
      occurredAt: stamp(date === day(key.time) ? key.time : localDate(date)),
      note: note.trim(),
    };
    if (exchange)
      await api.exchange.createCurrencyExchange({
        ...amounts,
        fromAssetAccountId: a.id,
        toAssetAccountId: b.id,
        requestKey: key.id,
      });
    else
      await api.assets.createTransfer({
        transfer: { ...amounts, fromAccountId: a.id, toAccountId: b.id },
        requestKey: key.id,
      });
    return [exchange ? "Обмен сохранён" : "Перевод сохранён"];
  });
  const option = (o: (typeof options)[number]) => (
    <option key={o.key} value={o.key}>
      {o.label}
    </option>
  );
  return (
    <Sheet title="Перевод между счетами" close={close} busy={busy}>
      {!a || !b ? (
        <p>
          Для перевода нужны два счёта в рублях или евро. Подойдут банковские
          счета, наличные и вклады.
        </p>
      ) : (
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <label>
              Откуда
              <select
                value={source}
                onChange={(e) => {
                  const v = options.find((o) => o.key === e.target.value)!;
                  if (v.id === b.id) to(source);
                  from(v.key);
                  credit("");
                }}
              >
                {options.map(option)}
              </select>
            </label>
            <label>
              Куда
              <select
                value={dest}
                onChange={(e) => {
                  to(e.target.value);
                  credit("");
                }}
              >
                {options.filter((o) => o.id !== a.id).map(option)}
              </select>
            </label>
            <b>{exchange ? "Списано" : "Сумма перевода"}</b>
            <Amount currency={a.currency} value={amount} update={update} />
            {exchange && (
              <label>
                Получено, {b.currency}
                <AmountInput label="Получено" value={receive} update={credit} />
              </label>
            )}
            <label>
              Дата
              <input
                required
                type="date"
                value={date}
                max={day()}
                onChange={(e) => when(e.target.value)}
              />
            </label>
            <input
              placeholder="Комментарий"
              aria-label="Комментарий"
              maxLength={500}
              value={note}
              onChange={(e) => comment(e.target.value)}
            />
            <small>
              Запись изменит остатки после последней сверки. Перевод в банке
              нужно выполнить отдельно.
            </small>
            <Note>{error}</Note>
            <button className="primary">
              <ArrowRightLeft size={18} />
              {exchange ? "Записать обмен" : "Записать перевод"}
            </button>
          </fieldset>
        </form>
      )}
    </Sheet>
  );
}

export function Categories(
  props: FormProps & {
    categories: Category[];
    picking: boolean;
    pickIcon: () => void;
  },
) {
  const { api, busy, close, categories } = props;
  const [type, select] = useState(Kind.EXPENSE);
  const [choice, edit] = useState<Choice>();
  const [name, rename] = useState("");
  const [active, toggle] = useState(true);
  const [icon, pick] = useState("");
  const { error, submit } = useSave(props);
  const list = choices(type, categories, true);
  const current = (c: Choice) => categories.find((a) => a.id === c.id);
  const custom = (c: Choice) => (c.id && api.local.icons[c.id]) || "";
  const hidden = (c: Choice) => current(c)?.isActive === false;
  const save = submit(async () => {
    if (!choice || !name.trim()) throw Error("Укажите название");
    if (
      list.some(
        (c) =>
          (choice.id ? choice.id !== c.id : choice.code !== c.code) &&
          keyName(c.name) === keyName(name),
      )
    )
      throw Error("Такая категория уже есть");
    const old = current(choice);
    let id = old?.id;
    if (old && (choice.name !== name.trim() || active !== old.isActive)) {
      const { category } = await api.categories.getCategory({
        id: old.id,
        locale: "ru",
      });
      if (!category) throw Error("Категория недоступна");
      const translations = category.translations.filter(
        (t) => t.locale !== "ru",
      );
      const ru = category.translations.find((t) => t.locale === "ru");
      await api.categories.updateCategory({
        id,
        code: category.code,
        parentId: category.parentId,
        isActive: active,
        translations: [
          ...translations,
          { locale: "ru", name: name.trim(), description: ru?.description },
        ],
      });
    } else if (!old) {
      const result = await api.categories.createCategory({
        code: choice.code,
        kind: type === Kind.INCOME ? CategoryKind.INCOME : CategoryKind.EXPENSE,
        isActive: active,
        translations: [{ locale: "ru", name: name.trim() }],
      });
      id = result.category?.id;
    }
    if (!id) throw Error("Не удалось сохранить категорию");
    api.local.icon(id, icon);
    return ["Категория сохранена"];
  });
  if (props.picking && choice)
    return (
      <IconPicker
        name={name.trim()}
        type={type}
        selected={icon}
        back={close}
        choose={(code) => {
          pick(code);
          close();
        }}
      />
    );
  return (
    <Sheet title={choice ? "Категория" : "Категории"} close={close} busy={busy}>
      {choice ? (
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <label>
              Название
              <input
                required
                maxLength={80}
                aria-label="Название категории"
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <div className="seg">
              <button
                type="button"
                aria-pressed={active}
                onClick={() => toggle(true)}
              >
                Показывать
              </button>
              <button
                type="button"
                aria-pressed={!active}
                onClick={() => toggle(false)}
              >
                Скрыть
              </button>
            </div>
            <div className="row">
              <b>Значок на этом телефоне</b>
              {icon && (
                <button
                  type="button"
                  className="textbtn"
                  onClick={() => pick("")}
                >
                  Сбросить
                </button>
              )}
            </div>
            <button
              type="button"
              className="iconEntry"
              aria-label="Выбрать значок"
              onClick={props.pickIcon}
            >
              <CategoryBadge name={name.trim()} type={type} override={icon} />
              <span>
                {icons[icon]?.label || "Автоматически по названию"}
                <small>Выбрать значок</small>
              </span>
              <ChevronRight size={18} />
            </button>
            <small>
              Название и видимость изменятся для всех участников бюджета.
              Скрытые категории останутся в истории.
            </small>
            <Note>{error}</Note>
            <button className="primary">Сохранить категорию</button>
            <button
              type="button"
              className="soft"
              onClick={() => edit(undefined)}
            >
              К списку
            </button>
          </fieldset>
        </form>
      ) : (
        <>
          <KindSwitch type={type} change={select} />
          {list
            .sort((a, b) => Number(hidden(a)) - Number(hidden(b)))
            .map((c) => (
              <button
                key={c.id || c.code}
                className="transaction"
                onClick={(e) => {
                  e.currentTarget.closest(".sheet")?.scrollTo(0, 0);
                  edit(c);
                  rename(c.name);
                  toggle(!hidden(c));
                  pick(custom(c));
                }}
              >
                <CategoryBadge name={c.name} type={type} override={custom(c)} />
                <span className="desc">
                  {c.name}
                  {hidden(c) && <small>Скрыта</small>}
                </span>
                <ChevronRight size={17} />
              </button>
            ))}
        </>
      )}
    </Sheet>
  );
}

export function Queue(props: FormProps & { categories: Category[] }) {
  const { api, close, busy } = props;
  const [confirm, remove] = useState("");
  const [failure, fail] = useState("");
  const { syncing, queue } = api.local.get();
  const { error, submit } = useSave(props);
  return (
    <Sheet title="На телефоне" close={close} busy={busy || syncing}>
      <div className="stack">
        <Note>{failure}</Note>
        <small>
          В итогах и на счетах пока видны данные последней загрузки. Откройте
          Копилку с интернетом для отправки записей.
        </small>
        {queue.map((row) => (
          <div key={row.requestKey} className="draft">
            <div className="row">
              <b>{row.choice.name}</b>
              <strong>
                {row.type === Kind.INCOME ? "+" : "−"}
                {money(BigInt(row.units), row.currency)}
              </strong>
            </div>
            <small>
              {new Date(row.time).toLocaleDateString("ru-RU")} {row.comment}
            </small>
            <Note>{row.error}</Note>
            {confirm === row.requestKey ? (
              <>
                <p>
                  Удалить из очереди? Сначала проверьте журнал. Уже полученная
                  сервером запись останется в Budget.
                </p>
                <button
                  className="textbtn red"
                  disabled={syncing || busy}
                  onClick={() => {
                    try {
                      api.local.discard(row.requestKey);
                      remove("");
                      if (queue.length === 1) close();
                    } catch (e) {
                      fail(problem(e));
                    }
                  }}
                >
                  Удалить с телефона
                </button>
                <button className="textbtn" onClick={() => remove("")}>
                  Оставить
                </button>
              </>
            ) : (
              <button
                className="textbtn red"
                disabled={syncing || busy}
                onClick={() => remove(row.requestKey)}
              >
                Убрать из очереди
              </button>
            )}
          </div>
        ))}
        <Note>{error}</Note>
        <button
          className="primary"
          disabled={syncing || busy}
          onClick={submit(async () => {
            await api.sync(props.categories, true);
            return [
              api.local.get().queue.length
                ? "Проверьте очередь"
                : "Записи отправлены",
            ];
          })}
        >
          <CloudUpload size={19} />
          Отправить сейчас
        </button>
      </div>
    </Sheet>
  );
}
