import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClients } from "@/app/providers";
import { AUTH_CHANGED_EVENT, TENANT_CHANGED_EVENT, authStore } from "@/lib/auth/store";
import { tenantRequestScope } from "@/lib/tenant-request-scope";
import type { ListTransactionAccountsResponse } from "@/proto/budget/v1/asset_pb";

function subscribe(onChange: () => void) {
  const events = [AUTH_CHANGED_EVENT, TENANT_CHANGED_EVENT, "storage"];
  events.forEach(event => window.addEventListener(event, onChange));
  return () => events.forEach(event => window.removeEventListener(event, onChange));
}

export function useTransactionAccounts() {
  const { asset } = useClients();
  const tenant = useSyncExternalStore(subscribe, () => authStore.getTenant(), () => undefined);
  const actor = useSyncExternalStore(subscribe, () => authStore.getActor(), () => undefined);
  const queryKey = ["assets", "transaction-accounts", tenant, actor];
  const query = useQuery<ListTransactionAccountsResponse>({
    queryKey,
    enabled: !!tenant && !!actor,
    queryFn: async ({ signal }) => {
      const scope = tenantRequestScope(tenant!, signal, actor);
      try {
        return await scope.run<ListTransactionAccountsResponse>(options => asset.listTransactionAccounts({}, options));
      } finally {
        scope.dispose();
      }
    },
  });
  return { query, queryKey, tenant, actor };
}
