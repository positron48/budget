import { memo, useMemo, useRef, useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { TransactionType } from "@/proto/budget/v1/common_pb";
import { Icon, CategoryTagInput, Select, Input } from "@/components";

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
  type: number;
  from: string;
  to: string;
  search: string;
  selectedCategoryIds: string[];
  categoriesLoading: boolean;
  categoriesData: any;
  onTypeChange: (value: number) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onSearchChange: (value: string) => void;
  onCategoryIdsChange: (value: string[]) => void;
}

const FiltersForm = memo(function FiltersForm({
  type,
  from,
  to,
  search,
  selectedCategoryIds,
  categoriesLoading,
  categoriesData,
  onTypeChange,
  onFromChange,
  onToChange,
  onSearchChange,
  onCategoryIdsChange,
  excludeExtraordinary,
  onExcludeExtraordinaryChange,
}: FiltersFormProps) {
  const t = useTranslations("transactions");
  const report = useTranslations("reports");
  const inputClass = DATE_INPUT_CLASS;

  const typeOptions = useMemo(
    () => [
      { value: "0", label: t("allTypes") },
      { value: String(TransactionType.EXPENSE), label: t("expense") },
      { value: String(TransactionType.INCOME), label: t("income") },
    ],
    [t]
  );

  return (
    <div className="rounded-lg border border-border bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/60 px-4 py-4 space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">{t("type")}</label>
          <Select
            value={String(type)}
            onChange={(value) => onTypeChange(Number(value))}
            options={typeOptions}
            className="w-full"
          />
        </div>

        <DateInputField label={t("from")} value={from} onChange={onFromChange} />

        <DateInputField label={t("to")} value={to} onChange={onToChange} />

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">{t("search")}</label>
          <Input
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("searchPlaceholder") as string}
            rightIcon="search"
            className="w-full"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">{t("category")}</label>
          {categoriesLoading ? (
            <div className={`${inputClass} w-full text-muted-foreground`}>{t("loadingCategories")}</div>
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
