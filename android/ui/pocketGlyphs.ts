import { createLucideIcon } from "lucide-react";

// Keep the same 24-unit viewBox, rounded strokes and sizing as the rest of the set.
function outline(name: string, d: string) {
  return createLucideIcon(name, [["path", { d, key: "outline" }]]);
}

export const Lipstick = outline(
  "Lipstick",
  "M9 10V6c0-1.6 3.9-4 5.2-4 .5 0 .8.4.8 1v7 M8 14v-4h8v4 M7 14h10v7a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1z M10 6q3 .7 5-2",
);
export const Mirror = outline(
  "Mirror",
  "M21.5 8.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0 M11 14l-7 7a1.5 1.5 0 0 1-2-2l7-7 M12 9l3-3 M15.5 10.5l2-2",
);
export const Perfume = outline(
  "Perfume",
  "M9 2h6v4H9z M11 6v3m2-3v3 M7 9h10a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z M9 13h6v5H9z M18 4l2-1 M18 6l2 1",
);
export const Manicure = outline(
  "Manicure",
  "M9 11l1-9h4l1 9 M6 13l3-2h6l3 2 1 7q0 2-2 2H7q-2 0-2-2z M9 15l-.3 3",
);
export const Powder = outline(
  "Powder",
  "M6 13a7 7 0 1 1 12 0 M9 10l3-3 M13 10l1-1 M3 16a9 4 0 1 0 18 0 9 4 0 1 0-18 0 M3 16v2q0 4 9 4t9-4v-2",
);
export const Lashes = outline(
  "Lashes",
  "M3 9q9 10 18 0 M5.5 11.5l-3 3 M8.5 13.5l-1.3 4 M12 14v5 M15.5 13.5l1.3 4 M18.5 11.5l3 3 M5 6q4-3 8-2",
);
export const Dryer = outline(
  "Dryer",
  "M10 15a6.5 6.5 0 1 1 1-12l10 2v7l-10 2.8 M8 15l2 7h4l-2-7 M17 5v8 M10.5 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
);
export const Cream = outline(
  "Cream",
  "M5 10h14q2 0 2 2v2H3v-2q0-2 2-2 M4 14v5q0 2 2 2h12q2 0 2-2v-5 M6 10c0-5 7-3 8-8 1 4 4 4 4 8 M10 17.5h4",
);
export const MakeupBrush = outline(
  "MakeupBrush",
  "M11 7q3-6 7-5l4 4q1 4-5 7z M11 7l-2 4 4 4 4-2 M10 12l-7.5 7.5a1.5 1.5 0 0 0 2 2L12 14 M17 7l3-3",
);
export const Comb = outline(
  "Comb",
  "M2 7q0-2 2-2h16q2 0 2 2v11h-3V9H2z M7 9v8m3-8v8m3-8v8m3-8v8",
);
export const Dress = outline(
  "Dress",
  "M8 3h2a2 2 0 0 0 4 0h2l-1 7 5 10q-8 3-16 0l5-10z M9 10h6 M10 3V2m4 1V2",
);
export const HighHeel = outline(
  "HighHeel",
  "M4 5h4q4 8 8 9l4 1 2 3q-2 2-9 1l-6-8-1 8H4L3 9z M14 13l-2 4",
);
export const Sneakers = outline(
  "Sneakers",
  "M3 10V6l2-1q2 4 6 1l4 5 5 2q2 1 2 4v2H3q-1 0-1-2z M2 16h20 M12 8l-2 2 M15 11l-2 2",
);
export const Ring = outline(
  "Ring",
  "M7 9l-3-4 3-3h10l3 3-3 4 M5 5h14 M10 2L9 5l1.5 4 M14 2l1 3-1.5 4 M19 15a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
);
export const Scooter = outline(
  "Scooter",
  "M3 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M16 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0 M2 14q0-4 4-4h4l2 5h2l3-6-1-4h-3 M17 5l3-1v3h-3 M3 10V5h6v5 M8 17h8",
);
export const Takeout = outline(
  "Takeout",
  "M3 9h18l-3 13H6z M3 9l3-4h5 M9 9l8-7m-3 7 7-5 M4 10l8 6 8-6",
);
export const Sushi = outline(
  "Sushi",
  "M2 12q0-4 4-6 6-2 12 0 4 2 4 6H2z M4 12v4q0 3 4 3h8q4 0 4-3v-4 M7 12l4-7 M13 12l4-6",
);
export const PaperCup = outline(
  "PaperCup",
  "M4 6h16v3H4z M6 6l1-4h10l1 4 M6 9l2 13h8l2-13 M7 13h10 M8 18h8",
);
export const Locker = outline(
  "Locker",
  "M3 3h18v18H3z M11 3v18 M3 9h8 M3 15h8 M11 13h10 M14.5 6h3v3h-3z M15 17h2",
);
export const Tooth = outline(
  "Tooth",
  "M12 5Q3 0 3 8q0 4 2 6 1 7 3 7c2 0 1-7 4-7s2 7 4 7q2 0 3-7 2-2 2-6 0-8-9-3z M12 5l2 1",
);
export const Yoga = outline(
  "Yoga",
  "M12 3q-8 8 0 15 8-7 0-15z M8 11L2 8q1 13 10 12Q21 21 22 8l-6 3",
);
