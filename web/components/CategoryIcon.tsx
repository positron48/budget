import {
  Armchair,
  Banknote,
  BookOpen,
  BriefcaseBusiness,
  CarFront,
  Coffee,
  Dumbbell,
  Fuel,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  KeyRound,
  Landmark,
  Laptop,
  Palette,
  PawPrint,
  Plane,
  PlugZap,
  Shirt,
  ShoppingBasket,
  Smartphone,
  Tag,
  Utensils,
  Wrench,
  type LucideIcon,
} from "lucide-react";

// Categories are user-defined. Use the same symbol for localized labels and common codes.
const symbols: [RegExp, LucideIcon][] = [
  [/аренд|ипотек|rent|mortgage/, KeyRound],
  [/коммун|жкх|электр|utilities|electric/, PlugZap],
  [/кафе|ресторан|доставк.*ед|restaurant|dining|takeout/, Utensils],
  [/кофе|кофейн|coffee|cafe/, Coffee],
  [/питан|продукт|еда|супермаркет|food|grocer|supermarket/, ShoppingBasket],
  [/дом|быт|household|furniture/, Armchair],
  [/жиль|квартир|housing|home/, House],
  [/путеше|отпуск|поездк|авиабил|travel|vacation|flight/, Plane],
  [/подар|gift/, Gift],
  [/услуг|ремонт|service|repair/, Wrench],
  [/здоров|медиц|аптек|врач|health|pharma|medic/, HeartPulse],
  [/хобби|творч|hobb|craft/, Palette],
  [/бензин|топлив|fuel|gasoline/, Fuel],
  [/транспорт|такси|авто|машин|transport|taxi|car\b/, CarFront],
  [/одеж|обув|cloth|fashion/, Shirt],
  [/развлеч|досуг|кино|игр|entertain|leisure|games/, Gamepad2],
  [/книг|book/, BookOpen],
  [/связь|интернет|телефон|mobile|internet|phone/, Smartphone],
  [/животн|питом|pets/, PawPrint],
  [/спорт|фитнес|sport|fitness/, Dumbbell],
  [/образован|обучен|education/, GraduationCap],
  [/зарплат|работа|salary|payroll/, BriefcaseBusiness],
  [/фриланс|подработ|техник|freelance|electronics/, Laptop],
  [/процент|инвест|банк|налог|investment|interest|bank|tax/, Landmark],
];
export default function CategoryIcon({
  name,
  size = 16,
  income = false,
}: {
  name: string;
  size?: number;
  income?: boolean;
}) {
  const Glyph = symbols.find(([match]) => match.test(name.toLowerCase()))?.[1] ?? (income ? Banknote : Tag);
  return <Glyph aria-hidden="true" size={size} strokeWidth={1.8} className="shrink-0 category-symbol" />;
}
