"use client";
import Icon from "./Icon";
import {useLocale} from "next-intl";
import {useDisplayCurrency, DISPLAY_CURRENCIES} from "@/lib/display-currency";

export default function DisplayCurrencySelect() {
  const {currency, setCurrency} = useDisplayCurrency();
  const locale = useLocale();
  const label = locale.startsWith("ru") ? "Валюта отображения" : "Display currency";
  return (
    <div className="relative shrink-0">
      <select aria-label={label} title={label} value={currency}
        onChange={e => setCurrency(e.target.value)}
        className="h-9 w-[4.25rem] cursor-pointer appearance-none rounded-md pl-1 pr-6 text-[13px] font-semibold hover:bg-secondary"
      >{DISPLAY_CURRENCIES.map(code => <option key={code}>{code}</option>)}</select>
      <Icon name="chevron-down" size={16} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}
