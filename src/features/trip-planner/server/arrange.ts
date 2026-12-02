// Xếp lộ trình tất định. Thuần, không I/O. Việc tìm quán/hotel (có I/O) nằm ở build.ts, giữa planDays và scheduleDay.
import type { Slot, Stop, TripPlace } from "../types";

/** Thời gian di chuyển (phút) giữa hai điểm; Infinity = không có đường. */
export type Duration = (a: TripPlace, b: TripPlace) => number;

const DAY_START = 480;
const VISIT_MIN = 90;
export const EXTRA_MIN = 60; // điểm phụ người dùng thêm
const MEAL_MIN = 60;
const LUNCH_TARGET = 690;
const LUNCH_EARLIEST = 660;
const DINNER_EARLIEST = 1080;
export const MAX_VISITS_PER_DAY = 5;
export const FAR_PICK_MIN = 45; // quán/chỗ ở cách điểm trước quá số phút này thì cảnh báo
const LAST_VISIT_END_MAX = 1050; // 17:30: điểm tham quan thứ 5 chỉ xếp nếu kết thúc không muộn hơn
const EARLY_END = 960; // 16:00: ngày kết thúc sớm hơn thì lấp thêm điểm
const MAX_DAY_MIN = 720;
const UNREACHABLE_MIN = 24 * 60;

/** Ước lượng phút lái xe: km chim bay × 1.3 / 40 km/h. */
export function estimateMinutes(a: TripPlace, b: TripPlace): number {
  return (haversineKm(a, b) * 1.3 * 60) / 40;
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Thời lượng ở lại một điểm tham quan: điểm phụ ngắn hơn. */
const stayMin = (p: TripPlace, extra?: Set<string>) => (extra?.has(p.id) ? EXTRA_MIN : VISIT_MIN);

function travelMin(duration: Duration, a: TripPlace | null, b: TripPlace | null): number {
  if (!a || !b || a.id === b.id) return 0;
  const m = duration(a, b);
  return Number.isFinite(m) ? m : UNREACHABLE_MIN;
}

/** Giờ "HH:mm" (làm tròn 5 phút); quá nửa đêm → "HH:mm (+N)". */
export function formatTime(minutes: number): string {
  const m = Math.max(0, Math.round(minutes / 5) * 5);
  const day = Math.floor(m / 1440);
  const r = m % 1440;
  const hhmm = `${String(Math.floor(r / 60)).padStart(2, "0")}:${String(r % 60).padStart(2, "0")}`;
  return day > 0 ? `${hhmm} (+${day})` : hhmm;
}

// ---------------------------------------------------------------------------------------------
// Pha 1: chia điểm tham quan theo ngày

export function planDays(
  sights: TripPlace[],
  days: number,
  duration: Duration,
  extra?: Set<string>,
): { days: TripPlace[][]; dropped: TripPlace[]; warnings: string[] } {
  const warnings: string[] = [];
  const cap = MAX_VISITS_PER_DAY * days;
  const kept = sights.slice(0, cap);
  let dropped = sights.slice(cap);
  if (kept.length < days) warnings.push(`Có ít điểm tham quan (${kept.length}) hơn số ngày (${days}).`);

  const travel = (a: TripPlace | null, b: TripPlace) => travelMin(duration, a, b);
  const end = (day: TripPlace[]) => visitsEnd(day, duration, extra);
  const order = orderStops(kept, travel);
  const plan = splitDays(order, days, travel, extra);

  // Điểm thứ 5 chỉ được xếp nếu kết thúc ≤ 17:30
  for (const day of plan)
    if (day.length >= MAX_VISITS_PER_DAY && end(day) > LAST_VISIT_END_MAX) dropped.push(day.pop()!);

  // Ngày kết thúc sớm: thêm điểm bị bỏ gần điểm cuối nhất nếu vẫn kết thúc ≤ 17:30; lặp đến khi không thêm được
  for (let added = true; added; ) {
    added = false;
    for (const day of plan) {
      if (!dropped.length || !day.length || day.length >= MAX_VISITS_PER_DAY || end(day) >= EARLY_END) continue;
      const last = day.at(-1)!;
      const cand = dropped.reduce((best, p) => (travel(last, p) < travel(last, best) ? p : best));
      if (end([...day, cand]) > LAST_VISIT_END_MAX) continue;
      day.push(cand);
      dropped = dropped.filter((p) => p !== cand);
      added = true;
    }
  }

  dropped = sights.filter((p) => dropped.includes(p));
  if (dropped.length) warnings.push(droppedWarning(dropped));
  return { days: plan, dropped, warnings };
}

export const droppedWarning = (dropped: TripPlace[]) =>
  `Chỉ xếp tối đa ${MAX_VISITS_PER_DAY} điểm mỗi ngày, bỏ bớt: ${dropped.map((p) => p.name).join(", ")}.`;

/** Giờ (phút) điểm tham quan cuối ngày kết thúc: mô phỏng đúng cách scheduleDay xếp (có bữa trưa, chờ 11:00), chưa có hotel đầu ngày. */
function visitsEnd(day: TripPlace[], duration: Duration, extra?: Set<string>): number {
  const k = lunchIndex({ sights: day, startFrom: null, duration, extra });
  let cursor = DAY_START;
  let pos: TripPlace | null = null;
  const lunch = () => (cursor = Math.max(cursor, LUNCH_EARLIEST) + MEAL_MIN);
  if (day.length && k === 0) lunch();
  day.forEach((p, i) => {
    cursor += travelMin(duration, pos, p) + stayMin(p, extra);
    pos = p;
    if (day.length && k === i + 1) lunch();
  });
  // Bữa trưa xếp sau điểm cuối không làm điểm cuối kết thúc muộn hơn
  return day.length && k === day.length ? cursor - MEAL_MIN : cursor;
}

/** Láng giềng gần nhất từ điểm đầu (ưu tiên cao nhất), rồi cải thiện bằng 2-opt (giữ nguyên điểm đầu). */
function orderStops(items: TripPlace[], travel: (a: TripPlace, b: TripPlace) => number): TripPlace[] {
  if (items.length <= 2) return items;
  const left = items.slice(1);
  const order = [items[0]];
  while (left.length) {
    const cur = order.at(-1)!;
    let best = 0;
    for (let i = 1; i < left.length; i++) if (travel(cur, left[i]) < travel(cur, left[best])) best = i;
    order.push(left.splice(best, 1)[0]);
  }
  const total = (o: TripPlace[]) => o.slice(1).reduce((sum, p, i) => sum + travel(o[i], p), 0);
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (total(cand) < total(order)) {
          order.splice(0, order.length, ...cand);
          improved = true;
        }
      }
    }
  }
  return order;
}

/** Chia `order` thành `days` đoạn liền nhau, tổng (tham quan + di chuyển) mỗi đoạn gần bằng nhau. */
function splitDays(
  order: TripPlace[],
  days: number,
  travel: (a: TripPlace | null, b: TripPlace) => number,
  extra?: Set<string>,
): TripPlace[][] {
  const n = order.length;
  if (n < days) return Array.from({ length: days }, (_, d) => (d < n ? [order[d]] : []));

  const cum = [0];
  order.forEach((p, i) => cum.push(cum[i] + stayMin(p, extra) + travel(i > 0 ? order[i - 1] : null, p)));
  const total = cum[n];

  const cuts = [0];
  for (let k = 1; k < days; k++) {
    const prev = cuts[k - 1];
    const lo = Math.max(prev + 1, n - MAX_VISITS_PER_DAY * (days - k));
    const hi = Math.min(prev + MAX_VISITS_PER_DAY, n - (days - k));
    const target = (k * total) / days;
    let best = lo;
    for (let c = lo; c <= hi; c++) if (Math.abs(cum[c] - target) < Math.abs(cum[best] - target)) best = c;
    cuts.push(best);
  }
  cuts.push(n);
  return cuts.slice(0, -1).map((c, k) => order.slice(c, cuts[k + 1]));
}

// ---------------------------------------------------------------------------------------------
// Pha 2: xếp giờ một ngày

type Anchors = { sights: TripPlace[]; startFrom: TripPlace | null; duration: Duration; extra?: Set<string> };

/** Số điểm tham quan đi trước bữa trưa: bữa trưa nằm sau điểm kết thúc gần 11:30 nhất. */
function lunchIndex({ sights, startFrom, duration, extra }: Anchors): number {
  let cursor = DAY_START;
  let pos = startFrom;
  for (let k = 0; k < sights.length; k++) {
    const t = travelMin(duration, pos, sights[k]);
    const stay = stayMin(sights[k], extra);
    if (Math.abs(cursor - LUNCH_TARGET) <= Math.abs(cursor + t + stay - LUNCH_TARGET)) return k;
    cursor += t + stay;
    pos = sights[k];
  }
  return sights.length;
}

/** Nơi đứng ngay trước bữa trưa (để tìm quán gần đó); null nếu ngày không có điểm nào để làm mốc. */
export function lunchAnchor(a: Anchors): TripPlace | null {
  const k = lunchIndex(a);
  return k > 0 ? a.sights[k - 1] : (a.startFrom ?? a.sights[0] ?? null);
}

/** Nơi đứng ngay trước bữa tối: điểm/bữa trưa cuối cùng của ngày. */
export function dinnerAnchor(a: Anchors & { lunch: TripPlace | null }): TripPlace | null {
  const last = a.sights.at(-1) ?? null;
  const lunchIsLast = a.lunch && lunchIndex(a) === a.sights.length;
  return (lunchIsLast ? a.lunch : last) ?? a.lunch ?? a.startFrom;
}

export type ScheduleInput = {
  dayIndex: number;
  isLastDay: boolean;
  sights: TripPlace[];
  lunch: TripPlace | null;
  dinner: TripPlace | null;
  hotel: TripPlace | null;
  /** Hotel đêm trước (bắt đầu ngày ở đây lúc 08:00). */
  startFrom: TripPlace | null;
  duration: Duration;
  /** Id điểm tham quan xếp như điểm phụ: slot "extra", EXTRA_MIN phút. */
  extra?: Set<string>;
  /** Số điểm tham quan đứng trước bữa trưa / tối do người dùng tự sắp; bỏ trống thì tự xếp (trưa gần 11:30, tối cuối ngày). */
  lunchAt?: number;
  dinnerAt?: number;
};

/** Kết quả xếp giờ một ngày; `visitEnd` = phút điểm tham quan cuối kết thúc (DAY_START nếu ngày không có điểm). */
export type ScheduledDay = { stops: Stop[]; warnings: string[]; visitEnd: number };

/**
 * Như scheduleDay, nhưng nếu ngày thực tế kết thúc sớm (điểm tham quan cuối xong trước 16:00) thì thêm điểm bị bỏ
 * gần điểm cuối nhất, miễn là theo đúng cách xếp giờ của scheduleDay (có bữa/hotel thật) vẫn xong ≤ 17:30.
 * Lặp đến khi không thêm được. Trả `sights` mới và `remaining` (điểm vẫn bị bỏ).
 */
export function scheduleDayFilled(
  input: ScheduleInput,
  dropped: TripPlace[],
): ScheduledDay & { sights: TripPlace[]; remaining: TripPlace[] } {
  let sights = input.sights;
  let remaining = dropped;
  let cur = scheduleDay(input);
  while (remaining.length && sights.length && sights.length < MAX_VISITS_PER_DAY && cur.visitEnd < EARLY_END) {
    const last = sights.at(-1)!;
    const cand = remaining.reduce((best, p) =>
      travelMin(input.duration, last, p) < travelMin(input.duration, last, best) ? p : best,
    );
    const next = scheduleDay({ ...input, sights: [...sights, cand] });
    if (next.visitEnd > LAST_VISIT_END_MAX) break;
    cur = next;
    sights = [...sights, cand];
    remaining = remaining.filter((p) => p !== cand);
  }
  return { ...cur, sights, remaining };
}

export function scheduleDay(input: ScheduleInput): ScheduledDay {
  const { dayIndex, isLastDay, sights, lunch, dinner, hotel, startFrom, duration, extra } = input;
  const warnings: string[] = [];
  const stops: Stop[] = [];
  let cursor = DAY_START;
  let pos: TripPlace | null = startFrom;
  let endMin = DAY_START;
  let visitEnd = DAY_START;

  const push = (place: TripPlace, slot: Slot, durationMin: number, earliest = 0) => {
    cursor = Math.max(cursor + travelMin(duration, pos, place), earliest);
    stops.push({ time: formatTime(cursor), slot, durationMin, place });
    endMin = cursor;
    cursor += durationMin;
    pos = place;
  };

  if (startFrom) {
    stops.push({ time: formatTime(DAY_START), slot: "hotel", durationMin: 0, place: startFrom });
  }

  const k = lunch ? (input.lunchAt ?? lunchIndex({ sights, startFrom, duration, extra })) : -1;
  const kd = dinner ? (input.dinnerAt ?? sights.length) : -1;
  const meals = (n: number) => {
    if (lunch && k === n) push(lunch, "lunch", MEAL_MIN, LUNCH_EARLIEST);
    if (dinner && kd === n) push(dinner, "dinner", MEAL_MIN, DINNER_EARLIEST);
  };
  meals(0);
  sights.forEach((s, i) => {
    push(s, extra?.has(s.id) ? "extra" : "visit", stayMin(s, extra));
    visitEnd = cursor;
    meals(i + 1);
  });
  if (hotel && !isLastDay) push(hotel, "hotel", 0);

  if (endMin - DAY_START > MAX_DAY_MIN)
    warnings.push(
      `Ngày ${dayIndex + 1}: lịch kéo dài hơn ${MAX_DAY_MIN / 60} tiếng (${formatTime(DAY_START)}–${formatTime(endMin)}).`,
    );
  return { stops, warnings, visitEnd };
}
