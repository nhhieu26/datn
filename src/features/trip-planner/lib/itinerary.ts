// Logic thuần của lộ trình (dùng được cả client lẫn server): kiểu dữ liệu, tiện ích giờ, sắp thứ tự điểm tham quan.
import type { Place } from "@/features/customer/chat/lib/places";
import type { RouteLeg, TravelMode } from "@/lib/google-routes";

export type { TravelMode };
export type Slot = "hotel" | "breakfast" | "lunch" | "dinner" | "visit";
export type MealSlot = Exclude<Slot, "hotel" | "visit">;

export type StopInput = { placeId: string; slot: Slot; time: string; durationMin: number; note?: string };
export type DayInput = { date?: string; start: string; end: string; stops: StopInput[] };
export type ItineraryInput = { title: string; days: DayInput[] };

export type Stop = StopInput & { place: Place };
export type Leg = RouteLeg;
/** legs[i] là chặng từ stops[i] tới stops[i + 1]; null nếu không tìm được đường. */
export type Day = { date?: string; start: string; end: string; stops: Stop[]; legs: (Leg | null)[] };
export type Itinerary = { title: string; days: Day[] };

export const MEAL_WINDOWS: Record<MealSlot, { label: string; from: string; to: string }> = {
  breakfast: { label: "Bữa sáng", from: "06:00", to: "09:00" },
  lunch: { label: "Bữa trưa", from: "11:00", to: "13:30" },
  dinner: { label: "Bữa tối", from: "17:30", to: "20:30" },
};
const MAX_BRUTE_FORCE = 7;

export const isMeal = (slot: Slot): slot is MealSlot => slot in MEAL_WINDOWS;

export function toMinutes(time: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return Number.NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function fromMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes / 5) * 5);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

/** Thứ tự đi qua `visits` có tổng thời gian nhỏ nhất, từ `from` (nếu có) tới `to` (nếu có). */
export function bestOrder(visits: number[], from: number | null, to: number | null, cost: (a: number, b: number) => number) {
  const total = (order: number[]) => {
    let sum = from != null ? cost(from, order[0]) : 0;
    for (let i = 1; i < order.length; i++) sum += cost(order[i - 1], order[i]);
    return sum + (to != null ? cost(order.at(-1)!, to) : 0);
  };

  if (visits.length <= MAX_BRUTE_FORCE) {
    return permutations(visits).reduce((best, o) => (total(o) < total(best) ? o : best));
  }

  // Nhiều điểm: láng giềng gần nhất rồi cải thiện bằng 2-opt
  const left = new Set(visits);
  const order: number[] = [];
  let current = from ?? visits[0];
  if (from == null) {
    left.delete(current);
    order.push(current);
  }
  while (left.size > 0) {
    const next = [...left].reduce((a, b) => (cost(current, b) < cost(current, a) ? b : a));
    left.delete(next);
    order.push(next);
    current = next;
  }
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const candidate = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (total(candidate) < total(order)) {
          order.splice(0, order.length, ...candidate);
          improved = true;
        }
      }
    }
  }
  return order;
}
