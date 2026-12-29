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

import { categorySymbol, type CategorySymbol } from "../lib/categorySymbols";

const glyphs: Record<CategorySymbol, LucideIcon> = {
  rent: KeyRound,
  utilities: PlugZap,
  dining: Utensils,
  coffee: Coffee,
  groceries: ShoppingBasket,
  household: Armchair,
  housing: House,
  travel: Plane,
  gifts: Gift,
  repairs: Wrench,
  health: HeartPulse,
  hobbies: Palette,
  fuel: Fuel,
  transport: CarFront,
  clothes: Shirt,
  leisure: Gamepad2,
  books: BookOpen,
  phone: Smartphone,
  pets: PawPrint,
  sport: Dumbbell,
  education: GraduationCap,
  salary: BriefcaseBusiness,
  freelance: Laptop,
  bank: Landmark,
  income: Banknote,
  other: Tag,
};

export default function CategoryIcon({
  name,
  size = 16,
  income = false,
}: {
  name: string;
  size?: number;
  income?: boolean;
}) {
  const Glyph = glyphs[categorySymbol(name, income)];
  return <Glyph aria-hidden="true" size={size} strokeWidth={1.8} className="shrink-0 category-symbol" />;
}
