import { useSession } from "./session";
import { useQuery } from "@tanstack/react-query";
import { useClients } from "@/app/providers";
import { tenantRequestScope } from "@/lib/tenant-request-scope";
import type { ListTransactionAccountsResponse } from "@/proto/budget/v1/asset_pb";

export function useTransactionAccounts() {
  const { asset } = useClients();
  const { tenant, actor } = useSession();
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
