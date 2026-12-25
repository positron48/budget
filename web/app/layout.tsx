import type { Metadata, Viewport } from "next";
import "@fontsource-variable/onest";
import "./globals.css";
import { AmountVisibility } from "@/components/AmountVisibility";
import { AppEntry } from "@/components/Protected";
import { BudgetFeatures } from "@/components/BudgetFeatures";
import HeaderNav from "@/components/HeaderNav";
import { ClientsProvider } from "./providers";
import { ToastProvider } from "@/components/Toast";
import { NextIntlClientProvider } from "next-intl";
import { cookies } from "next/headers";

const titles: Record<string, string> = {
  en: "Budget Manager — Personal Finance Management",
  ru: "Budget Manager — Управление личными финансами",
};
const descriptions: Record<string, string> = {
  en: "Track spending, plan recurring bills and see where your money goes. Use Budget on the web or log purchases in Telegram.",
  ru: "Записывайте расходы, планируйте платежи и смотрите, куда уходят деньги. Ведите Budget в браузере или добавляйте покупки в Telegram.",
};

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies();
  const loc = cookieStore.get("NEXT_LOCALE")?.value === "ru" ? "ru" : "en";
  return {
    title: titles[loc],
    description: descriptions[loc],
    keywords: ["budget", "finance", "money", "expenses", "income", "tracking"],
    authors: [{ name: "Budget Manager Team" }],
    manifest: "/manifest.json",
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const loc = cookieStore.get("NEXT_LOCALE")?.value;
  const locale = loc === "ru" ? "ru" : "en";
  const theme = cookieStore.get("budget_theme")?.value === "light" ? "light" : "dark";
  const messages = (await import(`../i18n/${locale}.json`)).default as any;
  return (
    <html lang={locale} className={`h-full${theme === "dark" ? " dark" : ""}`}>
      <body className="antialiased min-h-full bg-background text-foreground">
        <NextIntlClientProvider messages={messages} locale={locale}>
          <AmountVisibility initialHidden={cookieStore.get("budget_hide_amounts")?.value === "1"}>
            <ClientsProvider>
              <ToastProvider>
                <BudgetFeatures investmentsEnabled={process.env.INVESTMENTS_ENABLED === "true"}>
                  <div className="app-shell">
                    <HeaderNav />
                    <main className="app-content">
                      <AppEntry>{children}</AppEntry>
                    </main>
                  </div>
                </BudgetFeatures>
              </ToastProvider>
            </ClientsProvider>
          </AmountVisibility>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

export const dynamic = "force-dynamic";
