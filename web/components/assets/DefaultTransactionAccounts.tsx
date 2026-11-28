"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useClients } from "@/app/providers";
import { useTransactionAccounts } from "@/lib/transaction-accounts";
import { tenantRequestScope } from "@/lib/tenant-request-scope";

export default function DefaultTransactionAccounts() {
  const t = useTranslations("assets");
  const { asset } = useClients();
  const { query, queryKey, tenant, actor } = useTransactionAccounts();
  const qc = useQueryClient();
  const save = useMutation({
    mutationFn: async ({ currencyCode, accountId }: { currencyCode: string; accountId: string }) => {
      if (!tenant || !actor) throw new Error("Missing session");
      const scope = tenantRequestScope(tenant, undefined, actor);
      try {
        await scope.run(options => asset.setDefaultTransactionAccount({ currencyCode, accountId }, options));
      } finally {
        scope.dispose();
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey }),
  });
  const accounts = query.data?.accounts || [];
  const currencies = [...new Set(accounts.map(a => a.currencyCode))];
  return (
    <div className="mt-3 space-y-3">
      {(query.isError || save.isError) && <p role="alert">{t(query.isError ? "errors.load" : "defaultSaveError")}</p>}
      {query.isLoading && <p role="status">{t("loadingTransactionAccounts")}</p>}
      {query.isSuccess && !accounts.length && <p>{t("noEligibleAccounts")}</p>}
      {currencies.map(currency => {
        const options = accounts.filter(a => a.currencyCode === currency);
        return <label key={currency} className="flex items-center gap-3 text-sm">
          <span className="w-10 font-medium">{currency}</span>
          <select className="input max-w-sm" value={options.find(a => a.isDefault)?.accountId || ""}
            disabled={save.isPending} onChange={event => save.mutate({currencyCode: currency, accountId: event.target.value})}>
            <option value="">{t("withoutAccount")}</option>
            {options.map(a => <option key={a.accountId} value={a.accountId}>{a.name}</option>)}
          </select>
        </label>;
      })}
    </div>
  );
}
