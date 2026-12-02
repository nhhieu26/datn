// Xếp lộ trình tất định: chia điểm tham quan theo ngày, chèn bữa trưa/tối và chỗ ở. Thuần, không gọi mạng/DB.
import type { Place } from "@/features/customer/chat/lib/places";
import type { DurationMatrix, Point } from "@/lib/google-routes";
import {
  bestOrder,
  fromMinutes,
  toMinutes,
  type Slot,
  type Stop,
} from "./itinerary";

export type ArrangedDay = { start: string; end: string; stops: Stop[] };

const DAY_START = 480;
const VISIT_MIN = 90;
const MEAL_MIN = 60;
const LUNCH_TARGET = 690;
const LUNCH_EARLIEST = 660;
const DINNER_EARLIEST = 1080;
const MEAL_MAX_TRAVEL_MIN = 90;
const MAX_VISITS_PER_DAY = 4;
const MAX_DAY_MIN = 720;
const UNREACHABLE_MIN = 24 * 60;

export function estimateMatrix(points: Point[]): DurationMatrix {
  const rad = (d: number) => (d * Math.PI) / 180;
  const km = (a: Point, b: Point) => {
    const h =
      Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) *
        Math.cos(rad(b.lat)) *
        Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  return points.map((a, i) =>
    points.map((b, j) => (i === j ? 0 : ((km(a, b) * 1.3) / 40) * 3600)),
  );
}

export function arrangeDays(
  places: Place[],
  days: number,
  matrix: DurationMatrix,
): { days: ArrangedDay[]; warnings: string[] } {
  const warnings: string[] = [];
  const idxOf = (kind: Place["kind"]) =>
    places.flatMap((p, i) => (p.kind === kind ? [i] : []));
  const restaurants = idxOf("restaurant");
  const hotels = idxOf("hotel");
  let visits = idxOf("destination");

  const travel = (a: number | null, b: number | null) => {
    if (a == null || b == null) return 0;
    if (a === b) return 0;
    const s = matrix[a]?.[b];
    return s == null || !Number.isFinite(s) ? UNREACHABLE_MIN : s / 60;
  };

  const cap = MAX_VISITS_PER_DAY * days;
  if (visits.length > cap) {
    const dropped = visits.slice(cap).map((i) => places[i].name);
    warnings.push(
      `Chỉ xếp tối đa ${MAX_VISITS_PER_DAY} điểm mỗi ngày, bỏ bớt: ${dropped.join(", ")}.`,
    );
    visits = visits.slice(0, cap);
  }
  if (visits.length < days)
    warnings.push(
      `Có ít điểm tham quan (${visits.length}) hơn số ngày (${days}).`,
    );

  const order =
    visits.length <= 1
      ? visits
      : [visits[0], ...bestOrder(visits.slice(1), visits[0], null, travel)];
  const segments = splitDays(order, days, travel);

  const usedRestaurants = new Set<number>();
  const nearest = (pool: number[], pos: number | null) => {
    let best: number | null = null;
    for (const i of pool) {
      if (best == null || (pos != null && travel(pos, i) < travel(pos, best)))
        best = i;
    }
    return best;
  };

  const result: ArrangedDay[] = [];
  let prevHotel: number | null = null;

  for (let d = 0; d < days; d++) {
    const label = `Ngày ${d + 1}`;
    const stops: Stop[] = [];
    const push = (idx: number, slot: Slot, t: number, durationMin: number) =>
      stops.push({
        placeId: places[idx].id,
        slot,
        time: fromMinutes(t),
        durationMin,
        place: places[idx],
      });

    let cursor = DAY_START;
    let pos: number | null = prevHotel;
    if (prevHotel != null) push(prevHotel, "hotel", DAY_START, 0);

    const meal = (slot: "lunch" | "dinner", name: string, earliest = 0) => {
      const pool = restaurants.filter((i) => !usedRestaurants.has(i));
      const r = nearest(pool, pos);
      if (r == null) {
        warnings.push(`${label}: thiếu quán cho bữa ${name}.`);
        return;
      }
      if (travel(pos, r) > MEAL_MAX_TRAVEL_MIN) {
        warnings.push(
          `${label}: không có quán trong bán kính ${MEAL_MAX_TRAVEL_MIN} phút cho bữa ${name}.`,
        );
        return;
      }
      usedRestaurants.add(r);
      cursor = Math.max(cursor + travel(pos, r), earliest);
      push(r, slot, cursor, MEAL_MIN);
      cursor += MEAL_MIN;
      pos = r;
    };

    let lunched = false;
    const lunch = () => {
      lunched = true;
      meal("lunch", "trưa", LUNCH_EARLIEST);
    };

    for (const v of segments[d]) {
      const t = travel(pos, v);
      if (
        !lunched &&
        Math.abs(cursor - LUNCH_TARGET) <=
          Math.abs(cursor + t + VISIT_MIN - LUNCH_TARGET)
      )
        lunch();
      // pos có thể đã đổi sau khi chèn bữa trưa ở trên, nên tính lại quãng đường
      cursor += travel(pos, v);
      push(v, "visit", cursor, VISIT_MIN);
      cursor += VISIT_MIN;
      pos = v;
    }
    if (!lunched) lunch();
    meal("dinner", "tối", DINNER_EARLIEST);

    prevHotel = null;
    if (d < days - 1) {
      const h = nearest(hotels, pos);
      if (h == null) warnings.push(`Ngày ${d + 1}: chưa có chỗ ở để nghỉ đêm.`);
      else {
        cursor += travel(pos, h);
        push(h, "hotel", cursor, 0);
        prevHotel = h;
      }
    }

    const end = stops.length
      ? stops[stops.length - 1].time
      : fromMinutes(DAY_START);
    if (toMinutes(end) - DAY_START > MAX_DAY_MIN) {
      warnings.push(
        `${label}: lịch kéo dài hơn ${MAX_DAY_MIN / 60} tiếng (${fromMinutes(DAY_START)}–${end}).`,
      );
    }
    result.push({ start: fromMinutes(DAY_START), end, stops });
  }

  return { days: result, warnings };
}

/** Chia `order` thành `days` đoạn liền nhau, tổng thời gian mỗi đoạn gần bằng nhau. */
function splitDays(
  order: number[],
  days: number,
  travel: (a: number | null, b: number | null) => number,
): number[][] {
  const n = order.length;
  if (n < days)
    return Array.from({ length: days }, (_, d) => (d < n ? [order[d]] : []));

  const cum = [0];
  order.forEach((v, i) =>
    cum.push(cum[i] + VISIT_MIN + travel(i > 0 ? order[i - 1] : null, v)),
  );
  const total = cum[n];

  const cuts = [0];
  for (let k = 1; k < days; k++) {
    const prev = cuts[k - 1];
    const lo = Math.max(prev + 1, n - MAX_VISITS_PER_DAY * (days - k));
    const hi = Math.min(prev + MAX_VISITS_PER_DAY, n - (days - k));
    const target = (k * total) / days;
    let best = lo;
    for (let c = lo; c <= hi; c++)
      if (Math.abs(cum[c] - target) < Math.abs(cum[best] - target)) best = c;
    cuts.push(best);
  }
  cuts.push(n);
  return cuts.slice(0, -1).map((c, k) => order.slice(c, cuts[k + 1]));
}
