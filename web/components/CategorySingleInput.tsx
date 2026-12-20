import CategoryIcon from "@/components/CategoryIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations, useLocale } from "next-intl";
import Icon from "./Icon";

interface CategoryTranslation {
  locale: string;
  name: string;
  description?: string;
}

interface CategoryItem {
  id: string;
  code: string;
  kind: number;
  translations?: CategoryTranslation[];
}

interface CategorySingleInputProps {
  categories: CategoryItem[];
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

function getCategoryDisplayName(category: CategoryItem, locale: string): string {
  const translations = category.translations || [];
  const current = translations.find(t => t.locale === locale);
  if (current) return current.name;
  const en = translations.find(t => t.locale === "en");
  if (en) return en.name;
  if (translations.length > 0) return translations[0].name;
  return category.code;
}

export default function CategorySingleInput({
  categories,
  value,
  onChange,
  placeholder,
  disabled = false,
  className = "",
}: CategorySingleInputProps) {
  const t = useTranslations("transactions");
  const locale = useLocale();
  const placeholderText = placeholder ?? t("categoryPlaceholderSingle");
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [dropdownPosition, setDropdownPosition] = useState<{ top: number; left: number; width: number }>({ top: 0, left: 0, width: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const pointerInDropdownRef = useRef(false);

  const selected = useMemo(() => categories.find(c => c.id === value) || null, [categories, value]);

  const filtered = useMemo(() => {
    const term = searchTerm.toLowerCase();
    return categories.filter(c =>
      getCategoryDisplayName(c, locale).toLowerCase().includes(term) || c.code.toLowerCase().includes(term)
    );
  }, [categories, searchTerm, locale]);

  const updateDropdownPosition = () => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const availableBelow = window.innerHeight - rect.bottom;
    const top = availableBelow >= 240 ? rect.bottom : Math.max(8, rect.top - 240);
    setDropdownPosition({ top, left: rect.left, width: rect.width });
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const dropdown = document.querySelector('[data-dropdown="category-single-input"]');
      if (containerRef.current && !containerRef.current.contains(target) && dropdown && !dropdown.contains(target)) {
        setIsOpen(false);
      }
    };
    const onResize = () => setIsOpen(false);
    const onScroll = (e: Event) => {
      const target = e.target as Element;
      const dropdown = document.querySelector('[data-dropdown="category-single-input"]');
      if (dropdown && !dropdown.contains(target)) updateDropdownPosition();
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  const openDropdown = () => {
    if (disabled) return;
    setIsOpen(true);
    updateDropdownPosition();
  };

  const selectCategory = (id: string) => {
    onChange(id);
    setSearchTerm("");
    setIsOpen(false);
  };

  const clearSelection = () => {
    onChange(null);
    setSearchTerm("");
    inputRef.current?.focus();
  };

  return (
    <div className={`relative ${className}`} ref={containerRef} style={{ zIndex: 9999999 }}>
      <div
        className={`w-full min-h-[40px] px-3 py-2 border border-border rounded-lg text-sm transition-all duration-200 bg-secondary/60 text-foreground ${
          disabled ? "opacity-60 cursor-not-allowed" : "focus-within:ring-2 focus-within:ring-primary/40 focus-within:border-transparent"
        }`}
      >
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            className="flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            placeholder={selected ? getCategoryDisplayName(selected, locale) : placeholderText}
            value={searchTerm}
            disabled={disabled}
            onFocus={openDropdown}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setIsOpen(true);
              updateDropdownPosition();
            }}
            onKeyDown={(e) => {
              if (e.key === "Tab" || e.key === "Escape") {
                setIsOpen(false);
              }
            }}
            onBlur={() => {
              if (pointerInDropdownRef.current) return;
              setTimeout(() => setIsOpen(false), 0);
            }}
            autoComplete="off"
          />
          <Icon name="search" size={14} className="text-muted-foreground" />
          {selected && (
            <button
              type="button"
              onClick={clearSelection}
              className="text-muted-foreground hover:text-foreground"
              aria-label={t("clearCategory")}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </div>
      </div>

      {isOpen && createPortal(
        <div
          data-dropdown="category-single-input"
          className="fixed rounded-lg border border-border shadow-xl max-h-60 overflow-hidden backdrop-blur supports-[backdrop-filter]:bg-card/70"
          style={{
            zIndex: 9999999,
            top: dropdownPosition.top,
            left: dropdownPosition.left,
            width: dropdownPosition.width || undefined,
            minWidth: "220px",
            backgroundColor: "hsl(var(--card) / 0.95)",
          }}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={() => { pointerInDropdownRef.current = true; }}
          onMouseUp={() => { setTimeout(() => { pointerInDropdownRef.current = false; }, 0); }}
        >
          <div className="max-h-60 overflow-y-auto" onScroll={(e) => e.stopPropagation()}>
            {filtered.length > 0 ? filtered.map(cat => (
              <div
                key={cat.id}
                className="px-3 py-2 cursor-pointer hover:bg-secondary/40 flex items-center justify-between text-foreground"
                onMouseDown={(e) => { e.preventDefault(); selectCategory(cat.id); }}
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-medium text-foreground"><CategoryIcon name={getCategoryDisplayName(cat, locale)} />{getCategoryDisplayName(cat, locale)}</div>
                  {cat.code !== getCategoryDisplayName(cat, locale) && (
                    <div className="text-xs text-muted-foreground">{cat.code}</div>
                  )}
                </div>
                {value === cat.id && <Icon name="check" size={14} className="text-[hsl(var(--primary))]" />}
              </div>
            )) : (
              <div className="px-3 py-2 text-sm text-muted-foreground">{t("categoriesNotFound")}</div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}


