import { Code, ConnectError } from "@connectrpc/connect";
import type { Choice, Currency, Kind } from "./model";

export type Draft = {
  requestKey: string;
  type: Kind;
  choice: Choice;
  units: string;
  currency: Currency;
  time: number;
  comment: string;
  account: string;
  error?: string;
};
type Snapshot = { at: number; value: string };
type State = {
  queue: Draft[];
  offlineSince: number;
  syncing: boolean;
  warning: string;
};
type Vault = {
  readData(key: string): string | null;
  writeData(key: string, value: string): boolean;
};

export function transient(e: unknown) {
  return (
    e instanceof ConnectError &&
    (e.code === Code.Unavailable ||
      e.code === Code.DeadlineExceeded ||
      (e.code === Code.Unknown &&
        (e.cause instanceof TypeError ||
          /failed to fetch|networkerror/i.test(e.rawMessage))))
  );
}

export function userNamespace(access: string) {
  // The token came from Budget. sub is only a local storage namespace, never authorization.
  const body = access.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const { sub } = JSON.parse(atob(body));
  if (typeof sub !== "string" || !sub) throw Error("Войдите в Budget ещё раз");
  return "v1/" + sub + "/";
}

export function namespace(access: string, tenant: string) {
  if (!tenant) throw Error("Войдите в Budget ещё раз");
  return userNamespace(access) + tenant + "/";
}

function encode(value: unknown) {
  return JSON.stringify(value, (_, v) =>
    typeof v === "bigint" ? { $bigint: String(v) } : v,
  );
}
function decode(value: string) {
  return JSON.parse(value, (_, v) =>
    typeof v?.$bigint === "string" ? BigInt(v.$bigint) : v,
  );
}

export class LocalBudget {
  private cache: Record<string, Snapshot> = {};
  private listeners = new Set<() => void>();
  private state: State = {
    queue: [],
    offlineSince: 0,
    syncing: false,
    warning: "",
  };
  private locked = false;
  private closed = false;
  readonly icons: Record<string, string> = {};

  constructor(
    private prefix: string,
    private vault: Vault = window.Pocket,
  ) {
    try {
      const entries = vault.readData(prefix + "queue");
      if (entries === null) throw Error();
      if (entries) this.state.queue = JSON.parse(entries);
    } catch {
      this.locked = true;
      this.state.warning =
        "Не удалось открыть сохранённые записи. Новые записи временно недоступны.";
    }
    try {
      this.icons = JSON.parse(vault.readData(prefix + "icons") || "{}");
      this.cache = JSON.parse(vault.readData(prefix + "cache") || "{}");
    } catch {
      this.cache = {};
    }
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  get = () => this.state;
  private update(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }
  private store(key: string, value: string) {
    if (!this.vault.writeData(this.prefix + key, value))
      throw Error(
        "Не удалось записать данные на телефон. Проверьте свободное место.",
      );
  }
  icon(id: string, code: string) {
    this.store("icons", JSON.stringify({ ...this.icons, [id]: code }));
    this.icons[id] = code;
  }
  close() {
    this.closed = true;
    this.clearCache();
  }
  clearCache() {
    this.cache = {};
    this.vault.writeData(this.prefix + "cache", "");
  }
  async read<T>(key: string, load: () => Promise<T>): Promise<T> {
    let value: T;
    try {
      if (!navigator.onLine)
        throw new ConnectError("offline", Code.Unavailable);
      value = await load();
    } catch (e) {
      if (!transient(e)) {
        if (
          e instanceof ConnectError &&
          [Code.PermissionDenied, Code.Unauthenticated].includes(e.code)
        )
          this.clearCache();
        throw e;
      }
      const cached = this.cache[key];
      const at = cached?.at || Date.now();
      this.update({
        offlineSince: Math.min(this.state.offlineSince || at, at),
      });
      if (!cached)
        throw Error(
          "Нет связи с Budget. Эти данные ещё не сохранены на телефоне.",
        );
      return decode(cached.value) as T;
    }
    if (this.closed) return value;
    if (key === "base" && this.state.offlineSince)
      this.update({ offlineSince: 0 });
    try {
      const entry = { at: Date.now(), value: encode(value) };
      // Bound the cache; never evict queued entries, preferences or the bootstrap data.
      delete this.cache[key];
      this.cache[key] = entry;
      const keys = Object.keys(this.cache).filter((k) => k !== "base");
      let size = keys.reduce((n, k) => n + this.cache[k].value.length, 0);
      while (keys.length > 24 || size > 750000) {
        const first = keys.shift()!;
        size -= this.cache[first].value.length;
        delete this.cache[first];
      }
      this.store("cache", JSON.stringify(this.cache));
    } catch {
      this.update({
        warning: "Не удалось сохранить копию для просмотра без интернета.",
      });
    }
    return value;
  }
  private commit(queue: Draft[]) {
    if (this.locked) throw Error(this.state.warning);
    this.store("queue", queue.length ? JSON.stringify(queue) : "");
    this.update({ queue });
  }
  add(row: Draft) {
    if (!this.state.queue.some((r) => r.requestKey === row.requestKey))
      this.commit([...this.state.queue, row]);
  }
  discard(key: string) {
    if (!this.state.syncing)
      this.commit(this.state.queue.filter((r) => r.requestKey !== key));
  }
  async flush(
    resolve: (row: Draft) => Promise<string>,
    send: (row: Draft) => Promise<unknown>,
    problem: (e: unknown) => string,
    retry = false,
  ) {
    if (this.state.syncing || !navigator.onLine) return 0;
    this.update({ syncing: true });
    let sent = 0;
    try {
      for (let row of this.state.queue) {
        if (row.error && !retry) continue;
        const others = () =>
          this.state.queue.filter((r) => r.requestKey !== row.requestKey);
        const replace = (next: Draft) =>
          this.commit(
            this.state.queue.map((r) =>
              r.requestKey === row.requestKey ? next : r,
            ),
          );
        try {
          if (!row.choice.id) {
            const id = await resolve(row);
            row = { ...row, choice: { ...row.choice, id } };
            replace(row);
          }
          await send(row);
        } catch (e) {
          if (transient(e)) {
            this.update({
              offlineSince: this.state.offlineSince || Date.now(),
            });
            break;
          }
          if (e instanceof ConnectError && e.code === Code.Unauthenticated)
            break;
          replace({ ...row, error: problem(e) });
          continue;
        }
        this.commit(others());
        sent++;
      }
    } catch {
      this.update({
        warning:
          "Не удалось обновить очередь на телефоне. Повторите синхронизацию.",
      });
    } finally {
      this.update({ syncing: false });
    }
    return sent;
  }
}
