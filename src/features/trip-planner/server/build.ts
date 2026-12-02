// buildTrip: Place Details → lọc lạc chỗ → ma trận → planDays → (lượt 1) ứng viên quán/chỗ ở cho AI chọn
// → (lượt 2) ma trận có cả quán/chỗ ở → scheduleDay + computeLegs. Quán ăn và chỗ ở do AI chọn, code không tự chọn.
import { computeDurationMatrix, computeLegs, type Point } from "@/lib/google-routes";
import type { BuildResult, Leg, Pick, PickSlot, PlaceCandidate, TripDay, TripPlace } from "../types";
import {
  dinnerAnchor,
  droppedWarning,
  estimateMinutes,
  FAR_PICK_MIN,
  haversineKm,
  lunchAnchor,
  planDays,
  scheduleDayFilled,
  type Duration,
} from "./arrange";
import { classify } from "./classify";
import { computeGaps } from "./edit";
import { type GPlace, placeDetails, searchNearby, textSearchNear, toCandidate, toTripPlace } from "./maps";

export type BuildDeps = {
  placeDetails: (id: string) => Promise<GPlace | null>;
  searchNearby: (c: Point, kind: "restaurant" | "lodging", radiusM: number) => Promise<GPlace[]>;
  textSearchNear: (c: Point, query: string, radiusM: number) => Promise<GPlace[]>;
  computeDurationMatrix: typeof computeDurationMatrix;
  computeLegs: typeof computeLegs;
};
const defaultDeps: BuildDeps = { placeDetails, searchNearby, textSearchNear, computeDurationMatrix, computeLegs };

export type BuildInput = { title: string; days: number; placeIds: string[]; destination: string;
  picks?: Pick[];
  /** Lần gọi arrangeTrip cuối được phép: slot chưa có pick hợp lệ thì tự chọn ứng viên đầu tiên thay vì hỏi lại. */
  finalAttempt?: boolean;
};

const MAX_OUTLIER_KM = 150;
const MAX_MATRIX_POINTS = 25;
const MAX_CANDIDATES = 6;
const MIN_ENOUGH = 3;
const AI_MAX_MIN = 30;
const TEXT_RADII = [
  { radius: 20000, minRating: 3.8, minReviews: 20 },
  { radius: 50000, minRating: 0, minReviews: 0 },
];
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const score = (g: GPlace) => (g.rating ?? 0) * Math.log10((g.userRatingCount ?? 0) + 1);
const located = (g: GPlace) => Boolean(g.location);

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
  // Cảnh báo "bỏ bớt" được tính lại sau khi lấp buổi chiều theo giờ thực tế
  warnings.push(...plan.warnings.filter((w) => w !== droppedWarning(plan.dropped)));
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

    const textCache = new Map<string, Promise<GPlace[]>>();
    const textNear = (c: TripPlace, query: string, radius: number) => {
      const key = `${c.id}|${query}|${radius}`;
      if (!textCache.has(key))
        textCache.set(
          key,
          deps.textSearchNear({ lat: c.lat, lng: c.lng }, query, radius).catch((e) => {
            console.error("buildTrip textSearch:", e);
            return [] as GPlace[];
          }),
        );
      return textCache.get(key)!;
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
      const found = [...own, ...extra];
      // Nearby không đủ: Text Search quanh anchor, bán kính 20 km (lọc nhẹ), nếu vẫn rỗng thì 50 km (không lọc)
      if (found.length < MIN_ENOUGH) {
        const query = isHotel ? "khách sạn" : "nhà hàng";
        const taken = new Set(found.map((g) => g.id));
        for (const { radius, minRating, minReviews: minRev } of TEXT_RADII) {
          if (radius === TEXT_RADII[1].radius && found.length) break;
          const more = (await textNear(anchor, query, radius))
            .filter((g) => {
              if (!located(g) || taken.has(g.id) || sightIds.has(g.id) || g.businessStatus === "CLOSED_PERMANENTLY") return false;
              if (haversineKm(anchor, { lat: g.location!.latitude, lng: g.location!.longitude }) * 1000 > radius) return false;
              return (g.rating ?? 0) >= minRating && (g.userRatingCount ?? 0) >= minRev;
            })
            .sort((a, b) => score(b) - score(a));
          for (const g of more) {
            taken.add(g.id);
            found.push(g);
          }
          if (found.length >= MIN_ENOUGH) break;
        }
      }
      return found.slice(0, MAX_CANDIDATES).map((g) => {
        known.set(g.id, g);
        const km = haversineKm(anchor, { lat: g.location!.latitude, lng: g.location!.longitude });
        return { ...toCandidate(g), distanceKm: Math.round(km * 10) / 10, minutes: Math.round(minutesTo(g)) };
      });
    };

    results = await Promise.all(slotNames.map((s) => candidatesFor(s.type, anchorFor(s))));
  }

  const pickSlot = (i: number): PickSlot => {
    const s = slotNames[i];
    const verb = s.type === "lunch" ? "Ăn trưa gần" : s.type === "dinner" ? "Ăn tối gần" : "Chỗ nghỉ gần";
    return { slot: s.slot, label: `Ngày ${s.day + 1} · ${verb} ${anchorFor(s).name}`, candidates: results[i] };
  };

  // Lượt 1
  if (!input.picks) {
    const slots: PickSlot[] = [];
    slotNames.forEach((s, i) => {
      if (!results[i].length) {
        warnings.push(`Ngày ${s.day + 1}: không tìm được ứng viên cho ${mealName[s.type]}.`);
        return;
      }
      slots.push(pickSlot(i));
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
  const unresolved: number[] = [];
  for (const [i, s] of slotNames.entries()) {
    const id = picks.get(s.slot);
    const label = `Ngày ${s.day + 1}: `;
    if (!results[i].length) {
      // Ở lượt 1 (rơi xuống đây vì không slot nào có ứng viên) đã cảnh báo rồi
      if (input.picks) warnings.push(`${label}không tìm được ứng viên cho ${mealName[s.type]}.`);
      continue;
    }
    if (!id || (!results[i].some((c) => c.placeId === id) && !initialIds.has(id))) {
      unresolved.push(i);
      continue;
    }
    if (s.type !== "hotel" && usedMeals.has(id)) {
      warnings.push(`${label}quán bị trùng, bỏ ${mealName[s.type]}.`);
      continue;
    }
    if (s.type !== "hotel") usedMeals.add(id);
    accepted.push({ i, id });
  }

  // Slot có ứng viên mà chưa có pick hợp lệ: không bỏ bữa, hỏi AI chọn lại (trừ lần gọi cuối: tự chọn ứng viên đầu tiên)
  if (unresolved.length && !input.finalAttempt)
    return { status: "needs_picks", slots: unresolved.map(pickSlot), picked: accepted.length, warnings };
  for (const i of unresolved) {
    const s = slotNames[i];
    const first = results[i].find((c) => s.type === "hotel" || !usedMeals.has(c.placeId)) ?? results[i][0];
    if (s.type !== "hotel") usedMeals.add(first.placeId);
    accepted.push({ i, id: first.placeId });
    warnings.push(`Tự chọn ${first.name} cho ${pickSlot(i).label}`);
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

  // Ma trận Routes thứ hai, có cả quán/chỗ ở đã chọn: giờ đi tới/rời quán là giờ thật, không phải chim bay.
  // Mỗi ngày một ma trận (song song) để không vượt 25 điểm; điểm bị bỏ (dùng để lấp chiều) xếp sau, thiếu chỗ thì dùng ước lượng.
  const dayDuration = await Promise.all(
    plan.days.map(async (daySights, d): Promise<Duration> => {
      const fixed = [
        chosen.get(`d${d + 1}-lunch`),
        chosen.get(`d${d + 1}-dinner`),
        chosen.get(`d${d + 1}-hotel`),
        d > 0 ? chosen.get(`d${d}-hotel`) : undefined,
      ].filter((p): p is TripPlace => p != null);
      if (!fixed.length) return duration;
      const pts = [...new Map([...fixed, ...daySights, ...plan.dropped].map((p) => [p.id, p])).values()].slice(
        0,
        MAX_MATRIX_POINTS,
      );
      try {
        const m = await deps.computeDurationMatrix(pts.map((p) => ({ lat: p.lat, lng: p.lng })), "car");
        const at = new Map(pts.map((p, i) => [p.id, i]));
        return (a, b) => {
          const i = at.get(a.id);
          const j = at.get(b.id);
          const s = i != null && j != null ? m[i][j] : Infinity;
          return Number.isFinite(s) ? s / 60 : duration(a, b);
        };
      } catch (e) {
        console.error("buildTrip matrix (quán/chỗ ở):", e);
        warnings.push(`Ngày ${d + 1}: không lấy được thời gian tới quán/chỗ ở thực tế, dùng ước lượng theo khoảng cách.`);
        return duration;
      }
    }),
  );

  const days: TripDay[] = [];
  let remaining = plan.dropped;
  let prevHotel: TripPlace | null = null;
  for (let d = 0; d < plan.days.length; d++) {
    const hotel = chosen.get(`d${d + 1}-hotel`) ?? null;
    // Giờ thực tế (theo quán/hotel đã có) có thể kết thúc sớm hơn ước lượng của planDays: lấp thêm điểm bị bỏ
    const { stops, warnings: w, remaining: left } = scheduleDayFilled({
      dayIndex: d,
      isLastDay: d === plan.days.length - 1,
      sights: plan.days[d],
      lunch: chosen.get(`d${d + 1}-lunch`) ?? null,
      dinner: chosen.get(`d${d + 1}-dinner`) ?? null,
      hotel,
      startFrom: prevHotel,
      duration: dayDuration[d],
    }, remaining);
    remaining = left;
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
    const gaps = computeGaps(
      stops,
      {
        sights: stops.filter((s) => s.slot === "visit").map((s) => ({ place: s.place, extra: false, locked: false })),
        lunch: chosen.get(`d${d + 1}-lunch`) ?? null,
        dinner: chosen.get(`d${d + 1}-dinner`) ?? null,
        hotel,
      },
      d === plan.days.length - 1,
    );
    days.push({ start: "08:00", end: stops.at(-1)?.time ?? "08:00", stops, legs, gaps });
  }
  if (remaining.length) warnings.push(droppedWarning(remaining));
  return { status: "ok", itinerary: { title: input.title, days }, warnings };
}
