// optimizeTrip: sửa lộ trình đã có (thêm địa điểm, tối ưu lại hoặc chỉ xếp lại giờ). Không tìm quán/khách sạn mới, chỉ dùng cái người dùng đã có.
import { z } from "zod";
import type { BuildResult, Leg, Stop, TripDay, TripPlace } from "../types";
import { estimateMinutes, FAR_PICK_MIN, lunchAnchor, dinnerAnchor, scheduleDay, type Duration } from "./arrange";
import type { BuildDeps } from "./build";
import { classify } from "./classify";
import { addPlace, computeGaps, redistribute, toParts, type DayParts, type EditDay } from "./edit";
import { placeDetails, toTripPlace } from "./maps";
import { computeDurationMatrix, computeLegs } from "@/lib/google-routes";

export type OptimizeInput = { mode: "optimize" | "schedule"; title: string; days: EditDay[]; add?: string };
export type OptimizeDeps = Pick<BuildDeps, "placeDetails" | "computeDurationMatrix" | "computeLegs">;
const defaultDeps: OptimizeDeps = { placeDetails, computeDurationMatrix, computeLegs };

const MAX_DAYS = 7;
const MAX_STOPS = 40;
const MAX_MATRIX_POINTS = 25;
const ESTIMATE_WARNING = "Không lấy được thời gian di chuyển thực tế, dùng ước lượng theo khoảng cách.";

const str = z.string().max(500);
const placeSchema = z.object({
  id: z.string().min(1).max(200),
  name: str,
  address: str,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().nullable(),
  reviews: z.number().nullable(),
  photo: z.string().max(1000).nullable(),
  mapsUrl: z.string().max(1000).nullable(),
});
const stopSchema = z.object({
  place: placeSchema,
  slot: z.enum(["visit", "extra", "lunch", "dinner", "hotel"]),
  locked: z.boolean().optional(),
});
export const optimizeInputSchema = z
  .object({
    mode: z.enum(["optimize", "schedule"]),
    title: z.string().max(200),
    days: z.array(z.object({ stops: z.array(stopSchema) })).min(1).max(MAX_DAYS),
    add: z.string().min(1).max(200).optional(),
  })
  .refine((v) => v.days.reduce((n, d) => n + d.stops.length, 0) <= MAX_STOPS, { message: "Quá nhiều điểm dừng" })
  .refine((v) => !v.add || v.mode === "optimize", { message: "Chỉ thêm địa điểm khi tối ưu" }) as z.ZodType<OptimizeInput>;

/** Hàm thời gian từ ma trận Routes của `pts` (giây → phút); cặp thiếu/không tới được thì ước lượng. */
async function matrixDuration(pts: TripPlace[], deps: OptimizeDeps): Promise<Duration> {
  const uniq = [...new Map(pts.map((p) => [p.id, p])).values()].slice(0, MAX_MATRIX_POINTS);
  const m = await deps.computeDurationMatrix(uniq.map((p) => ({ lat: p.lat, lng: p.lng })), "car");
  const at = new Map(uniq.map((p, i) => [p.id, i]));
  return (a, b) => {
    const i = at.get(a.id);
    const j = at.get(b.id);
    const s = i != null && j != null ? m[i][j] : Infinity;
    return Number.isFinite(s) ? s / 60 : estimateMinutes(a, b);
  };
}

export async function optimizeTrip(
  input: OptimizeInput,
  deps: OptimizeDeps = defaultDeps,
): Promise<Extract<BuildResult, { status: "ok" | "error" }>> {
  const warnings: string[] = [];
  const warn = (w: string) => {
    if (!warnings.includes(w)) warnings.push(w);
  };
  let parts = toParts(input.days);
  let pinned: string | undefined;

  // Duration cho cả chuyến (chỉ điểm tham quan/phụ); dùng để thêm điểm và chia lại ngày
  const sightsOf = (ps: DayParts[]) => ps.flatMap((d) => d.sights.map((s) => s.place));
  const globalDuration = async (ps: DayParts[]): Promise<Duration> => {
    const sights = sightsOf(ps);
    if (sights.length > MAX_MATRIX_POINTS) {
      warn("Quá nhiều điểm để tính thời gian di chuyển thực tế, dùng ước lượng theo khoảng cách.");
      return estimateMinutes;
    }
    try {
      return await matrixDuration(sights, deps);
    } catch (e) {
      console.error("optimizeTrip matrix:", e);
      warn(ESTIMATE_WARNING);
      return estimateMinutes;
    }
  };

  if (input.add) {
    const g = await deps.placeDetails(input.add).catch(() => null);
    if (!g?.location) return { status: "error", message: "Không lấy được thông tin địa điểm." };
    const place = toTripPlace(g);
    const kind = classify(g);
    // Gán quán/khách sạn mới theo khoảng cách: cần ma trận gồm cả điểm mới
    const probe = await globalDuration([{ ...parts[0], sights: [...parts[0].sights, { place, extra: false, locked: false }] }, ...parts.slice(1)]);
    const added = addPlace(parts, place, kind, probe);
    if (added.error) return { status: "error", message: added.error };
    parts = added.parts;
    pinned = added.pinned;
  }

  if (input.mode === "optimize") {
    const duration = await globalDuration(parts);
    const r = redistribute(parts, duration, pinned);
    parts = r.parts;
    warnings.push(...r.warnings.filter((w) => !warnings.includes(w)));
  }

  const days: TripDay[] = [];
  for (let d = 0; d < parts.length; d++) {
    const part = parts[d];
    const prevHotel = parts[d - 1]?.hotel ?? null;
    const isLastDay = d === parts.length - 1;
    const sights = part.sights.map((s) => s.place);
    const fixed = [part.lunch, part.dinner, part.hotel, prevHotel].filter((p): p is TripPlace => p != null);
    let duration: Duration = estimateMinutes;
    if (sights.length + fixed.length > 0) {
      try {
        duration = await matrixDuration([...fixed, ...sights], deps);
      } catch (e) {
        console.error("optimizeTrip matrix ngày:", e);
        warn(ESTIMATE_WARNING);
      }
    }
    const extra = new Set(part.sights.filter((s) => s.extra).map((s) => s.place.id));
    const scheduled = scheduleDay({
      dayIndex: d,
      isLastDay,
      sights,
      lunch: part.lunch,
      dinner: part.dinner,
      hotel: part.hotel,
      startFrom: prevHotel,
      duration,
      extra,
    });
    warnings.push(...scheduled.warnings);
    const lockedIds = new Set(part.sights.filter((s) => s.locked).map((s) => s.place.id));
    const stops: Stop[] = scheduled.stops.map((s) => (lockedIds.has(s.place.id) ? { ...s, locked: true } : s));

    let legs: Leg[];
    try {
      legs = await deps.computeLegs(stops.map((s) => ({ lat: s.place.lat, lng: s.place.lng })), "car");
    } catch (e) {
      console.error("optimizeTrip legs:", e);
      legs = stops.slice(1).map(() => null);
      warnings.push(`Ngày ${d + 1}: không tính được quãng đường thực tế.`);
    }

    // Quán xa điểm trước bữa
    const base = { sights, startFrom: prevHotel, duration: estimateMinutes, extra };
    const checks: [TripPlace | null, TripPlace | null][] = [
      [part.lunch, part.lunch ? lunchAnchor(base) : null],
      [part.dinner, part.dinner ? dinnerAnchor({ ...base, lunch: part.lunch }) : null],
    ];
    for (const [meal, anchor] of checks) {
      if (!meal || !anchor) continue;
      const min = Math.round(estimateMinutes(anchor, meal));
      if (min > FAR_PICK_MIN) warnings.push(`${meal.name} cách điểm trước bữa ${min} phút`);
    }

    days.push({
      start: "08:00",
      end: stops.at(-1)?.time ?? "08:00",
      stops,
      legs,
      gaps: computeGaps(stops, part, isLastDay),
    });
  }
  return { status: "ok", itinerary: { title: input.title, days }, warnings };
}
