// Match the localized name or code in priority order. Each client chooses its own artwork.
const symbols = [
  [/аренд|ипотек|rent|mortgage/, "rent"],
  [/коммун|жкх|электр|utilities|electric/, "utilities"],
  [/кафе|ресторан|доставк.*ед|restaurant|dining|takeout/, "dining"],
  [/кофе|кофейн|coffee|cafe/, "coffee"],
  [/питан|продукт|еда|супермаркет|food|grocer|supermarket/, "groceries"],
  [/дом|быт|household|furniture/, "household"],
  [/жиль|квартир|housing|home/, "housing"],
  [/путеше|отпуск|поездк|авиабил|travel|vacation|flight/, "travel"],
  [/подар|gift/, "gifts"],
  [/услуг|ремонт|service|repair/, "repairs"],
  [/здоров|медиц|аптек|врач|health|pharma|medic/, "health"],
  [/хобби|творч|hobb|craft/, "hobbies"],
  [/бензин|топлив|fuel|gasoline/, "fuel"],
  [/транспорт|такси|авто|машин|transport|taxi|car\b/, "transport"],
  [/одеж|обув|cloth|fashion/, "clothes"],
  [/развлеч|досуг|кино|игр|entertain|leisure|games/, "leisure"],
  [/книг|book/, "books"],
  [/связь|интернет|телефон|mobile|internet|phone/, "phone"],
  [/животн|питом|pets/, "pets"],
  [/спорт|фитнес|sport|fitness/, "sport"],
  [/образован|обучен|education/, "education"],
  [/зарплат|работа|salary|payroll/, "salary"],
  [/фриланс|подработ|техник|freelance|electronics/, "freelance"],
  [/процент|инвест|банк|налог|investment|interest|bank|tax/, "bank"],
] as const;

export type CategorySymbol = (typeof symbols)[number][1] | "income" | "other";

export function categorySymbol(name: string, income = false): CategorySymbol {
  const lower = name.toLowerCase();
  return (
    symbols.find(([match]) => match.test(lower))?.[1] ??
    (income ? "income" : "other")
  );
}
