// Phân loại địa điểm Google: tham quan / quán ăn / chỗ ở. Tách riêng để build.ts và edit.ts cùng dùng, không import vòng.
import type { GPlace } from "./maps";

const FOOD_TYPES = ["restaurant", "cafe", "food", "meal_takeaway", "bakery", "bar"];

export type Kind = "visit" | "food" | "hotel";

export const classify = (g: GPlace): Kind => {
  const t = g.types ?? [];
  if (t.includes("lodging")) return "hotel";
  if (t.some((x) => FOOD_TYPES.includes(x)) && !t.includes("tourist_attraction")) return "food";
  return "visit";
};
