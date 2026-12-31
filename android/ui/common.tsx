import { useEffect, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { icons } from "./iconCatalog";
import { type Currency, Kind, period } from "./model";
import {
  categorySymbol,
  type CategorySymbol,
} from "../../web/lib/categorySymbols";
import { problem } from "./api";

// Keep existing manual identifiers stable when upgrading from 1.1.0.
const automatic: Partial<Record<CategorySymbol, string>> = {
  dining: "cafes",
  coffee: "cafes",
  household: "home",
  bank: "interest",
  income: "other_income",
};
export function badgeCode(name: string, type: Kind, override?: string) {
  if (override && Object.hasOwn(icons, override)) return override;
  const symbol = categorySymbol(name, type === Kind.INCOME);
  return automatic[symbol] || symbol;
}
export function CategoryBadge({
  name,
  type,
  override,
}: {
  name: string;
  type: Kind;
  override?: string;
}) {
  return <Badge code={badgeCode(name, type, override)} />;
}
export function Badge({ code }: { code: string }) {
  const {
    glyph: Icon,
    color,
    background,
  } = Object.hasOwn(icons, code) ? icons[code] : icons.other;
  return (
    <span className="badge" style={{ background, color }}>
      <Icon size={23} strokeWidth={2} />
    </span>
  );
}
export function currencySwitch(c: Currency, change: (next: Currency) => void) {
  return (
    <div className="seg currency" aria-label="Валюта">
      {(["RUB", "EUR"] as const).map((x) => (
        <button
          type="button"
          aria-label={x}
          key={x}
          aria-pressed={x === c}
          onClick={() => change(x)}
        >
          {x === "RUB" ? "₽" : "€"}
        </button>
      ))}
    </div>
  );
}
export function KindSwitch({
  type,
  change,
}: {
  type: Kind;
  change: (k: Kind) => void;
}) {
  return (
    <div className="seg">
      <button
        type="button"
        aria-pressed={type === Kind.EXPENSE}
        onClick={() => change(Kind.EXPENSE)}
      >
        Расходы
      </button>
      <button
        type="button"
        aria-pressed={type === Kind.INCOME}
        onClick={() => change(Kind.INCOME)}
      >
        Доходы
      </button>
    </div>
  );
}
export const months =
  "Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь".split(
    " ",
  );
export function DateNav({
  date,
  change,
  annual = false,
}: {
  date: Date;
  change: (d: Date) => void;
  annual?: boolean;
}) {
  const step = annual ? 12 : 1;
  return (
    <div className="dateNav">
      <button aria-label="Назад" onClick={() => change(period(date, -step))}>
        <ChevronLeft />
      </button>
      <button
        className="period"
        aria-label="К текущему месяцу"
        onClick={() => change(period(new Date()))}
      >
        {!annual && months[date.getMonth()] + " "}
        {date.getFullYear()}
      </button>
      <button aria-label="Вперёд" onClick={() => change(period(date, step))}>
        <ChevronRight />
      </button>
    </div>
  );
}
export function Sheet({
  title,
  children,
  close,
  busy = false,
  className = "",
  back,
  actions,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  className?: string;
  back?: () => void;
  actions?: ReactNode;
}) {
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <div
      className="shade"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close();
      }}
    >
      <section
        className={"sheet " + className}
        role="dialog"
        aria-modal
        aria-label={title}
      >
        <div className="row sheetHead">
          {back && (
            <button aria-label="Назад" onClick={back}>
              <ChevronLeft />
            </button>
          )}
          <h2>{title}</h2>
          {actions}
          <button disabled={busy} aria-label="Закрыть" onClick={close}>
            <X size={21} />
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

export function useLoad<T>(load: () => Promise<T>, dependencies: unknown[]) {
  const [data, set] = useState<T>();
  const [error, fail] = useState("");
  useEffect(() => {
    let cancelled = false;
    set(undefined);
    fail("");
    load().then(
      (result) => {
        if (!cancelled) set(result);
      },
      (e) => {
        if (!cancelled) fail(problem(e));
      },
    );
    return () => {
      cancelled = true;
    };
  }, dependencies);
  return { data, error };
}
export function Pending({
  error,
  retry,
}: {
  error: string;
  retry: () => void;
}) {
  return error ? (
    <div className="empty">
      <p role="alert">{error}</p>
      <button className="soft" onClick={retry}>
        Повторить
      </button>
    </div>
  ) : (
    <p className="loading" role="status">
      Загружаем…
    </p>
  );
}
export function Note({ children }: { children: ReactNode }) {
  return children ? (
    <p className="error" role="alert">
      {children}
    </p>
  ) : null;
}
