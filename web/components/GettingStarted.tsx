"use client";

import { ArrowRight, Check, ChartPie, Plus, Send, X } from "lucide-react";
import { useState, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useSession } from "@/lib/session";
import { useBudgetFeatures } from "./BudgetFeatures";
import dynamic from "next/dynamic";

const CreateTransactionDialog = dynamic(() => import("./CreateTransactionDialog"));
export const botURL = "https://t.me/PositroidBudgetBot";

export function FirstStep({ section, children }: {
  section: "journal" | "reports" | "payments" | "currencies" | "portfolio" | "telegram";
  children?: ReactNode;
}) {
  const t = useTranslations("welcome");
  return (
    <section className="first-step">
      <h2>{t(section)}</h2>
      <p>{t(section + "Hint")}</p>
      {children && <div className="mt-4 flex flex-wrap gap-3">{children}</div>}
    </section>
  );
}

export function TelegramHelp() {
  const t = useTranslations("welcome");
  return <FirstStep section="telegram">
    <a className="btn btn-outline btn-md" href={botURL} target="_blank" rel="noreferrer"><Send size={16} /> {t("openBot")}</a>
  </FirstStep>;
}

export default function GettingStarted() {
  const { tenant, actor } = useSession();
  const { active } = useBudgetFeatures();
  const t = useTranslations("welcome");
  const router = useRouter();
  const requested = useSearchParams().get("guide") === "1";
  const key = actor && tenant ? `budget:guide:${actor}:${tenant}` : "";
  const [visible, setVisible] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!key || !active) return;
    let show = active.hasTransactions === false;
    try {
      const preference = localStorage.getItem(key);
      if (preference) show = preference === "open";
      else if (show) localStorage.setItem(key, "open");
    } catch { /* Opening the guide manually still works without storage. */ }
    setVisible(show ? key : "");
  }, [key, active]);
  if (!requested && (!key || visible !== key)) return null;

  function dismiss() {
    if (key) {
      try { localStorage.setItem(key, "closed"); } catch { /* Keep in memory. */ }
    }
    setVisible("");
    if (requested) router.replace("/", { scroll: false });
  }
  return (
    <section className="start-guide" aria-label={t("guide")}>
      <div className="flex items-center justify-between gap-3">
        <h2>{t("welcome")}</h2>
        <button type="button" className="inline-flex items-center gap-1 p-1 text-sm text-muted-foreground" onClick={dismiss}>
          {t("hide")} <X size={15}/>
        </button>
      </div>
      <ol>
        <li>
          {active?.hasTransactions ? <Check /> : <Plus />}
          <h3>1. {t("record")}</h3>
          <p>{t("recordHint")}</p>
          <button type="button" onClick={() => setCreating(true)}>{t("add")} <ArrowRight size={15} /></button>
        </li>
        <li>
          <ChartPie />
          <h3>2. {t("reports")}</h3>
          <p>{t("reportsHint")}</p>
          <Link href="/reports">{t("seeReport")} <ArrowRight size={15} /></Link>
        </li>
        <li>
          <Send />
          <h3>3. {t("telegram")}</h3>
          <p>{t("telegramHint")}</p>
          <a href={botURL} target="_blank" rel="noreferrer">{t("openBot")} <ArrowRight size={15} /></a>
        </li>
      </ol>
      {creating && <CreateTransactionDialog key={tenant} onClose={() => setCreating(false)} />}
    </section>
  );
}
