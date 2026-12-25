"use client";

import { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { useClients } from "@/app/providers";
import { useSession } from "@/lib/session";
import { useDisplayCurrency } from "@/lib/display-currency";
import { useInvestmentAccess } from "@/lib/investment-access";
import type { TenantMembership } from "@/proto/budget/v1/tenant_pb";

type Features = {
  memberships: TenantMembership[];
  active?: TenantMembership;
  multipleCurrencies: boolean;
  canInvest: boolean;
  hasPortfolio: boolean;
};

const FeaturesContext = createContext<Features>({
  memberships: [], multipleCurrencies: true, canInvest: false, hasPortfolio: false,
});

export const useBudgetFeatures = () => useContext(FeaturesContext);

export function BudgetFeatures({ investmentsEnabled, children }: { investmentsEnabled: boolean; children: React.ReactNode }) {
  const { tenant } = useClients();
  const session = useSession();
  const { currency } = useDisplayCurrency();
  const access = useInvestmentAccess(investmentsEnabled && session.authorized);
  const { data } = useQuery<{ memberships: TenantMembership[] }>({
    queryKey: ["tenants", session.authorized, session.actor],
    enabled: session.authorized,
    queryFn: () => tenant.listMyTenants({}),
    retry: false,
  });
  const memberships = data?.memberships ?? [];
  const active = memberships.find(m => m.tenant?.id === session.tenant);
  // A missing hint on an older backend must not hide existing functionality.
  const multipleCurrencies = currency !== "RUB" || active?.usesForeignCurrency === true ||
    (!!data && active?.usesForeignCurrency === undefined);
  return (
    <FeaturesContext.Provider value={{
      memberships, active, multipleCurrencies, canInvest: access.isSuccess, hasPortfolio: !!access.data,
    }}>
      {children}
    </FeaturesContext.Provider>
  );
}
