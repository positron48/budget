import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createRoot } from "react-dom/client";
import {
  House,
  ChartPie,
  Wallet,
  Settings2,
  Plus,
  FileJson,
  ChevronRight,
  LogOut,
  Download,
  Heart,
  RefreshCw,
  PawPrint,
  Tags,
  Send,
  CloudUpload,
  CloudOff,
} from "lucide-react";
import { Telegram, Defaults, Transfer, Categories, Queue } from "./manage";
import type { AssetAccount } from "../../web/proto/budget/v1/asset_pb";
import type { Transaction } from "../../web/proto/budget/v1/transaction_pb";
import { currencySwitch, Pending, Note, Sheet, useLoad } from "./common";
import {
  readSession,
  save,
  connect,
  login,
  problem,
  type Session,
} from "./api";
import { period, Kind, type Currency } from "./model";
import { Accounts, Charts, Journal, occurred } from "./pages";
import { Balance, Entry, ImportSheet } from "./forms";
import "./style.css";
import { UpdatePopup } from "./UpdatePopup";

type Modal =
  | { page: "entry"; kind: Kind; original?: Transaction }
  | { page: "balance"; account?: AssetAccount; currency: Currency }
  | { page: "transfer"; accounts: AssetAccount[] }
  | { page: "telegram"; link?: string }
  | { page: "categories"; picking?: boolean }
  | { page: "import" | "pet" | "logout" | "defaults" | "queue" };
const menu = [
  { label: "Главная", icon: House },
  { label: "Графики", icon: ChartPie },
  { label: "Добавить", icon: Plus },
  { label: "Счета", icon: Wallet },
  { label: "Ещё", icon: Settings2 },
];

function SignIn({
  logged,
  updates,
}: {
  logged: (s: Session) => void;
  updates: ReturnType<typeof useUpdates>;
}) {
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    window.goBack = () => !busy && updates.dismissPopup();
    return () => {
      delete window.goBack;
    };
  });
  useEffect(() => {
    window.google = async (token) => {
      try {
        if (!token)
          throw Error(
            "Вход не завершён. Выберите аккаунт Google и проверьте, что сервисы Google Play доступны.",
          );
        logged(await login(token));
      } catch (e) {
        fail(problem(e));
      } finally {
        lock(false);
      }
    };
    return () => {
      delete window.google;
    };
  }, [logged]);
  return (
    <section className="welcome">
      <div className="brand">
        <PawPrint size={21} fill="currentColor" /> Копилка
      </div>
      <div className="greeting">
        <div className="mark">
          <img src="kitten.png" alt="Рыжий кот с монеткой" />
        </div>
        <h1>Деньги под лапой</h1>
        <p>
          Покупки, доходы и накопления
          <br />в одном месте
        </p>
      </div>
      <div className="sign">
        <Note>{error}</Note>
        <button
          disabled={busy}
          className="google"
          onClick={() => {
            lock(true);
            fail("");
            window.Pocket.login();
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5 5 0 0 1-2.2 3.3v2.76h3.55c2.08-1.92 3.29-4.74 3.29-8.07z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.67l-3.56-2.76c-.98.66-2.23 1.06-3.72 1.06-2.86 0-5.3-1.93-6.17-4.54H2.17v2.84A11 11 0 0 0 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.83 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.17a11 11 0 0 0 0 9.86z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.56 10.56 0 0 0 12 1a11 11 0 0 0-9.83 6.07l3.66 2.84A6.5 6.5 0 0 1 12 5.38z"
            />
          </svg>
          {busy ? "Входим…" : "Войти через Google"}
        </button>
        <small>
          Выберите аккаунт Budget. При первом входе создадим личный бюджет.
        </small>
        {updates.version && updates.control}
      </div>
      {!busy && updates.popup}
    </section>
  );
}

function useUpdates() {
  const [version, found] = useState("");
  const [status, set] = useState("");
  const [deferred, defer] = useState(() =>
    window.Pocket.readData("deferredUpdate"),
  );
  const installing = useRef("");
  useEffect(() => {
    window.updateStatus = (value) => {
      if (/^\d+\.\d+\.\d+$/.test(value)) {
        // The installer also reports the version after it hands off to Android.
        if (installing.current === value) defer(value);
        found(value);
        set("");
      } else {
        if (value === "current") found("");
        set(value);
      }
      installing.current = "";
    };
    window.Pocket.check();
    return () => {
      delete window.updateStatus;
    };
  }, []);
  const labels: Record<string, string> = {
    checking: "Ищем обновления…",
    loading: "Скачиваем и проверяем APK…",
    permission: "Разрешите установку из Копилки и снова нажмите «Обновить».",
    current: "Установлена последняя версия",
    failed: "Не удалось проверить обновление. Попробуйте ещё раз.",
  };
  const available = !!version && status !== "failed";
  const busy = status === "checking" || status === "loading";
  const show = !!version && version !== deferred;
  function action() {
    if (busy) return;
    if (available) {
      installing.current = version;
      set("loading");
      window.Pocket.install();
    } else {
      set("checking");
      window.Pocket.check();
    }
  }
  function dismissPopup() {
    if (!show) return false;
    defer(version);
    if (!busy) window.Pocket.writeData("deferredUpdate", version);
    return true;
  }
  return {
    version,
    dismissPopup,
    popup: show && (
      <UpdatePopup
        version={version}
        message={labels[status]}
        busy={busy}
        retry={!available}
        action={action}
        later={dismissPopup}
      />
    ),
    control: (
      <>
        <button className="transaction" disabled={busy} onClick={action}>
          {available ? <Download /> : <RefreshCw />}
          <span className="desc">
            {available ? "Обновить до " + version : "Проверить обновления"}
            <small>Копилка · {window.Pocket.version()}</small>
          </span>
          <ChevronRight size={17} />
        </button>
        {labels[status] && <small>{labels[status]}</small>}
      </>
    ),
  };
}

function Budget({
  session,
  logged,
  logout,
  updates,
}: {
  session: Session;
  logged: (s: Session) => void;
  logout: () => void;
  updates: ReturnType<typeof useUpdates>;
}) {
  const [tab, go] = useState(0);
  const [date, change] = useState(() => period(new Date()));
  const [modal, open] = useState<Modal | null>(null);
  const [busy, lock] = useState(false);
  const [currency, display] = useState(session.currency);
  const [revision, refresh] = useState(0);
  const [toast, message] = useState("");
  const [hearts, pet] = useState(0);
  const api = useMemo(() => connect(session, logout), [session]);
  const reload = () => refresh((n) => n + 1);
  const state = useSyncExternalStore(api.local.subscribe, api.local.get);
  const base = useLoad(api.base, [api, revision]);
  const data = base.data;
  const [synced, setSynced] = useState(false);
  const [online, network] = useState(navigator.onLine);
  const offline = !online || !!state.offlineSince;
  useEffect(() => {
    function status() {
      network(navigator.onLine);
      if (navigator.onLine && !busy && !modal) reload();
    }
    window.addEventListener("online", status);
    window.addEventListener("offline", status);
    const timer = setInterval(() => {
      if (
        !modal &&
        !busy &&
        !document.hidden &&
        navigator.onLine &&
        (api.local.get().offlineSince ||
          api.local.get().queue.some((q) => !q.error))
      )
        reload();
    }, 30000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", status);
      window.removeEventListener("offline", status);
    };
  }, [api, busy, modal]);
  useEffect(() => {
    if (
      !data ||
      api.local.get().offlineSince ||
      !api.local.get().queue.some((q) => !q.error)
    )
      return;
    void api.sync(data.categories).then((sent) => {
      if (sent) setSynced(true);
    });
  }, [data, api]);
  useEffect(() => {
    // A background retry must not unmount a form the user has just opened.
    if (synced && !modal && !busy) {
      setSynced(false);
      message("Записи отправлены в Budget");
      reload();
    }
  }, [synced, modal, busy]);
  useEffect(() => {
    window.linkReceived = (status) => {
      if (status === "unavailable") {
        message("Откройте @PositroidBudgetBot в Telegram");
        return;
      }
      if (
        !data ||
        busy ||
        state.syncing ||
        (modal && modal.page !== "telegram")
      )
        return;
      const link = window.Pocket.takeLink();
      if (link) open({ page: "telegram", link });
    };
    window.linkReceived("");
    return () => {
      delete window.linkReceived;
    };
  }, [data, modal, busy, state.syncing]);
  function connected(next: Modal) {
    if (offline) {
      message("Для этого действия нужен интернет");
      return;
    }
    open(next);
  }
  function close() {
    if (modal?.page === "categories" && modal.picking) {
      open({ page: "categories" });
      return;
    }
    if (!busy) {
      open(null);
      if (modal?.page === "import") reload();
    }
  }
  function add(kind = Kind.EXPENSE) {
    open({ page: "entry", kind });
  }
  function done(text: string, selected?: Date) {
    if (selected) {
      change(period(selected));
      go(0);
    }
    open(null);
    message(text);
    reload();
  }
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(() => message(""), 2700);
    return () => clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    window.goBack = () => {
      if (modal) {
        close();
        return true;
      }
      if (!busy && updates.dismissPopup()) return true;
      if (tab !== 0) {
        go(0);
        return true;
      }
      return false;
    };
    window.resumeApp = () => {
      if (!modal && !busy && !state.syncing) reload();
    };
    return () => {
      delete window.goBack;
      delete window.resumeApp;
    };
  });
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab, date]);
  const props = {
    api,
    currency,
    date,
    change,
    reload,
    revision,
    pet: () => open({ page: "pet" }),
  };
  const form = { api, close, busy, lock, done };
  const entryDate =
    period(new Date()).getTime() === date.getTime() ? new Date() : date;
  return (
    <div className="shell">
      <header className="row">
        <button className="brand" onClick={props.pet}>
          <PawPrint fill="currentColor" size={21} /> Копилка
        </button>
        {currencySwitch(currency, (c) => {
          session.currency = c;
          save(session);
          display(c);
        })}
      </header>
      {state.warning && <Note>{state.warning}</Note>}
      {offline && (
        <button className="network" disabled={state.syncing} onClick={reload}>
          <CloudOff size={20} />
          <span>
            Нет связи с Budget
            <small>
              {state.offlineSince
                ? "Копия от " +
                  new Date(state.offlineSince).toLocaleString("ru-RU", {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "Записи сохранятся на телефоне"}
            </small>
          </span>
          <RefreshCw size={17} />
        </button>
      )}
      {data && !!state.queue.length && (
        <button
          className="network pending"
          disabled={state.syncing}
          onClick={() => open({ page: "queue" })}
        >
          <CloudUpload size={20} />
          <span>
            {state.syncing
              ? "Отправляем…"
              : state.queue.some((r) => r.error)
                ? "Проверьте очередь"
                : "Ждут отправки"}{" "}
            · {state.queue.length}
            <small>Итоги показаны по данным Budget</small>
          </span>
          <ChevronRight size={17} />
        </button>
      )}
      {!data ? (
        <>
          <Pending error={base.error} retry={reload} />
          {base.error && (
            <button className="soft" onClick={logout}>
              Сменить аккаунт
            </button>
          )}
        </>
      ) : (
        <>
          {tab === 0 && (
            <Journal
              key={date.getTime() + "-" + revision}
              {...props}
              add={add}
              showQueue={() => open({ page: "queue" })}
              categories={data.categories}
              edit={(original) =>
                connected({ page: "entry", kind: original.type, original })
              }
            />
          )}
          {tab === 1 && <Charts {...props} />}
          {tab === 3 && (
            <Accounts
              {...props}
              defaults={() => connected({ page: "defaults" })}
              transfer={(accounts) => connected({ page: "transfer", accounts })}
              open={(account, c) =>
                connected({ page: "balance", account, currency: c || currency })
              }
            />
          )}
          {tab === 4 && (
            <>
              <h2 className="section">Мой бюджет</h2>
              <div className="profile">
                <img src="kitten.png" alt="" />
                <div>
                  <b>{data.current.name}</b>
                  <small>{session.email}</small>
                </div>
              </div>
              {data.tenants.length > 1 && (
                <label>
                  Выбрать бюджет
                  <select
                    disabled={state.syncing || offline}
                    value={session.tenant}
                    onChange={(e) =>
                      logged({ ...session, tenant: e.target.value })
                    }
                  >
                    {data.tenants.map((m) => (
                      <option key={m.tenant!.id} value={m.tenant!.id}>
                        {m.tenant!.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <button
                className="transaction"
                onClick={() => connected({ page: "telegram" })}
              >
                <Send />
                <span className="desc">
                  Подключить Telegram<small>@PositroidBudgetBot</small>
                </span>
                <ChevronRight size={17} />
              </button>
              <button
                className="transaction"
                onClick={() => connected({ page: "categories" })}
              >
                <Tags />
                <span className="desc">
                  Категории<small>Названия, значки и видимость</small>
                </span>
                <ChevronRight size={17} />
              </button>
              <button
                className="transaction"
                onClick={() => connected({ page: "import" })}
              >
                <FileJson />
                <span className="desc">
                  Импорт из Money Manager<small>Выбрать файл JSON</small>
                </span>
                <ChevronRight size={17} />
              </button>
              {updates.control}
              <button
                className="transaction red"
                onClick={() => open({ page: "logout" })}
              >
                <LogOut size={20} /> Выйти
              </button>
            </>
          )}
          {modal?.page === "telegram" && (
            <Telegram {...form} link={modal.link} />
          )}
          {modal?.page === "transfer" && (
            <Transfer {...form} accounts={modal.accounts} />
          )}
          {modal?.page === "defaults" && (
            <Defaults {...form} accounts={data.accounts} currency={currency} />
          )}
          {modal?.page === "categories" && (
            <Categories
              {...form}
              categories={data.categories}
              picking={!!modal.picking}
              pickIcon={() => open({ page: "categories", picking: true })}
            />
          )}
          {modal?.page === "queue" && (
            <Queue {...form} categories={data.categories} />
          )}
          {modal?.page === "entry" && (
            <Entry
              {...form}
              original={modal.original}
              accounts={data.accounts}
              date={modal.original ? occurred(modal.original) : entryDate}
              categories={data.categories}
              initial={modal.kind}
            />
          )}
          {modal?.page === "balance" && (
            <Balance
              {...form}
              account={modal.account}
              currency={modal.currency}
            />
          )}
          {modal?.page === "import" && (
            <ImportSheet
              {...form}
              categories={data.categories}
              tenant={data.current.name}
            />
          )}
        </>
      )}
      {modal?.page === "pet" && (
        <Sheet title="Секретный хранитель" close={close}>
          <div className="pet">
            <button onClick={() => pet((n) => n + 1)}>
              <img src="kitten.png" alt="Погладить кота" />
            </button>
            <h2>
              {
                [
                  "Мур! Ты меня нашла",
                  "Мур-р-р…",
                  "Лапки кверху!",
                  "Ещё за ушком",
                  "Люблю тебя!",
                ][Math.min(hearts, 4)]
              }
            </h2>
            <p>
              {!hearts ? (
                "Погладь меня за ушком"
              ) : (
                <>
                  <Heart size={20} fill="currentColor" /> {hearts}
                </>
              )}
            </p>
          </div>
        </Sheet>
      )}
      {modal?.page === "logout" && (
        <Sheet title="Выйти из Копилки?" close={close}>
          <p>
            Загруженные данные останутся в Budget.{" "}
            {state.queue.length
              ? "Записи в очереди сохранятся на телефоне до следующего входа в этот аккаунт и бюджет."
              : ""}
          </p>
          <button
            className="primary"
            disabled={state.syncing}
            onClick={() => {
              api.local.close();
              logout();
            }}
          >
            Выйти
          </button>
        </Sheet>
      )}
      {!modal && !busy && updates.popup}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
      <nav>
        {menu.map(({ icon: Icon, label }, i) => (
          <button
            aria-label={label}
            key={i}
            aria-current={tab === i ? "page" : undefined}
            onClick={() => {
              if (i === 2) {
                if (data) add();
              } else go(i);
            }}
          >
            <span>
              <Icon size={i === 2 ? 31 : 23} strokeWidth={2} />
            </span>
            {i !== 2 && label}
            {i === 4 && updates.version && <i />}
          </button>
        ))}
      </nav>
    </div>
  );
}

function App() {
  const [session, set] = useState(readSession);
  const updates = useUpdates();
  function logged(s: Session | null) {
    save(s);
    set(s);
  }
  return session ? (
    <Budget
      key={session.tenant}
      session={session}
      logged={logged}
      logout={() => logged(null)}
      updates={updates}
    />
  ) : (
    <SignIn logged={logged} updates={updates} />
  );
}
createRoot(document.getElementById("root")!).render(<App />);
