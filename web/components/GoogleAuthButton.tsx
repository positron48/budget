"use client";

import { useClients } from "@/app/providers";
import { authStore } from "@/lib/auth/store";
import { normalizeApiErrorMessage } from "@/lib/api/errors";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";

declare global {
  interface Window {
    google?: any;
  }
}

type Props = {
  stayOnPage?: boolean;
  tenantName?: string;
  onSuccess?: () => void;
  onError?: (message: string) => void;
};

export default function GoogleAuthButton({ stayOnPage, tenantName, onError, onSuccess }: Props) {
  const locale = useLocale();
  const t = useTranslations("auth");
  const { auth } = useClients();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

  const handleCredential = async (credential: string) => {
    setLoading(true);
    onError?.("");
    try {
      const response = await auth.googleAuth({
        idToken: credential,
        locale,
        tenantName: tenantName ?? "",
      } as any);
      const tokens = response.tokens;
      if (!tokens?.accessToken || !tokens?.refreshToken) {
        throw new Error(t("loginError"));
      }
      const defaultMembership = response.memberships?.find((m: any) => m.isDefault) ?? response.memberships?.[0];
      authStore.set({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tenantId: defaultMembership?.tenant?.id ?? response.tenant?.id ?? "",
      });
      onSuccess?.();
      if (!stayOnPage) router.replace("/");
    } catch (e: any) {
      onError?.(normalizeApiErrorMessage(e, t("loginError")));
    } finally {
      setLoading(false);
    }
  };

  // Keep the latest optional budget name without recreating Google's iframe on every keystroke.
  const submit = useRef(handleCredential);
  useEffect(() => { submit.current = handleCredential; });

  useEffect(() => {
    const target = container.current;
    if (!clientId || !target) return;
    let active = true;
    const render = () => {
      if (!active) return;
      const sdk = window.google?.accounts?.id;
      if (!sdk) return setUnavailable(true);
      sdk.initialize({
        client_id: clientId,
        callback: (response: { credential?: string }) => {
          if (!active) return;
          if (response.credential) void submit.current(response.credential);
          else onError?.(t("loginError"));
        },
      });
      sdk.renderButton(target, {
        type: "standard", text: "continue_with", size: "large", locale,
        width: Math.min(400, target.clientWidth),
      });
    };
    const script = document.createElement("script");
    if (window.google?.accounts?.id) render();
    else {
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.onload = render;
      script.onerror = () => { if (active) setUnavailable(true); };
      document.head.appendChild(script);
    }
    return () => {
      active = false;
      script.remove();
      target.replaceChildren();
    };
  }, [attempt, clientId, locale, onError, t]);

  if (!clientId) return <p role="alert">{t("googleConfigError")}</p>;
  return (
    <div className="text-center" aria-busy={loading}>
      <div ref={container} className={loading || unavailable ? "hidden" : "flex min-h-10 justify-center"} />
      {loading && <p role="status">{t("signingIn")}</p>}
      {unavailable && <>
        <p role="alert" className="mb-2 text-sm">{t("googleUnavailable")}</p>
        <button type="button" className="btn btn-outline btn-md" onClick={() => {
          setUnavailable(false);
          setAttempt(n => n + 1);
        }}>{t("continueWithGoogle")}</button>
      </>}
    </div>
  );
}
