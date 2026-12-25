"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, ArrowRightLeft, CalendarDays, ChartNoAxesCombined, Expand, Play, ReceiptText, Send, Users, Wallet, X } from "lucide-react";
import { botURL } from "./GettingStarted";
import FeedbackButton from "./FeedbackButton";
import "./landing.css";

const screens = ["overview", "journal", "report", "assets"] as const;
const features = [
  ["split", ReceiptText], ["dues", CalendarDays], ["compare", ChartNoAxesCombined],
  ["balances", Wallet], ["convert", ArrowRightLeft], ["family", Users],
] as const;

export default function Landing() {
  const t = useTranslations("welcome");
  const locale = useLocale();
  const [screen, setScreen] = useState<typeof screens[number]>("overview");
  const [media, setMedia] = useState<"image" | "video">();
  const modal = useRef<HTMLDialogElement>(null);
  const image = `/tour/${locale}-${screen}.webp`;
  function open(type: "image" | "video") {
    setMedia(type);
    modal.current?.showModal();
  }
  const register = <Link prefetch={false} href="/register" className="tour-cta">{t("register")} <ArrowRight size={18}/></Link>;
  return (
    <div className="tour">
      <section className="tour-hero">
        <div className="tour-copy">
          <div className="tour-tag">{t("tag")}</div>
          <h1>{t("headline")} <span>{t("highlight")}</span></h1>
          <p>{t("intro")}</p>
          <div className="tour-actions">
            {register}
            <button type="button" onClick={() => open("video")}><Play size={16} fill="currentColor"/>{t("watch")} <small>0:30</small></button>
          </div>
        </div>
        <div className="tour-gallery">
          <button type="button" className="tour-screen" onClick={() => open("image")} aria-label={t("preview")}>
            <Image priority unoptimized src={image} alt={t(screen+"Text")} width={1360} height={876} />
            <span><Expand size={18}/></span>
          </button>
          <div className="tour-tabs" role="group" aria-label={t("example")}>
            {screens.map(id => <button key={id} type="button" aria-pressed={screen === id} onClick={() => setScreen(id)}>{t(id)}</button>)}
          </div>
          <p aria-live="polite">{t(screen+"Text")}</p>
        </div>
      </section>
      <section className="tour-benefits">
        <h2>{t("featureTitle")}</h2>
        <p>{t("featureIntro")}</p>
        <div>
          {features.map(([id, Symbol]) => <article key={id}>
            <Symbol size={23} strokeWidth={1.7}/>
            <h3>{t(id)}</h3>
            <p>{t(id+"Text")}</p>
          </article>)}
        </div>
      </section>
      <section className="tour-telegram">
        <div>
          <h2>{t("chat")}</h2>
          <p>{t("chatText")}</p>
          <a target="_blank" rel="noreferrer" href={botURL}><Send size={17} /> @PositroidBudgetBot</a>
        </div>
        <div className="tour-chat">
          <p>{t("coffee")}</p>
          <p><strong>{t("saved")}</strong><br/>{t("cafe")}</p>
        </div>
      </section>
      <footer><div><strong>Budget</strong><FeedbackButton /></div>{register}</footer>
      <dialog ref={modal} className="tour-dialog" aria-label={media === "video" ? t("watch") : t("example")}
        onClick={event => { if (event.target === event.currentTarget) modal.current?.close(); }}
        onClose={() => setMedia(undefined)}>
        <button type="button" aria-label={t("close")} onClick={() => modal.current?.close()}><X size={20}/></button>
        {media === "image" && <div><Image unoptimized src={image} alt={t(screen+"Text")} width={1360} height={876} /></div>}
        {media === "video" && <video controls playsInline autoPlay src={`/tour/budget-${locale}.mp4`} aria-label={t("watch")} />}
      </dialog>
    </div>
  );
}
