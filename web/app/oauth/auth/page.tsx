"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle, Send } from "lucide-react";
import { useClients } from "@/app/providers";
import { useSession } from "@/lib/session";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import { botURL } from "@/components/GettingStarted";
import { authStore } from "@/lib/auth/store";

type Recipient = { telegramId: string; username: string };
type Grant = { token: string; code: string };

async function send(key: string, grant?: Grant) {
  const response = await fetch("/api/telegram/link", {
    method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, ...grant }),
  });
  if (!response.ok) throw new Error(response.status === 410 ? "expired" : "unavailable");
  return response;
}

export default function OAuthAuthPage() {
  const [key, setKey] = useState<string>();
  useEffect(() => {
    const readKey = () => setKey(window.location.hash.slice(1));
    readKey();
    window.addEventListener("hashchange", readKey);
    return () => window.removeEventListener("hashchange", readKey);
  }, []);
  return (
    <div className="auth-screen">
      <TelegramLink key={key} ticket={key} />
    </div>
  );
}

function TelegramLink({ ticket }: { ticket?: string }) {
  const { authorized, actor } = useSession();
  const { user, oauth } = useClients();
  const t = useTranslations("welcome");
  const [error, setError] = useState("");
  const [loginError, setLoginError] = useState("");
  const [step, setStep] = useState<"preview" | "connecting" | "done">("preview");
  const busy = useRef(false);
  const valid = !!ticket && /^[\w-]{43}$/.test(ticket);
  const options = { retry: false, refetchOnWindowFocus: false, staleTime: Infinity, gcTime: 0 };
  const target = useQuery<Recipient>({
    ...options, queryKey: ["telegram-link", ticket], enabled: valid,
    queryFn: async () => (await send(ticket!)).json(),
  });
  async function getOwner(): Promise<{ id: string; email: string }> {
    const { user: me } = await user.getMe({});
    if (!me?.id || !me.email || me.id !== authStore.getActor()) throw new Error("unavailable");
    return me;
  }
  const owner = useQuery({
    ...options, queryKey: ["telegram-owner", actor], queryFn: getOwner,
    enabled: authorized && !!target.data && step === "preview",
  });

  // Opening a forwarded link must never give its sender access to an existing session.
  // Only an explicit confirmation or a sign-in on this screen can issue the grant.
  async function connect(account?: { id: string; email: string }) {
    if (busy.current || !ticket || !target.data || window.location.hash.slice(1) !== ticket) return;
    busy.current = true;
    setStep("connecting");
    try {
      const me = account ?? await getOwner();
      if (me.id !== authStore.getActor()) throw new Error("unavailable");
      const { authToken } = await oauth.generateAuthLink({ email: me.email, telegramUserId: target.data.telegramId });
      const { verificationCode } = await oauth.getVerificationCode({ authToken });
      if (me.id !== authStore.getActor()) throw new Error("unavailable");
      const result = await send(ticket, { token: authToken, code: verificationCode });
      if (result.status !== 204) throw new Error("unavailable");
      setStep("done");
    } catch (e) {
      setError(e instanceof Error && e.message === "expired" ? "expired" : "unavailable");
      setStep("preview");
    }
  }

  const expired = (ticket !== undefined && !valid) || target.error?.message === "expired";
  const failure = expired ? "expired" : error || (target.isError || (authorized && owner.isError) ? "unavailable" : "");
  const done = step === "done";
  return (
    <section className="card w-full max-w-md space-y-5 p-7 text-center">
      {done ? <CheckCircle className="mx-auto text-primary" /> : <Send className="mx-auto text-primary" />}
      <h1>{t(done ? "connected" : "telegram")}</h1>
      {done || failure ? (
        <>
          {done ? <p>{t("tryBot")}</p> : <p role="alert">{t(failure)}</p>}
          <a className="btn btn-primary btn-md" href={botURL}>{t("openBot")}</a>
        </>
      ) : step === "connecting" ? <p role="status">{t("connecting")}</p>
        : !target.data || (authorized && !owner.data) ? <p role="status">{t("checking")}</p> : (
          <>
            <div className="space-y-1 break-words rounded-xl bg-secondary p-4">
              {target.data.username && <strong className="block">@{target.data.username}</strong>}
              <span className="font-mono text-sm">Telegram ID {target.data.telegramId}</span>
            </div>
            <p>{t("private")}</p>
            {authorized && owner.data ? (
              <>
                <p className="break-words">{owner.data.email}</p>
                <button type="button" className="btn btn-primary btn-md w-full" onClick={() => connect(owner.data)}>{t("connect")}</button>
                <button type="button" className="text-sm underline" onClick={() => authStore.clear()}>{t("switch")}</button>
              </>
            ) : (
              <>
                <p>{t("authorize")}</p>
                <GoogleAuthButton stayOnPage onError={setLoginError} onSuccess={() => void connect()} />
                {loginError && <p role="alert">{loginError}</p>}
              </>
            )}
          </>
        )}
      <div><Link href="/" className="text-sm text-primary">{t("back")}</Link></div>
    </section>
  );
}
