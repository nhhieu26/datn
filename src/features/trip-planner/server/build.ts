// buildTrip: Place Details → lọc lạc chỗ → ma trận → planDays → (lượt 1) ứng viên quán/chỗ ở cho AI chọn
// → (lượt 2) scheduleDay + computeLegs. Quán ăn và chỗ ở do AI chọn, code không tự chọn.
import { computeDurationMatrix, computeLegs, type Point } from "@/lib/google-routes";
import type { BuildResult, Leg, Pick, PickSlot, PlaceCandidate, TripDay, TripPlace } from "../types";
import {
  dinnerAnchor,
  estimateMinutes,
  haversineKm,
  lunchAnchor,
  planDays,
  scheduleDay,
  type Duration,
} from "./arrange";
import { type GPlace, placeDetails, searchNearby, toCandidate, toTripPlace } from "./maps";

export type BuildDeps = {
  placeDetails: (id: string) => Promise<GPlace | null>;
  searchNearby: (c: Point, kind: "restaurant" | "lodging", radiusM: number) => Promise<GPlace[]>;
  computeDurationMatrix: typeof computeDurationMatrix;
  computeLegs: typeof computeLegs;
};
const defaultDeps: BuildDeps = { placeDetails, searchNearby, computeDurationMatrix, computeLegs };

export type BuildInput = { title: string; days: number; placeIds: string[]; destination: string; picks?: Pick[] };

const MAX_OUTLIER_KM = 150;
const MAX_MATRIX_POINTS = 25;
const MAX_CANDIDATES = 6;
const MIN_ENOUGH = 3;
const AI_MAX_MIN = 30;
const FAR_PICK_MIN = 45;
const FOOD_TYPES = ["restaurant", "cafe", "food", "meal_takeaway", "bakery", "bar"];

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const score = (g: GPlace) => (g.rating ?? 0) * Math.log10((g.userRatingCount ?? 0) + 1);
const located = (g: GPlace) => Boolean(g.location);

type Kind = "visit" | "food" | "hotel";
const classify = (g: GPlace): Kind => {
  const t = g.types ?? [];
  if (t.includes("lodging")) return "hotel";
  if (t.some((x) => FOOD_TYPES.includes(x)) && !t.includes("tourist_attraction")) return "food";
  return "visit";
};

export async function buildTrip(input: BuildInput, deps: BuildDeps = defaultDeps): Promise<BuildResult> {
  const warnings: string[] = [];

  // 1. Place Details (bỏ trùng, song song)
  const unique = [...new Set(input.placeIds)];
  const fetched = await Promise.all(
    unique.map((id) => deps.placeDetails(id).then((g) => g, () => null)),
  );
  const details = new Map<string, GPlace>();
  unique.forEach((id, i) => {
    const g = fetched[i];
    if (g?.location) details.set(id, g);
    else warnings.push("Không tìm thấy một địa điểm, đã bỏ.");
  });

  // 2. Phân loại
  let list = [...details.values()];
  const kindOf = new Map(list.map((g) => [g.id, classify(g)]));

  // 3. Lọc lạc chỗ
  const visits = list.filter((g) => kindOf.get(g.id) === "visit");
  const ref = visits.length ? visits : list;
  if (ref.length) {
    const center = {
      lat: median(ref.map((g) => g.location!.latitude)),
      lng: median(ref.map((g) => g.location!.longitude)),
    };
    list = list.filter((g) => {
      const km = haversineKm(center, { lat: g.location!.latitude, lng: g.location!.longitude });
      if (km <= MAX_OUTLIER_KM) return true;
      warnings.push(`Bỏ ${g.displayName?.text ?? g.id}: cách khu vực chính ${Math.round(km)} km`);
      return false;
    });
  }

  // 4. Cần ít nhất một điểm tham quan
  const sights = list.filter((g) => kindOf.get(g.id) === "visit").map(toTripPlace);
  if (!sights.length) return { status: "error", message: "Không có điểm tham quan nào hợp lệ" };
  const aiFood = list.filter((g) => kindOf.get(g.id) === "food");
  const aiHotels = list.filter((g) => kindOf.get(g.id) === "hotel");

  // 5. Ma trận thời gian giữa các điểm tham quan
  const index = new Map(sights.map((p, i) => [p.id, i]));
  let matrixMin: number[][] | null = null;
  if (sights.length <= MAX_MATRIX_POINTS) {
    try {
      const m = await deps.computeDurationMatrix(sights.map((p) => ({ lat: p.lat, lng: p.lng })), "car");
      matrixMin = m.map((row) => row.map((s) => s / 60));
    } catch (e) {
      console.error("buildTrip matrix:", e);
      warnings.push("Không lấy được thời gian di chuyển thực tế, dùng ước lượng theo khoảng cách.");
    }
  } else {
    warnings.push("Quá nhiều điểm để tính thời gian di chuyển thực tế, dùng ước lượng theo khoảng cách.");
  }
  const duration: Duration = (a, b) => {
    const i = index.get(a.id);
    const j = index.get(b.id);
    return matrixMin && i != null && j != null ? matrixMin[i][j] : estimateMinutes(a, b);
  };

  // 6. Chia ngày
  const plan = planDays(sights, input.days, duration);
  warnings.push(...plan.warnings);
  const anchorOf = plan.days.map((daySights) => {
    const lunch = lunchAnchor({ sights: daySights, startFrom: null, duration }) ?? sights[0];
    const dinner = dinnerAnchor({ sights: daySights, lunch: null, startFrom: null, duration }) ?? lunch;
    return { lunch, dinner };
  });

  const slotNames = plan.days.flatMap((_, d) => [
    { slot: `d${d + 1}-lunch`, day: d, type: "lunch" as const },
    { slot: `d${d + 1}-dinner`, day: d, type: "dinner" as const },
    ...(d < input.days - 1 ? [{ slot: `d${d + 1}-hotel`, day: d, type: "hotel" as const }] : []),
  ]);
  const mealName = { lunch: "bữa trưa", dinner: "bữa tối", hotel: "chỗ nghỉ" } as const;

  // Ứng viên cho từng slot (lượt 1: đưa cho AI; lượt 2: kiểm tra pick hợp lệ)
  const anchorFor = (s: (typeof slotNames)[number]) => (s.type === "lunch" ? anchorOf[s.day].lunch : anchorOf[s.day].dinner);
  const sightIds = new Set(sights.map((p) => p.id));
  let results: PlaceCandidate[][];
  const known = new Map<string, GPlace>(); // GPlace của ứng viên, lượt 2 dùng lại thay vì gọi placeDetails
  {
    const nearbyCache = new Map<string, Promise<GPlace[]>>();
    const nearby = (c: TripPlace, kind: "restaurant" | "lodging", radius: number) => {
      const key = `${c.id}|${kind}|${radius}`;
      if (!nearbyCache.has(key))
        nearbyCache.set(
          key,
          deps.searchNearby({ lat: c.lat, lng: c.lng }, kind, radius).catch((e) => {
            console.error("buildTrip nearby:", e);
            return [] as GPlace[];
          }),
        );
      return nearbyCache.get(key)!;
    };

    const candidatesFor = async (type: "lunch" | "dinner" | "hotel", anchor: TripPlace): Promise<PlaceCandidate[]> => {
      const isHotel = type === "hotel";
      const pool = isHotel ? aiHotels : aiFood;
      const minutesTo = (g: GPlace) => estimateMinutes(anchor, toTripPlace(g));
      const own = pool.filter((g) => minutesTo(g) <= AI_MAX_MIN).sort((a, b) => minutesTo(a) - minutesTo(b));
      const minReviews = isHotel ? 30 : 50;
      const radii = isHotel ? [5000, 15000] : [3000, 10000];
      const kind = isHotel ? "lodging" : "restaurant";
      const seen = new Set(own.map((g) => g.id));
      let extra: GPlace[] = [];
      for (const radius of radii) {
        extra = (await nearby(anchor, kind, radius))
          .filter(
            (g) =>
              located(g) &&
              !seen.has(g.id) &&
              !sightIds.has(g.id) &&
              g.businessStatus !== "CLOSED_PERMANENTLY" &&
              (g.rating ?? 0) >= 4 &&
              (g.userRatingCount ?? 0) >= minReviews,
          )
          .sort((a, b) => score(b) - score(a));
        if (own.length + extra.length >= MIN_ENOUGH) break;
      }
      return [...own, ...extra].slice(0, MAX_CANDIDATES).map((g) => {
        known.set(g.id, g);
        const km = haversineKm(anchor, { lat: g.location!.latitude, lng: g.location!.longitude });
        return { ...toCandidate(g), distanceKm: Math.round(km * 10) / 10, minutes: Math.round(minutesTo(g)) };
      });
    };

    results = await Promise.all(slotNames.map((s) => candidatesFor(s.type, anchorFor(s))));
  }

  // Lượt 1
  if (!input.picks) {
    const slots: PickSlot[] = [];
    slotNames.forEach((s, i) => {
      const anchor = anchorFor(s);
      if (!results[i].length) {
        warnings.push(`Ngày ${s.day + 1}: không tìm được ứng viên cho ${mealName[s.type]}.`);
        return;
      }
      const verb = s.type === "lunch" ? "Ăn trưa gần" : s.type === "dinner" ? "Ăn tối gần" : "Chỗ nghỉ gần";
      slots.push({
        slot: s.slot,
        label: `Ngày ${s.day + 1} · ${verb} ${anchor.name}`,
        candidates: results[i],
      });
    });
    if (slots.length) return { status: "needs_picks", slots, warnings };
    // Không có ứng viên nào: xếp lịch chỉ với điểm tham quan
  }

  // Lượt 2: dùng quán/chỗ ở AI đã chọn
  const picks = new Map((input.picks ?? []).map((p) => [p.slot, p.placeId]));
  const chosen = new Map<string, TripPlace>();
  const usedMeals = new Set(sights.map((p) => p.id));
  const initialIds = new Set(unique);
  const accepted: { i: number; id: string }[] = [];
  for (const [i, s] of slotNames.entries()) {
    const id = picks.get(s.slot);
    const label = `Ngày ${s.day + 1}: `;
    if (!results[i].length) {
      // Ở lượt 1 (rơi xuống đây vì không slot nào có ứng viên) đã cảnh báo rồi
      if (input.picks) warnings.push(`${label}không tìm được ứng viên cho ${mealName[s.type]}.`);
      continue;
    }
    if (!id) {
      warnings.push(`${label}chưa chọn được ${mealName[s.type]}, đã bỏ.`);
      continue;
    }
    if (!results[i].some((c) => c.placeId === id) && !initialIds.has(id)) {
      warnings.push("Một lựa chọn không nằm trong danh sách ứng viên, đã bỏ.");
      continue;
    }
    if (s.type !== "hotel" && usedMeals.has(id)) {
      warnings.push(`${label}quán bị trùng, bỏ ${mealName[s.type]}.`);
      continue;
    }
    if (s.type !== "hotel") usedMeals.add(id);
    accepted.push({ i, id });
  }

  // Lấy chi tiết các pick song song (ưu tiên GPlace đã có từ ứng viên/placeIds, cache maps lo phần còn lại)
  const placesOfPicks = await Promise.all(
    accepted.map(({ id }) => details.get(id) ?? known.get(id) ?? deps.placeDetails(id).catch(() => null)),
  );
  accepted.forEach(({ i }, k) => {
    const s = slotNames[i];
    const g = placesOfPicks[k];
    if (!g?.location) {
      warnings.push(`Ngày ${s.day + 1}: không lấy được thông tin ${mealName[s.type]}, đã bỏ.`);
      return;
    }
    const place = toTripPlace(g);
    if (s.type !== "hotel") {
      const min = Math.round(estimateMinutes(anchorFor(s), place));
      if (min > FAR_PICK_MIN) warnings.push(`${place.name} cách điểm trước bữa ${min} phút`);
    }
    chosen.set(s.slot, place);
  });

  const days: TripDay[] = [];
  let prevHotel: TripPlace | null = null;
  for (let d = 0; d < plan.days.length; d++) {
    const hotel = chosen.get(`d${d + 1}-hotel`) ?? null;
    const { stops, warnings: w } = scheduleDay({
      dayIndex: d,
      isLastDay: d === plan.days.length - 1,
      sights: plan.days[d],
      lunch: chosen.get(`d${d + 1}-lunch`) ?? null,
      dinner: chosen.get(`d${d + 1}-dinner`) ?? null,
      hotel,
      startFrom: prevHotel,
      duration,
    });
    warnings.push(...w);
    prevHotel = hotel;

    let legs: Leg[];
    try {
      legs = await deps.computeLegs(stops.map((s) => ({ lat: s.place.lat, lng: s.place.lng })), "car");
    } catch (e) {
      console.error("buildTrip legs:", e);
      legs = stops.slice(1).map(() => null);
      warnings.push(`Ngày ${d + 1}: không tính được quãng đường thực tế.`);
    }
    days.push({ start: "08:00", end: stops.at(-1)?.time ?? "08:00", stops, legs });
  }
  return { status: "ok", itinerary: { title: input.title, days }, warnings };
}
