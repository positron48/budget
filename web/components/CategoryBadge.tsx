import CategoryIcon from "@/components/CategoryIcon";
import { useLocale } from "next-intl";
import { useTranslations } from "next-intl";

interface CategoryBadgeProps {
  categoryId?: string;
  categoryName?: string;
  categoryCode?: string;
  categoryTranslations?: Array<{ locale: string; name: string; description?: string }>;
  type: 'expense' | 'income';
  className?: string;
}

export default function CategoryBadge({ 
  categoryId, 
  categoryName, 
  categoryCode, 
  categoryTranslations,
  type,
  className = "" 
}: CategoryBadgeProps) {
  const t = useTranslations("transactions");
  const locale = useLocale();
  if (!categoryId && !categoryName && !categoryCode) {
    return (
      <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium text-muted-foreground rounded-lg ${className}`}>
        <CategoryIcon name="" />
        {t("noCategory")}
      </span>
    );
  }

  // Получаем название категории из переводов или используем переданное название
  const getCategoryName = () => {
    if (categoryName) return categoryName;
    if (categoryTranslations) {
      const localized = categoryTranslations.find(t => t.locale === locale);
      if (localized) return localized.name;
      const enTranslation = categoryTranslations.find(t => t.locale === 'en');
      if (enTranslation) return enTranslation.name;
      if (categoryTranslations.length > 0) return categoryTranslations[0].name;
    }
    return null;
  };

  const displayName = getCategoryName() || categoryCode || t("noCategory");

  return (
    <span className={`inline-flex items-center gap-2 text-sm ${className}`}>
      <CategoryIcon name={displayName} income={type==="income"} />
      {displayName}
    </span>
  );
}
