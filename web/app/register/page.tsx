"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import Input from "@/components/Input";
import Icon from "@/components/Icon";

export default function RegisterPage() {
  const t = useTranslations("auth.register");
  const tc = useTranslations("auth");
  const [tenantName, setTenantName] = useState("");
  const [error, setError] = useState("");

  return (
    <div className="auth-screen">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="mx-auto w-16 h-16 bg-[hsl(var(--selected))] rounded-2xl flex items-center justify-center mb-4">
            <Icon name="wallet" size={32} className="text-primary" />
          </div>
          <h1 className="text-3xl font-bold text-foreground mb-2">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>

        <div className="card">
          <div className="card-content pt-8 space-y-6">
            {error && (
              <div className="bg-destructive/10 border border-destructive/20 rounded-md p-4 flex items-start space-x-3">
                <Icon name="alert-circle" size={20} className="text-destructive mt-0.5 flex-shrink-0" />
                <p className="text-sm text-destructive">{error}</p>
              </div>
            )}

            <details>
              <summary className="cursor-pointer text-sm text-muted-foreground">{t("tenantNameOptional")}</summary>
              <Input
                label={t("tenantName")}
                placeholder={t("tenantNamePlaceholder")}
                autoComplete="organization"
                value={tenantName}
                onChange={(e) => setTenantName(e.target.value)}
              />
            </details>
            <GoogleAuthButton tenantName={tenantName} onError={setError} />
          </div>
        </div>

        <div className="text-center mt-6">
          <p className="text-sm text-muted-foreground">
            {tc("alreadyHaveAccount")}{" "}
            <Link href="/login" className="text-primary hover:text-primary/80 font-medium">
              {tc("signInLink")}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
