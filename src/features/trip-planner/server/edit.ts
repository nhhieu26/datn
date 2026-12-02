// Logic thuần sửa lộ trình: tách ngày, thêm địa điểm, chia lại ngày có điểm khóa, tính ô trống. Không I/O.
import type { Gap, Slot, Stop, TripPlace } from "../types";
import {
  dinnerAnchor,
  droppedWarning,
  estimateMinutes,
  lunchAnchor,
  MAX_VISITS_PER_DAY,
  planDays,
  type Duration,
} from "./arrange";
import type { Kind } from "./classify";

export type EditStop = { place: TripPlace; slot: Slot; locked?: boolean };
export type EditDay = { stops: EditStop[] };
export type DayParts = {
  sights: { place: TripPlace; extra: boolean; locked: boolean }[]; // thứ tự hiện tại
  lunch: TripPlace | null;
  dinner: TripPlace | null;
  hotel: TripPlace | null;
};

const UNREACHABLE = 24 * 60;
const finite = (m: number) => (Number.isFinite(m) ? m : UNREACHABLE);

export function toParts(days: EditDay[]): DayParts[] {
  return days.map(({ stops }) => {
    const part: DayParts = {
      sights: [],
      lunch: null,
      dinner: null,
      hotel: null,
    };
    stops.forEach((s) => {
      if (s.slot === "visit" || s.slot === "extra")
        part.sights.push({
          place: s.place,
          extra: s.slot === "extra",
          locked: Boolean(s.locked),
        });
      else if (s.slot === "lunch") part.lunch = s.place;
      else if (s.slot === "dinner") part.dinner = s.place;
      else part.hotel = s.place; // EditDay đã bỏ hotel đêm trước: mọi hotel là của chính ngày đó
    });
    return part;
  });
}

/** Số điểm tham quan đứng trước bữa trưa / tối theo đúng thứ tự người dùng đã sắp (undefined nếu ngày không có bữa đó). */
export function mealPositions({ stops }: EditDay): { lunchAt?: number; dinnerAt?: number } {
  const out: { lunchAt?: number; dinnerAt?: number } = {};
  let n = 0;
  for (const s of stops) {
    if (s.slot === "visit" || s.slot === "extra") n++;
    else if (s.slot === "lunch") out.lunchAt = n;
    else if (s.slot === "dinner") out.dinnerAt = n;
  }
  return out;
}

const extraIds = (d: DayParts) =>
  new Set(d.sights.filter((s) => s.extra).map((s) => s.place.id));
const placesOf = (d: DayParts) => d.sights.map((s) => s.place);

/** Mốc bữa trống của ngày `i`: lunchAnchor / dinnerAnchor (startFrom = hotel ngày trước). */
function mealAnchor(
  parts: DayParts[],
  i: number,
  meal: "lunch" | "dinner",
  duration: Duration,
): TripPlace | null {
  const d = parts[i];
  const a = {
    sights: placesOf(d),
    startFrom: parts[i - 1]?.hotel ?? null,
    duration,
    extra: extraIds(d),
  };
  return meal === "lunch"
    ? lunchAnchor(a)
    : dinnerAnchor({ ...a, lunch: d.lunch });
}

export function addPlace(
  parts: DayParts[],
  place: TripPlace,
  kind: Kind,
  duration: Duration,
): { parts: DayParts[]; error?: string; pinned?: string } {
  const exists = parts.some(
    (d) =>
      [d.lunch, d.dinner, d.hotel].some((p) => p?.id === place.id) ||
      d.sights.some((s) => s.place.id === place.id),
  );
  if (exists) return { parts, error: "Địa điểm đã có trong lộ trình." };

  const next = parts.map((d) => ({ ...d, sights: [...d.sights] }));
  const addSight = (extra: boolean) => {
    next[0].sights.push({ place, extra, locked: false });
    return { parts: next, pinned: place.id };
  };

  if (kind === "visit") return addSight(false);

  if (kind === "food") {
    let best: { day: number; meal: "lunch" | "dinner"; min: number } | null =
      null;
    next.forEach((d, i) => {
      for (const meal of ["lunch", "dinner"] as const) {
        if (d[meal]) continue;
        const anchor = mealAnchor(next, i, meal, duration);
        if (!anchor) continue;
        const min = finite(duration(anchor, place));
        if (!best || min < best.min) best = { day: i, meal, min };
      }
    });
    if (!best) return addSight(true);
    const { day, meal } = best as { day: number; meal: "lunch" | "dinner" };
    next[day][meal] = place;
    return { parts: next };
  }

  // hotel
  if (next.length < 2)
    return { parts, error: "Chuyến 1 ngày không cần chỗ nghỉ." };
  const nights = next.slice(0, -1);
  const empty = nights.filter((d) => !d.hotel);
  if (empty.length) {
    for (const d of empty) d.hotel = place;
    return { parts: next };
  }
  const ref = (d: DayParts) =>
    d.sights.at(-1)?.place ?? d.dinner ?? d.lunch ?? d.hotel!;
  const target = nights.reduce((best, d) =>
    finite(duration(ref(d), place)) < finite(duration(ref(best), place))
      ? d
      : best,
  );
  target.hotel = place;
  return { parts: next };
}

type Sight = DayParts["sights"][number];

export function redistribute(
  parts: DayParts[],
  duration: Duration,
  pinned?: string,
): { parts: DayParts[]; dropped: TripPlace[]; warnings: string[] } {
  const n = parts.length;
  const origDay = new Map<string, number>();
  const origIdx = new Map<string, number>();
  const info = new Map<string, Sight>();
  parts.forEach((d, i) =>
    d.sights.forEach((s, k) => {
      origDay.set(s.place.id, i);
      origIdx.set(s.place.id, k);
      info.set(s.place.id, s);
    }),
  );
  // Danh sách ưu tiên: pinned trước, rồi thứ tự ngày 1 → N
  const list = parts.flatMap((d) => d.sights.map((s) => s.place));
  if (pinned)
    list.sort((a, b) => Number(b.id === pinned) - Number(a.id === pinned));
  const priority = new Map(list.map((p, i) => [p.id, i]));
  const extra = new Set(
    [...info.values()].filter((s) => s.extra).map((s) => s.place.id),
  );

  const planned = planDays(list, n, duration, extra);
  const base = {
    ...planned,
    days: planned.days.map((d) => [...d]),
    dropped: [...planned.dropped],
    warnings: [...planned.warnings],
  };
  const farness = (p: TripPlace, d: TripPlace[]) =>
    d.reduce((sum, q) => sum + (q.id === p.id ? 0 : finite(duration(p, q))), 0);
  const gap = (p: TripPlace, d: TripPlace[]) =>
    Math.min(...d.map((q) => finite(duration(p, q))));
  // Điểm pinned không bao giờ bị bỏ: nếu planDays đã bỏ nó thì đưa về ngày còn chỗ gần nhất, bỏ điểm chưa khóa ít ưu tiên nhất của ngày đó
  const pin = base.dropped.find((p) => p.id === pinned);
  if (pin) {
    base.dropped = base.dropped.filter((p) => p !== pin);
    const rooms = base.days.filter((d) => d.length < MAX_VISITS_PER_DAY);
    const target = (rooms.length ? rooms : base.days).reduce((b, d) =>
      (d.length ? gap(pin, d) : 1e9) < (b.length ? gap(pin, b) : 1e9) ? d : b,
    );
    target.push(pin);
    const droppable = target.filter(
      (p) => p.id !== pinned && !info.get(p.id)!.locked,
    );
    if (droppable.length) {
      const worst = droppable.reduce((b, p) =>
        priority.get(p.id)! > priority.get(b.id)! ? p : b,
      );
      target.splice(target.indexOf(worst), 1);
      base.dropped.push(worst);
    }
    base.dropped.sort((a, b) => priority.get(a.id)! - priority.get(b.id)!);
    base.warnings = base.warnings.filter(
      (w) => !w.startsWith("Chỉ xếp tối đa"),
    );
    if (base.dropped.length) base.warnings.push(droppedWarning(base.dropped));
  }
  const build = (days: TripPlace[][]): DayParts[] =>
    parts.map((d, i) => ({
      ...d,
      sights: days[i].map((p) => ({
        place: p,
        extra: extra.has(p.id),
        locked: info.get(p.id)!.locked,
      })),
    }));

  const anyLocked = [...info.values()].some((s) => s.locked);
  if (!anyLocked)
    return {
      parts: build(base.days),
      dropped: base.dropped,
      warnings: base.warnings,
    };

  // 2. Điểm khóa về đúng ngày; điểm chưa khóa giữ ngày theo base
  const assigned: TripPlace[][] = Array.from({ length: n }, () => []);
  const dropped = base.dropped.filter((p) => !info.get(p.id)!.locked);
  base.days.forEach((d, i) => {
    for (const p of d) if (!info.get(p.id)!.locked) assigned[i].push(p);
  });
  for (const p of list)
    if (info.get(p.id)!.locked) assigned[origDay.get(p.id)!].push(p);

  // 3. Ngày quá MAX_VISITS_PER_DAY: chuyển điểm chưa khóa xa tâm nhất sang ngày còn chỗ gần nhất, không còn chỗ thì bỏ
  const overCap: number[] = [];
  for (let i = 0; i < n; i++) {
    while (assigned[i].length > MAX_VISITS_PER_DAY) {
      const movable = assigned[i].filter((p) => !info.get(p.id)!.locked);
      if (!movable.length) {
        overCap.push(i);
        break;
      }
      const far = movable.reduce((b, p) =>
        farness(p, assigned[i]) > farness(b, assigned[i]) ? p : b,
      );
      const room = assigned
        .map((d, j) => ({ d, j }))
        .filter(({ d, j }) => j !== i && d.length < MAX_VISITS_PER_DAY)
        .sort(
          (a, b) =>
            (a.d.length ? gap(far, a.d) : 1e9) -
            (b.d.length ? gap(far, b.d) : 1e9),
        );
      if (room.length) {
        assigned[i] = assigned[i].filter((p) => p !== far);
        room[0].d.push(far);
        continue;
      }
      const droppable = movable.filter((p) => p.id !== pinned);
      if (!droppable.length) {
        overCap.push(i);
        break;
      }
      const worst = droppable.reduce((b, p) =>
        priority.get(p.id)! > priority.get(b.id)! ? p : b,
      );
      assigned[i] = assigned[i].filter((p) => p !== worst);
      dropped.push(worst);
    }
  }

  // 4. Sắp thứ tự trong ngày: điểm khóa về chỉ số cũ (kẹp), chỗ trống lấp tham lam rồi 2-opt
  const baseOrder = new Map(
    base.days.flatMap((d) => d.map((p, k) => [p.id, k] as const)),
  );
  const days = assigned.map((d) =>
    orderDay(d, info, origIdx, baseOrder, duration),
  );

  dropped.sort((a, b) => priority.get(a.id)! - priority.get(b.id)!);
  const warnings = base.warnings.filter((w) => !w.startsWith("Chỉ xếp tối đa"));
  if (dropped.length) warnings.push(droppedWarning(dropped));
  for (const i of overCap)
    warnings.push(
      `Ngày ${i + 1} có hơn ${MAX_VISITS_PER_DAY} điểm tham quan do điểm đã khóa.`,
    );
  return { parts: build(days), dropped, warnings };
}

function orderDay(
  day: TripPlace[],
  info: Map<string, Sight>,
  origIdx: Map<string, number>,
  baseOrder: Map<string, number>,
  duration: Duration,
): TripPlace[] {
  const L = day.length;
  const slots: (TripPlace | null)[] = Array(L).fill(null);
  const locked = day
    .filter((p) => info.get(p.id)!.locked)
    .sort((a, b) => origIdx.get(a.id)! - origIdx.get(b.id)!);
  for (const p of locked) {
    let pos = Math.min(origIdx.get(p.id)!, L - 1);
    while (pos < L && slots[pos]) pos++;
    if (pos >= L) pos = slots.lastIndexOf(null);
    slots[pos] = p;
  }
  const isFixed = slots.map(Boolean);
  const pool = day
    .filter((p) => !info.get(p.id)!.locked)
    .sort(
      (a, b) =>
        (baseOrder.get(a.id) ?? Infinity) - (baseOrder.get(b.id) ?? Infinity),
    );
  const take = (cmp: (p: TripPlace) => number) => {
    let bi = 0;
    for (let i = 1; i < pool.length; i++)
      if (cmp(pool[i]) < cmp(pool[bi])) bi = i;
    return pool.splice(bi, 1)[0];
  };
  for (let i = 0; i < L; i++) {
    if (slots[i]) continue;
    if (i > 0) {
      const prev = slots[i - 1]!;
      slots[i] = take((p) => finite(duration(prev, p)));
    } else {
      const next = slots.find((s, k) => k > 0 && s);
      slots[i] = next ? take((p) => finite(duration(p, next))) : pool.shift()!;
    }
  }
  const out = slots as TripPlace[];
  const total = (o: TripPlace[]) =>
    o.slice(1).reduce((s, p, i) => s + finite(duration(o[i], p)), 0);
  const free = out.map((_, i) => i).filter((i) => !isFixed[i]);
  for (let improved = true; improved;) {
    improved = false;
    for (let a = 0; a < free.length; a++)
      for (let b = a + 1; b < free.length; b++) {
        const cand = [...out];
        [cand[free[a]], cand[free[b]]] = [cand[free[b]], cand[free[a]]];
        if (total(cand) < total(out)) {
          out.splice(0, L, ...cand);
          improved = true;
        }
      }
  }
  return out;
}

/** Ô trống bữa/đêm của một ngày đã xếp: hiển thị sau stops[after] (-1 = đầu ngày). */
export function computeGaps(
  stops: Stop[],
  day: DayParts,
  isLastDay: boolean,
): Gap[] {
  const gaps: Gap[] = [];
  const start = stops[0]?.slot === "hotel" ? stops[0].place : null;
  const idxOf = (p: TripPlace | null) =>
    p ? stops.findIndex((s) => s.place.id === p.id) : -1;
  const base = {
    sights: placesOf(day),
    startFrom: start,
    duration: estimateMinutes,
    extra: extraIds(day),
  };
  if (!day.lunch) gaps.push({ slot: "lunch", after: idxOf(lunchAnchor(base)) });
  if (!day.dinner)
    gaps.push({
      slot: "dinner",
      after: stops.findLastIndex((s) => s.slot !== "hotel"),
    });
  if (!day.hotel && !isLastDay)
    gaps.push({ slot: "hotel", after: stops.length - 1 });
  return gaps;
}
