"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { LoaderCircle, MessageSquareText, RefreshCw, Square, Volume2 } from "lucide-react";
import Button from "./Button";
import Modal from "./Modal";
import { useToast } from "./Toast";

const endpoint = "/api/telegram/feedback";
type Challenge = { id: string; image: string; audio: string };

export default function FeedbackButton({ onOpen }: { onOpen?: () => void }) {
  const t = useTranslations("feedback");
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="feedback-button" aria-haspopup="dialog"
      onClick={() => { onOpen?.(); setOpen(true); }}>
      <MessageSquareText size={17} />{t("title")}
    </button>
    {open && <FeedbackDialog onClose={() => setOpen(false)} />}
  </>;
}

function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("feedback");
  const common = useTranslations("common");
  const locale = useLocale();
  const toast = useToast();
  const formId = useId();
  const [message, setMessage] = useState("");
  const [answer, setAnswer] = useState("");
  const [challenge, setChallenge] = useState<Challenge>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint + "?lang=" + locale, {
          cache: "no-store", credentials: "omit", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        if (!response.ok) {
          setError(response.status === 429 ? "limit" : "unavailable");
          return;
        }
        setChallenge(await response.json());
      } catch {
        if (!controller.signal.aborted) setError("unavailable");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, locale]);

  function refresh(reason = "") {
    audio.current?.pause();
    setPlaying(false);
    setError(reason);
    setChallenge(undefined);
    setAnswer("");
    setLoading(true);
    setRevision(n => n + 1);
  }

  function listen() {
    const player = audio.current;
    if (!player) return;
    if (playing) player.pause();
    else {
      player.currentTime = 0;
      void player.play().catch(() => setPlaying(false));
    }
  }

  const ready = !!challenge && !!message.trim() && answer.length === 5 && !sending;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || !challenge) return;
    audio.current?.pause();
    setSending(true);
    setError("");
    try {
      const result = await fetch(endpoint, {
        method: "POST", credentials: "omit", signal: AbortSignal.timeout(15000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: challenge.id, answer, message: message.trim() }),
      });
      if (result.status === 204) {
        toast.success(t("sent"));
        onClose();
        return;
      }
      refresh(result.status === 422 ? "wrong" : result.status === 429 ? "limit" : "failed");
    } catch {
      refresh("failed");
    } finally {
      setSending(false);
    }
  }

  function close() {
    if (sending) return;
    audio.current?.pause();
    onClose();
  }

  const listenLabel = t(playing ? "stop" : "listen");
  return <Modal open title={t("title")} maxWidthClass="max-w-md" onClose={close}
    footer={<>
      <Button variant="ghost" disabled={sending} onClick={close}>{common("cancel")}</Button>
      <Button form={formId} type="submit" disabled={!ready} loading={sending}>{t("send")}</Button>
    </>}>
    <form id={formId} onSubmit={submit} className="grid gap-4 py-1">
      <p className="text-sm text-muted-foreground">{t("hint")}</p>
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <label htmlFor={formId + "-message"} className="font-medium">{t("message")}</label>
          <span className="text-xs tabular-nums text-muted-foreground">{message.length} / 2000</span>
        </div>
        <textarea id={formId + "-message"} className="input min-h-32 resize-y" placeholder={t("placeholder")}
          required maxLength={2000} value={message} disabled={sending} onChange={e => setMessage(e.target.value)} />
      </div>
      <div>
        <label htmlFor={formId + "-code"} className="font-medium">{t("code")}</label>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            {challenge ? <>
              <Image unoptimized src={"data:image/png;base64," + challenge.image} className="rounded-md bg-white"
                alt={t("image")} width={174} height={72} />
              <audio ref={audio} src={"data:audio/wav;base64," + challenge.audio} preload="none"
                onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
            </> : <div className="grid h-[72px] w-[174px] place-items-center rounded-md bg-secondary">
              {loading && <LoaderCircle className="animate-spin" size={18} />}
            </div>}
            <Button type="button" variant="ghost" className="w-9" aria-label={t("refresh")} title={t("refresh")}
              disabled={loading || sending} onClick={() => refresh()}><RefreshCw size={17} className="shrink-0" /></Button>
            <Button type="button" variant="ghost" className="w-9" aria-label={listenLabel} title={listenLabel}
              disabled={!challenge || sending} onClick={listen}>
              {playing ? <Square size={15} className="shrink-0"/> : <Volume2 size={18} className="shrink-0"/>}
            </Button>
          </div>
          <input id={formId + "-code"} className="input flex-1 basis-28 text-center font-mono tracking-[.25em]"
            placeholder="•••••" inputMode="numeric" autoComplete="off" maxLength={5} required
            disabled={!challenge || sending} value={answer} onChange={e => setAnswer(e.target.value.replace(/\D/g, ""))} />
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{t(error)}</p>}
      </div>
    </form>
  </Modal>;
}
