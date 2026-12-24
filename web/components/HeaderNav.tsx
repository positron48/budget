"use client";

import { useInvestmentAccess } from "@/lib/investment-access";
import { useAmountVisibility } from "./AmountVisibility";
import DisplayCurrencySelect from "@/components/DisplayCurrencySelect";
import {
  ArrowLeftRight,
  Banknote,
  Eye,
  EyeOff,
  CalendarDays,
  ChartNoAxesCombined,
  ChartPie,
  LayoutDashboard,
  Repeat,
  Settings2,
  Shapes,
  Users,
  Wallet,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { authStore, AUTH_CHANGED_EVENT, TENANT_CHANGED_EVENT } from "@/lib/auth/store";
import { useLocale, useTranslations } from "next-intl";
import { useState, useEffect, useMemo, useRef } from "react";
import { Icon, Button, ThemeToggle } from "@/components";
import { useClients } from "@/app/providers";
import { useQuery, useQueryClient } from "@tanstack/react-query";

const CreateTransactionDialog = dynamic(() => import("./CreateTransactionDialog"));

export default function HeaderNav({ investmentsEnabled = false }: { investmentsEnabled?: boolean }) {
  const investmentAccess = useInvestmentAccess(investmentsEnabled);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations("nav");
  const { hidden, toggle } = useAmountVisibility();
  const visibilityLabel = t(hidden ? "showAmounts" : "hideAmounts");
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const currentLocale = useLocale();
  const home = useTranslations("home");
  const [creating, setCreating] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [isAccountOpen, setIsAccountOpen] = useState<boolean>(false);
  const [mounted, setMounted] = useState<boolean>(false);
  const navigationRef = useRef<HTMLElement | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const { tenant } = useClients();
  const qc = useQueryClient();
  const [isAuthorized, setIsAuthorized] = useState<boolean>(Boolean(authStore.getAccess()));
  const [currentTenantId, setCurrentTenantId] = useState<string | undefined>(authStore.getTenant());

  useEffect(() => {
    const onAuth = () => setIsAuthorized(Boolean(authStore.getAccess()));
    const onTenant = () => setCurrentTenantId(authStore.getTenant());
    if (typeof window !== "undefined") {
      window.addEventListener(AUTH_CHANGED_EVENT, onAuth);
      window.addEventListener(TENANT_CHANGED_EVENT, onTenant);
    }
    setMounted(true);
    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener(AUTH_CHANGED_EVENT, onAuth);
        window.removeEventListener(TENANT_CHANGED_EVENT, onTenant);
      }
    };
  }, []);

  useEffect(() => {
    const wide = window.matchMedia("(min-width: 960px)");
    const close = () => setIsMenuOpen(false);
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);

  useEffect(() => {
    if (!isMenuOpen) return;
    navigationRef.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = before;
    };
  }, [isMenuOpen]);

  // Close account menu on outside click or Escape
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      navigationRef.current?.querySelectorAll("details[open]").forEach((menu) => {
        if (e.target instanceof Node && !menu.contains(e.target)) menu.removeAttribute("open");
      });
      if (!isAccountOpen) return;
      const node = accountRef.current;
      if (node && e.target instanceof Node && !node.contains(e.target)) {
        setIsAccountOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsAccountOpen(false);
        if (isMenuOpen) {
          setIsMenuOpen(false);
          menuButton.current?.focus();
        }
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isAccountOpen, isMenuOpen]);

  // Close menu on route changes
  useEffect(() => {
    setIsAccountOpen(false);
    setIsMenuOpen(false);
    setCreating(false);
  }, [pathname, currentTenantId]);

  const onLogout = () => {
    authStore.clear();
    qc.clear();
    router.replace("/login");
  };

  const onLocale = async (loc: string) => {
    try {
      await fetch("/api/locale", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale: loc }),
      });
    } catch {
      // Ignore locale change errors
    }

    // Re-render server components (layout reloads messages) without a full reload.
    router.refresh();
  };

  const isActive = (path: string) => {
    return pathname === path || pathname.startsWith(path + "/");
  };

  const investmentLinks = [
    ["/investments", "overview", "portfolio", "pie-chart"],
    ["/investments/analytics", "", "growth", "trending-up"],
    ["/investments", "trades", "trades", "fx"],
    ["/investments", "payments", "payments", "coins"],
    ["/investments/calendar", "", "calendar", "calendar"],
    ["/investments/instruments", "", "findSecurity", "search"],
    ["/investments/groups", "", "securityGroups", "layers"],
    ["/investments/accounts", "", "investmentAccounts", "wallet"],
    ["/investments/import", "", "import", "upload"],
  ].map(([route, view, label, icon]) => {
    const params = new URLSearchParams(pathname.startsWith("/investments") ? searchParams.toString() : "");
    params.delete("fx");
    params.delete("page");
    params.delete("view");
    if (view && view !== "overview") params.set("view", view);
    return {
      href: route + (params.size ? "?" + params.toString() : ""),
      label: t(label),
      icon,
      active:
        route === "/investments"
          ? pathname === route && (searchParams.get("view") || "overview") === view
          : isActive(route),
    };
  });
  const budget = [
    ["/", t("overview"), LayoutDashboard],
    ["/transactions", t("journal"), ArrowLeftRight],
    ["/payments", t("dues"), CalendarDays],
    ["/reports", t("reports"), ChartPie],
    ["/categories", t("categories"), Shapes],
  ] as const;
  const capital = [
    ["/assets", t("assets"), Wallet],
    ["/currency-exchanges", t("currencyExchanges"), Repeat],
    ["/fx", t("fx"), Banknote],
  ] as const;
  const links = (items: typeof budget | typeof capital) =>
    items.map(([path, label, Symbol]) => (
      <Link
        key={path}
        href={path}
        aria-current={isActive(path) ? "page" : undefined}
        onClick={() => setIsMenuOpen(false)}
      >
        <Symbol size={17} />
        {label}
      </Link>
    ));

  // Load user memberships to show active account name and allow switching
  const { data: tenantsData } = useQuery({
    queryKey: ["tenants", isAuthorized],
    enabled: isAuthorized,
    queryFn: async () => (await tenant.listMyTenants({} as any)) as any,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const memberships = useMemo(() => (tenantsData?.memberships ?? []) as any[], [tenantsData?.memberships]);
  const activeMembership = useMemo(
    () => memberships.find((m) => m?.tenant?.id === currentTenantId) || memberships[0],
    [memberships, currentTenantId],
  );
  const activeTenantName = activeMembership?.tenant?.name as string | undefined;

  const publicPage = pathname === "/login" || pathname === "/register" || pathname === "/oauth/auth";
  const title =
    [...budget, ...capital].find(([path]) => path === pathname)?.[1] ??
    { "/account": t("tenants"), "/settings/profile": t("profile") }[pathname] ??
    (["/investments", "/investments/analytics"].includes(pathname) && investmentAccess.isSuccess
      ? t("investments")
      : undefined);
  const brand = (
    <Link href="/" className="brand" aria-label="Budget" onClick={() => setIsMenuOpen(false)}>
      <svg viewBox="0 0 35 33" width="30" height="30" aria-hidden="true">
        <path d="M0 27 9 11h7L8 27Zm11 0L23 5h8L19 27Zm12 0 7-13h4v7l-3 6Z" fill="currentColor" />
      </svg>
      <span>Budget</span>
    </Link>
  );
  const portfolio = investmentLinks.map((item) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={item.active ? "page" : undefined}
      onClick={(e) => {
        setIsMenuOpen(false);
        const menu = e.currentTarget.closest("details");
        if (menu) menu.open = false;
      }}
    >
      <Icon name={item.icon as any} size={16} />
      {item.label}
    </Link>
  ));

  return (
    <header className={publicPage ? "app-header public-header" : "app-header"}>
      <div className="app-bar">
        {publicPage ? (
          brand
        ) : (
          <button
            type="button"
            ref={menuButton}
            className="menu-toggle"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            aria-controls="primary-links"
            aria-expanded={isMenuOpen}
            aria-label={t("navigation")}
          >
            <Icon name={isMenuOpen ? "close" : "menu"} size={20} />
          </button>
        )}
        {title && (
          <div className="bar-title">
            <h1>{title}</h1>
            {pathname === "/" && mounted && (
              <span className="bar-date">
                <CalendarDays size={14} />
                {new Date().toLocaleDateString(currentLocale, { month: "long", year: "numeric" })}
              </span>
            )}
          </div>
        )}
        <div className="bar-tools">
          {mounted && isAuthorized && !publicPage && (
            <>
              <button type="button" onClick={toggle} title={visibilityLabel} aria-label={visibilityLabel}
                className={`grid size-8 shrink-0 place-items-center rounded-md hover:bg-secondary ${hidden ? "bg-secondary text-primary" : "text-muted-foreground"}`}>
                {hidden ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
              <DisplayCurrencySelect />
            </>
          )}
          <div className="segment">
            {["en", "ru"].map((loc) => (
              <button key={loc} type="button" onClick={() => onLocale(loc)} aria-pressed={currentLocale === loc}>
                {loc.toUpperCase()}
              </button>
            ))}
          </div>
          <ThemeToggle />
          {mounted && isAuthorized && !publicPage && (
            <div className="relative" ref={accountRef}>
              <button
                type="button"
                onClick={() => setIsAccountOpen(!isAccountOpen)}
                className="account-switch"
                aria-label={activeTenantName || t("tenants")}
                aria-expanded={isAccountOpen}
              >
                <Wallet size={16} />
                <span className="truncate">{activeTenantName || t("tenants")}</span>
                <Icon name="chevron-down" size={14} />
              </button>
              {isAccountOpen && (
                <div
                  className="account-popover absolute right-0 top-full mt-2 w-64 max-w-[90vw] border border-border rounded-lg shadow-lg z-[200] backdrop-blur supports-[backdrop-filter]:bg-card/70"
                  style={{ backgroundColor: "hsl(var(--card) / 0.95)" }}
                >
                  <div className="py-1 max-h-80 overflow-auto">
                    {memberships.map((m) => (
                      <button
                        key={m?.tenant?.id}
                        onClick={() => {
                          if (!m?.tenant?.id) return;
                          setIsAccountOpen(false);
                          authStore.set({ tenantId: m.tenant.id });
                          setCurrentTenantId(m.tenant.id);
                          // Refetch all data for the newly selected tenant without a full reload.
                          qc.invalidateQueries();
                          router.refresh();
                        }}
                        className={`w-full text-left px-3 py-2 text-sm hover:bg-secondary/40 flex items-center justify-between ${
                          currentTenantId === m?.tenant?.id ? "font-medium" : ""
                        }`}
                      >
                        <span className="truncate pr-2">{m?.tenant?.name}</span>
                        {currentTenantId === m?.tenant?.id && (
                          <Icon name="check" size={16} className="text-primary" />
                        )}
                      </button>
                    ))}
                    <div className="my-1 border-t border-border/60" />
                    {[
                      { href: "/account", label: t("tenants") },
                      { href: "/settings/profile", label: t("profile") },
                    ].map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setIsAccountOpen(false)}
                        className="block px-3 py-2 text-sm hover:bg-secondary/40"
                      >
                        {item.label}
                      </Link>
                    ))}
                    <button
                      onClick={() => {
                        setIsAccountOpen(false);
                        onLogout();
                      }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-secondary/40 flex items-center gap-2 text-[hsl(var(--negative))]"
                    >
                      <Icon name="logout" size={16} />
                      <span>{t("logout")}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          {mounted && isAuthorized && !publicPage && pathname !== "/transactions" && (
            <Button
              icon="plus"
              className="bar-create"
              aria-label={home("addTransaction")}
              onClick={() => setCreating(true)}
            >
              <span>{t("operation")}</span>
            </Button>
          )}
        </div>
      </div>
      {!publicPage && (
        <>
          {isMenuOpen && <div className="nav-shade" onClick={() => setIsMenuOpen(false)} />}
          <aside className="app-side" data-open={isMenuOpen}>
            <div className="flex items-center justify-between">
              {brand}
              {isMenuOpen && (
                <button
                  className="menu-toggle"
                  onClick={() => {
                    setIsMenuOpen(false);
                    menuButton.current?.focus();
                  }}
                  aria-label={t("closeMenu")}
                >
                  <Icon name="close" size={18} />
                </button>
              )}
            </div>
            <nav id="primary-links" ref={navigationRef} aria-label={t("navigation")}>
              <h2>{t("budget")}</h2>
              {links(budget)}
              <h2>{t("capital")}</h2>
              {links(capital)}
              {investmentsEnabled &&
                investmentAccess.isSuccess &&
                (isMenuOpen ? (
                  <>
                    <h2>{t("investments")}</h2>
                    {portfolio}
                  </>
                ) : (
                  <details
                    onKeyDown={(e) => {
                      if (e.key === "Escape") e.currentTarget.open = false;
                    }}
                  >
                    <summary className={isActive("/investments") ? "active" : ""}>
                      <ChartNoAxesCombined size={17} />
                      {t("investments")}
                      <Icon name="chevron-down" className="ml-auto" size={14} />
                    </summary>
                    <div>{portfolio}</div>
                  </details>
                ))}
              <h2>{t("profile")}</h2>
              <Link
                href="/account"
                onClick={() => setIsMenuOpen(false)}
                aria-current={isActive("/account") ? "page" : undefined}
              >
                <Users size={17} />
                {t("tenants")}
              </Link>
            </nav>
            <Link
              className="profile-link"
              href="/settings/profile"
              onClick={() => setIsMenuOpen(false)}
              aria-current={isActive("/settings/profile") ? "page" : undefined}
            >
              <span className="avatar">{((mounted && activeTenantName) || "B").slice(0, 1).toUpperCase()}</span>
              {t("profile")}
              <Settings2 size={16} className="ml-auto" />
            </Link>
            {isMenuOpen && isAuthorized && (
              <button className="mobile-logout" onClick={onLogout}>
                {t("logout")}
              </button>
            )}
          </aside>
        </>
      )}
      {creating && isAuthorized && !publicPage && <CreateTransactionDialog onClose={() => setCreating(false)} />}
    </header>
  );
}
