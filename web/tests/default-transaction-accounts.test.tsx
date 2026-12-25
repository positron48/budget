import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import NewTransactionForm from "@/app/transactions/NewTransactionForm";
import DefaultTransactionAccounts from "@/components/assets/DefaultTransactionAccounts";
import en from "@/i18n/en.json";

vi.unmock("react-hook-form");
vi.unmock("next-intl");
vi.mock("@/lib/auth/store", () => ({
  authStore: {getAccess: () => "token", getTenant: () => "budget", getActor: () => "member"},
  AUTH_CHANGED_EVENT: "auth", TENANT_CHANGED_EVENT: "tenant",
}));

const clients = vi.hoisted(() => ({
  asset: { listTransactionAccounts: vi.fn(), setDefaultTransactionAccount: vi.fn() },
  category: { listCategories: vi.fn() },
  transaction: { createTransaction: vi.fn() },
}));
vi.mock("@/app/providers", () => ({ useClients: () => clients }));
vi.mock("@/components", () => ({
  Icon: () => null,
  CategorySingleInput: ({onChange}: {onChange: (id: string) => void}) =>
    <button type="button" onClick={() => onChange("food")}>Food</button>,
}));

function mount(child: React.ReactNode) {
  clients.asset.listTransactionAccounts.mockResolvedValue({accounts: [
    {currencyCode:"EUR",accountId:"santander",name:"Santander",isDefault:true},
    {currencyCode:"EUR",accountId:"cash",name:"Wallet",isDefault:false},
    {currencyCode:"USD",accountId:"bakai",name:"Bakai",isDefault:true},
  ]});
  clients.category.listCategories.mockResolvedValue({categories:[{id:"food",code:"food"}]});
  return render(<NextIntlClientProvider locale="en" messages={en}>
    <QueryClientProvider client={new QueryClient()}>{child}</QueryClientProvider>
  </NextIntlClientProvider>);
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("sets and clears a personal default for just the selected currency", async () => {
  mount(<DefaultTransactionAccounts />);
  const euro = await screen.findByRole("combobox",{name:"EUR"});
  expect(euro).toHaveValue("santander");
  fireEvent.change(euro,{target:{value:"cash"}});
  await waitFor(() => expect(clients.asset.setDefaultTransactionAccount).toHaveBeenCalledWith(
    {currencyCode:"EUR",accountId:"cash"}, expect.objectContaining({signal:expect.anything()})));
  await waitFor(() => expect(euro).toBeEnabled());
  fireEvent.change(euro,{target:{value:""}});
  await waitFor(() => expect(clients.asset.setDefaultTransactionAccount).toHaveBeenLastCalledWith(
    {currencyCode:"EUR",accountId:""}, expect.anything()));
});

it("uses the original currency, accepts a one-off override and preserves explicit no-account", async () => {
  const {container} = mount(<NewTransactionForm onClose={() => {}} onSaved={() => {}} initialCurrency="EUR" />);
  const selector = await screen.findByRole("combobox",{name:/Account for this transaction/});
  await screen.findByRole("option",{name:"Default · Santander"});
  expect(selector).toHaveValue("auto");
  const currency = screen.getByRole("combobox",{name:en.transactions.currency});
  fireEvent.change(selector,{target:{value:"cash"}});
  fireEvent.change(currency,{target:{value:"USD"}});
  expect(within(selector).getByRole("option",{name:"Default · Bakai"})).toBeInTheDocument();
  expect(selector).toHaveValue("auto");
  fireEvent.change(container.querySelector('input[inputmode="decimal"]')!,{target:{value:"15"}});
  fireEvent.click(await screen.findByText("Food"));
  const form = container.querySelector("form")!;
  fireEvent.submit(form);
  await waitFor(() => expect(clients.transaction.createTransaction).toHaveBeenCalledWith(expect.objectContaining({
    useDefaultAssetAccount:true, amount:{currencyCode:"USD",minorUnits:1500n}
  })));
  fireEvent.change(selector,{target:{value:""}});
  fireEvent.submit(form);
  await waitFor(() => expect(clients.transaction.createTransaction).toHaveBeenCalledTimes(2));
  const explicit = clients.transaction.createTransaction.mock.calls[1][0];
  expect(explicit.assetAccountId).toBe("");
  expect(explicit.useDefaultAssetAccount).toBeUndefined();
});
