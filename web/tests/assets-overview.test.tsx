import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DisplayCurrencySelect from "@/components/DisplayCurrencySelect";
import AssetsPage from "@/app/assets/page";
import { authStore } from "@/lib/auth/store";
import en from "@/i18n/en.json";

const { getOverview, listAccounts } = vi.hoisted(() => ({
  getOverview: vi.fn(),
  listAccounts: vi.fn(),
}));
vi.mock("@/app/providers", () => ({
  ClientsProvider: ({ children }: { children: React.ReactNode }) => children,
  useClients: () => ({ asset: { getOverview, listAccounts } }),
}));
vi.mock("@/lib/auth/store", () => ({
  authStore: { getTenant: vi.fn() },
  TENANT_CHANGED_EVENT: "tenant-changed",
  AUTH_CHANGED_EVENT: "auth-changed",
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, values: Record<string, string> = {}) => {
    const message = key.split(".").reduce((v: any, k) => v?.[k], en.assets) || key;
    return message.replace(/\{(\w+)\}/g, (placeholder: string, name: string) => values[name] ?? placeholder);
  },
  useLocale: () => "en-US",
}));
vi.mock("@/components/assets/AssetDialogs", () => ({ default: () => null }));
vi.mock("@/components", () => ({
  Protected: ({ children }: { children: React.ReactNode }) => children,
  Icon: () => null,
  Button: ({ children, onClick }: any) => (
    <button onClick={onClick}>{children}</button>
  ),
}));
const accounts = [
  {
    id: "usd",
    name: "Dollar account",
    kind: "bank",
    institution: "",
    archived: false,
    balances: [{ amount: { currencyCode: "USD", minorUnits: 10000n } }],
  },
  {
    id: "eur",
    name: "Euro cash",
    kind: "cash",
    institution: "",
    archived: false,
    balances: [{ amount: { currencyCode: "EUR", minorUnits: 10000n } }],
  },
];
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <DisplayCurrencySelect />
      <AssetsPage />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    clear: () => storage.clear(),
  });
  vi.mocked(authStore.getTenant).mockReturnValue("tenant-a");
  listAccounts.mockResolvedValue({ accounts });
  getOverview
    .mockReset()
    .mockImplementation(async ({ targetCurrencyCode }: any) =>
      targetCurrencyCode === "USD"
        ? {
            accounts,
            total: { currencyCode: "USD", minorUnits: 22500n },
            rates: [
              {
                fromCurrencyCode: "EUR",
                rateDecimal: "1.25",
                provider: "cbr",
                asOf: { seconds: 1735430400n },
              },
            ],
          }
        : {
            accounts,
            total: { currencyCode: "RUB", minorUnits: 2250000n },
            rates: [
              { fromCurrencyCode: "USD", rateDecimal: "100", provider: "cbr" },
              { fromCurrencyCode: "EUR", rateDecimal: "125", provider: "cbr" },
            ],
          },
    );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("savings display currency", () => {
  it("keeps historical points when every account is now archived", async () => {
    const currentDate = new Date(2026, 11, 9, 12);
    getOverview.mockImplementation(async ({ asOf }) => asOf ? {
      accounts: [accounts[0]],
      rates: [{ fromCurrencyCode: "USD", rateDecimal: "90" }],
    } : {
      accounts: [],
      rates: [],
      total: { currencyCode: "RUB", minorUnits: 0n },
      asOf: { seconds: BigInt(currentDate.getTime() / 1000) },
    });
    mount();
    const chart = await screen.findByRole("group", { name: "Savings over time" });
    expect(within(chart).getByRole("img", { name: /2026-11 · RUB\s9,000\.00/ })).toBeInTheDocument();
    expect(within(chart).getByRole("img", { name: /2026-12 · RUB\s0\.00 · Change -RUB\s9,000\.00/ })).toBeInTheDocument();
  });
  it("uses historical rates and leaves a gap when a month cannot be valued", async () => {
    const currentDate = new Date(2026, 11, 9, 12);
    const property = { ...accounts[0], id: "car", name: "Car", kind: "property" };
    const rate = (rateDecimal: string) => [{ fromCurrencyCode: "USD", rateDecimal }];
    getOverview.mockImplementation(async ({ asOf }) => {
      if (!asOf) return {
        accounts: [accounts[0], property],
        total: { currencyCode: "RUB", minorUnits: 2000000n },
        rates: rate("100"),
        asOf: { seconds: BigInt(currentDate.getTime() / 1000) },
      };
      const date = new Date(Number(asOf.seconds) * 1000);
      expect(date.getDate()).toBe(new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate());
      return {
        accounts: [accounts[0], property],
        rates: date.getMonth() === 9 ? [] : rate("90"),
      };
    });

    mount();
    const chart = await screen.findByRole("group", { name: "Savings over time" });
    const december = within(chart).getByRole("img", { name: /2026-12 · RUB\s20,000\.00/ });
    expect(december).toHaveAccessibleName(/Change RUB\s2,000\.00/);
    expect(within(chart).getByRole("img", { name: "2026-10 · No balance data" })).toBeInTheDocument();
    expect(within(chart).getByRole("img", { name: /^2026-11 · RUB\s18,000\.00$/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "Include property in the total" }));
    expect(december).toHaveAccessibleName(/RUB\s10,000\.00 · Change RUB\s1,000\.00/);
    expect(getOverview).toHaveBeenCalledTimes(13);
  });
  it("excludes property from the total without hiding it and remembers the choice", async () => {
    const property = {
      id: "car",
      name: "Car",
      kind: "property",
      institution: "",
      archived: false,
      balances: [{ amount: { currencyCode: "USD", minorUnits: 2500000n } }],
    };
    getOverview.mockResolvedValue({
      accounts: [...accounts, property],
      total: { currencyCode: "RUB", minorUnits: 252250000n },
      rates: [
        { fromCurrencyCode: "USD", rateDecimal: "100", provider: "cbr" },
        { fromCurrencyCode: "EUR", rateDecimal: "125", provider: "cbr" },
      ],
    });
    const view = mount();
    await screen.findByText("RUB 2,522,500.00");
    const toggle = screen.getByRole("checkbox", {
      name: "Include property in the total",
    });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(screen.getByText("RUB 22,500.00")).toBeInTheDocument();
    expect(screen.getByText("Total excluding property")).toBeInTheDocument();
    expect(screen.getByText("Car")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Property RUB\s2,500,000/ })).toBeInTheDocument();
    expect(screen.getByText("RUB 2,500,000.00")).toBeInTheDocument();
    expect(localStorage.getItem("assets:include-property:tenant-a")).toBe(
      "false",
    );
    view.unmount();
    mount();
    await screen.findByText("RUB 22,500.00");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText("RUB 2,522,500.00")).toBeInTheDocument();
  });
  it("does not mark the total partial for excluded property with a missing rate", async () => {
    const property = {
      ...accounts[1],
      id: "property-eur",
      kind: "property",
      name: "Apartment",
    };
    getOverview.mockResolvedValue({
      accounts: [accounts[0], property],
      total: { currencyCode: "RUB", minorUnits: 1000000n },
      rates: [{ fromCurrencyCode: "USD", rateDecimal: "100", provider: "cbr" }],
      incomplete: true,
      missingCurrencies: ["EUR"],
    });
    mount();
    await screen.findByText("Apartment");
    const total = within(screen.getByRole("region", { name: "Total assets" }));
    expect(total.getByText(/partial/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(total.queryByText(/partial/i)).not.toBeInTheDocument();
    expect(total.getByText("RUB 10,000.00")).toBeInTheDocument();
    expect(screen.getByText("Apartment")).toBeInTheDocument();
    expect(screen.getByText("€100.00")).toBeInTheDocument();
  });
  it("keeps the property's inclusion preference separate for each budget", async () => {
    localStorage.setItem("assets:include-property:tenant-b", "false");
    const view = mount();
    await screen.findByText("RUB 22,500.00");
    expect(screen.getByRole("checkbox")).toBeChecked();
    view.unmount();
    vi.mocked(authStore.getTenant).mockReturnValue("tenant-b");
    mount();
    await screen.findByText("RUB 22,500.00");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
  it("shows property in its own summary and permits filtering by property", async () => {
    const property = {
      id: "car",
      name: "Car",
      kind: "property",
      institution: "",
      archived: false,
      balances: [{ amount: { currencyCode: "USD", minorUnits: 2500000n } }],
    };
    getOverview.mockResolvedValue({
      accounts: [...accounts, property],
      total: { currencyCode: "RUB", minorUnits: 252250000n },
      rates: [
        { fromCurrencyCode: "USD", rateDecimal: "100", provider: "cbr" },
        { fromCurrencyCode: "EUR", rateDecimal: "125", provider: "cbr" },
      ],
    });
    mount();
    await screen.findByText("Car");
    expect(screen.getByRole("button", { name: /Property RUB\s2,500,000/ })).toBeInTheDocument();
    expect(screen.getByText("RUB 2,500,000.00")).toBeInTheDocument();
    expect(screen.getByText("Total assets")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Property RUB/ }));
    expect(screen.getByText("Car")).toBeInTheDocument();
    expect(screen.queryByText("Dollar account")).not.toBeInTheDocument();
  });
  it("converts total, types and account cards, retaining original balances and selection", async () => {
    const view = mount();
    expect(await screen.findByText("RUB 22,500.00")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Display currency"), {
      target: { value: "USD" },
    });
    expect(await screen.findByText("$225.00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cash \$125/ })).toBeInTheDocument();
    expect(screen.getByText("$125.00")).toBeInTheDocument();
    expect(screen.getByText("€100.00")).toBeInTheDocument();
    expect(screen.getAllByText("Original balances")).toHaveLength(2);
    expect(localStorage.getItem("budget:display-currency:tenant-a")).toBe(
      "USD",
    );
    expect(getOverview).toHaveBeenLastCalledWith({ targetCurrencyCode: "USD" });
    view.unmount();
    mount();
    await screen.findByText("$225.00");
    expect(screen.getByLabelText("Display currency")).toHaveValue("USD");
  });
  it("does not borrow another budget's selection", async () => {
    localStorage.setItem("assets:display-currency:tenant-b", "USD");
    mount();
    await screen.findByText("RUB 22,500.00");
    expect(screen.getByLabelText("Display currency")).toHaveValue("RUB");
  });
  it("marks unconvertible cards and the total as partial", async () => {
    getOverview.mockResolvedValue({
      accounts,
      total: { currencyCode: "RUB", minorUnits: 1000000n },
      rates: [{ fromCurrencyCode: "USD", rateDecimal: "100", provider: "cbr" }],
      incomplete: true,
      missingCurrencies: ["EUR"],
    });
    mount();
    await waitFor(() =>
      expect(screen.getAllByText(/partial/i).length).toBeGreaterThan(0),
    );
    expect(screen.getByText("€100.00")).toBeInTheDocument();
  });
});
