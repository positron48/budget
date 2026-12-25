import type { Category } from "@/proto/budget/v1/category_pb";

type NamedCategory = { code: string; translations?: { locale: string; name: string }[] };

export function categoryName(category: NamedCategory, locale: string) {
  const names = category.translations;
  return names?.find(v => v.locale === locale)?.name || names?.find(v => v.locale === "en")?.name ||
    names?.[0]?.name || category.code;
}

export function categoryLabel(categories: Category[], id: string, locale: string) {
  const cat = categories.find(c => c.id === id);
  return cat ? categoryName(cat, locale) : id;
}
