import { useEffect, useState, type ReactNode } from "react";
import {
  ShoppingBasket,
  Coffee,
  Bike,
  Gift,
  House,
  Shirt,
  BusFront,
  Smartphone,
  Flower2,
  GraduationCap,
  HeartPulse,
  Popcorn,
  CircleEllipsis,
  Banknote,
  Landmark,
  HandCoins,
  ChevronLeft,
  ChevronRight,
  X,
  type LucideIcon,
} from "lucide-react";
import { type Currency, Kind, period, usual } from "./model";
import { problem } from "./api";

export const icons: Record<string, [LucideIcon, string, string]> = {
  other: [CircleEllipsis, "#596561", "#edf0ee"],
  groceries: [ShoppingBasket, "#217553", "#ddf3e5"],
  cafes: [Coffee, "#994e27", "#ffebd4"],
  delivery: [Bike, "#235a87", "#e2f2ff"],
  gifts: [Gift, "#b43e61", "#ffe2e7"],
  home: [House, "#34738b", "#d8f3f5"],
  clothes: [Shirt, "#8b4e9a", "#f6e5ff"],
  transport: [BusFront, "#4166a8", "#e5edfe"],
  phone: [Smartphone, "#216977", "#ddf4fb"],
  beauty: [Flower2, "#b14588", "#ffe3f4"],
  education: [GraduationCap, "#6744a6", "#ede6ff"],
  health: [HeartPulse, "#ba4134", "#ffe5da"],
  leisure: [Popcorn, "#915d17", "#fff0ca"],
  salary: [Banknote, "#147058", "#d5f3e6"],
  interest: [Landmark, "#4f6b2e", "#e8f3d9"],
  other_income: [HandCoins, "#9b6821", "#ffeed6"],
};
export function Badge({ code }: { code: string }) {
  const [Icon, color, background] = Object.hasOwn(icons, code)
    ? icons[code]
    : [CircleEllipsis, "#596561", "#edf0ee"];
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
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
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
      <section className="sheet" role="dialog" aria-modal aria-label={title}>
        <div className="row sheetHead">
          <h2>{title}</h2>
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
export function iconCode(name: string, type: Kind) {
  return (
    usual[type]?.find((c) => [c.name, ...(c.aliases || [])].includes(name))
      ?.code || "other"
  );
}
