"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { useLocale } from "next-intl";

export const amountMask = "••••";
const Visibility = createContext({ locale: "en", hidden: false, toggle: () => {} });

export function AmountVisibility({ initialHidden, children }: { initialHidden: boolean; children: ReactNode }) {
  const locale = useLocale();
  const [hidden, setHidden] = useState(initialHidden);
  function toggle() {
    document.cookie = `budget_hide_amounts=${hidden ? 0 : 1}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setHidden(!hidden);
  }
  return <Visibility.Provider value={{ locale, hidden, toggle }}>{children}</Visibility.Provider>;
}

export function useAmountVisibility() {
  return useContext(Visibility);
}

export function useMoneyFormatter<Args extends unknown[]>(format: (...args: Args) => string) {
  return useAmountVisibility().hidden ? masked : format;
}

function masked() {
  return amountMask;
}

// Keep one denominator for all series, including negative values and deltas.
export function useRelativeScale(peak: number, monetary = true) {
  const { hidden, locale } = useAmountVisibility();
  if (!hidden || !monetary) return null;
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 });
  return {
    label: locale === "ru" ? "100% = максимум по модулю" : "100% = largest absolute value",
    format: (value: number) => peak > 0 ? percent.format(value / peak) : amountMask,
  };
}
