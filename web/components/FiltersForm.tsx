import { memo, useRef, useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Icon, CategoryTagInput } from "@/components";

const DATE_INPUT_CLASS = "input text-sm rounded-lg";

function DateInputField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [localValue, setLocalValue] = useState(value);

  // Синхронизируем локальное значение с пропсом при изменении извне
  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  return (
    <div className="space-y-1">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      <div className="relative">
        <input
          ref={inputRef}
          className={`${DATE_INPUT_CLASS} w-full pr-12 date-input`}
          type="date"
          aria-label={label}
          value={localValue}
          onChange={(e) => setLocalValue(e.target.value)}
          onBlur={(e) => {
            if (e.target.value !== value) {
              onChange(e.target.value);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          autoComplete="off"
        />
        <button
          type="button"
          aria-label={label}
          onClick={() => {
            if (!inputRef.current) return;
            if (typeof inputRef.current.showPicker === "function") {
              inputRef.current.showPicker();
            } else {
              inputRef.current.focus();
            }
          }}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
        >
          <Icon name="calendar" size={16} />
        </button>
      </div>
    </div>
  );
}

interface FiltersFormProps {
  excludeExtraordinary: boolean;
  onExcludeExtraordinaryChange: (value: boolean) => void;
  from: string;
  to: string;
  selectedCategoryIds: string[];
  categoriesLoading: boolean;
  categoriesData: any;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onCategoryIdsChange: (value: string[]) => void;
}

const FiltersForm = memo(function FiltersForm({
  from,
  to,
  selectedCategoryIds,
  categoriesLoading,
  categoriesData,
  onFromChange,
  onToChange,
  onCategoryIdsChange,
  excludeExtraordinary,
  onExcludeExtraordinaryChange,
}: FiltersFormProps) {
  const t = useTranslations("transactions");
  const report = useTranslations("reports");
  return (
    <div className="mt-3 space-y-3">
      <div className="journal-fields">
        <DateInputField label={t("from")} value={from} onChange={onFromChange} />

        <DateInputField label={t("to")} value={to} onChange={onToChange} />

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">{t("category")}</label>
          {categoriesLoading ? (
            <div className={`${DATE_INPUT_CLASS} w-full text-muted-foreground`}>{t("loadingCategories")}</div>
          ) : (
            <CategoryTagInput
              categories={categoriesData?.categories || []}
              selectedIds={selectedCategoryIds}
              onSelectionChange={onCategoryIdsChange}
              placeholder={t("categoryIdsPlaceholder") as string}
            />
          )}
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={!excludeExtraordinary} onChange={e => onExcludeExtraordinaryChange(!e.target.checked)} />
        {report("includeExtraordinary")}
      </label>
    </div>
  );
});

export default FiltersForm;
