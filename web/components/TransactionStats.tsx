import { amountMask, useAmountVisibility, useMoneyFormatter } from "@/components/AmountVisibility";
import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatCurrency } from "@/lib/utils";
import { journalHref, type JournalPeriod } from "@/lib/transaction-period";

interface TransactionStatsProps {
  totalIncome: number;
  totalExpenses: number;
  currencyCode: string;
  period?: string;
  journal?: JournalPeriod;
  netLabel?: string;
}

export default function TransactionStats({
  totalIncome,
  totalExpenses,
  currencyCode,
  period,
  journal,
  netLabel,
}: TransactionStatsProps) {
  const { hidden } = useAmountVisibility();
  const displayMoney = useMoneyFormatter(formatCurrency);
  const t = useTranslations("transactions");
  const home = useTranslations("home");
  const net = totalIncome - totalExpenses;
  const spent = totalIncome > 0 ? Math.round((totalExpenses / totalIncome) * 100) : null;
  const netPercent = spent === null ? null : 100 - spent;
  const over = totalIncome > 0 && net < 0;
  const fill = over ? 100 * totalIncome / totalExpenses : Math.max(0, spent ?? 0);
  const metrics = [
    { type: undefined, label: netLabel ?? t("netIncome"), amount: net },
    { type: "income", label: home("income"), amount: totalIncome },
    { type: "expense", label: home("expenses"), amount: totalExpenses },
  ] as const;
  return (
    <section className="card balance-panel">
      {metrics.map(({ type, label, amount }) => {
        const value = hidden
          ? type === undefined && netPercent !== null
            ? `${netPercent > 0 ? "+" : ""}${netPercent}%`
            : amountMask
          : (type === undefined && amount > 0 ? "+" : "") + formatCurrency(amount, currencyCode);
        return (
          <div className="balance-metric" key={type ?? "net"}>
            <div className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
              {type === "income" && <ArrowDownLeft size={16} className="text-[hsl(var(--positive))]" />}
              {type === "expense" && <ArrowUpRight size={16} className="text-[hsl(var(--negative))]" />}
              {label}
            </div>
            <div className={`money ${value === amountMask ? "masked" : !type ? (net < 0 ? "text-[hsl(var(--negative))]" : "text-primary") : ""}`}>
              {journal ? <Link href={journalHref(journal, type)}>{value}</Link> : value}
            </div>
          </div>
        );
      })}
      {(spent !== null || period) && (
        <div className="balance-ratio">
          {period && (
            <span>
              {net >= 0 ? t("profit") : t("loss")} {period}{" "}
              {!hidden && spent !== null && (
                <b>
                  {net >= 0 ? "+" : "-"}
                  {Math.round(Math.abs((net / totalIncome) * 100))}%
                </b>
              )}
            </span>
          )}
          {spent !== null && (
            <>
              <div className={over ? "balance-meter over" : "balance-meter"} aria-hidden="true">
                <div style={{ "--fill": fill + "%" } as CSSProperties} />
              </div>
              <span>
                {home("spent")} <b>{spent}%</b> {home("ofIncome")}
              </span>
            </>
          )}
        </div>
      )}
      {over && (
        <div className="balance-key">
          <span>{t("covered")} <b>{displayMoney(totalIncome, currencyCode)}</b></span>
          <span>{t("excess")} <b>{displayMoney(-net, currencyCode)}</b></span>
        </div>
      )}
    </section>
  );
}
