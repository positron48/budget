import type { Category } from "@/proto/budget/v1/category_pb";

export function categoryLabel(categories: Category[], id: string, locale: string) {
  const cat = categories.find(c => c.id === id);
  return cat?.translations.find(v => v.locale === locale)?.name || cat?.translations[0]?.name || cat?.code || id;
}
