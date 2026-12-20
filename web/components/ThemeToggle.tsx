"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "./Icon";
import { themeStore, THEME_CHANGED_EVENT, type Theme } from "@/lib/theme/store";

export default function ThemeToggle() {
  const t = useTranslations("nav");
  const [theme, setTheme] = useState<Theme>("dark");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setTheme(themeStore.get());
    setMounted(true);
    const onChange = () => setTheme(themeStore.get());
    window.addEventListener(THEME_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(THEME_CHANGED_EVENT, onChange);
  }, []);

  return (
    <div role="group" aria-label={t("toggleTheme")} className="segment">
      {(["light", "dark"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          onClick={() => themeStore.set(mode)}
          aria-pressed={mounted && theme === mode}
          aria-label={t(mode)}
          title={t(mode)}
        >
          <Icon name={mode === "light" ? "sun" : "moon"} size={15} />
        </button>
      ))}
    </div>
  );
}
