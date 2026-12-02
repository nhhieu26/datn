import { describe, expect, test } from "bun:test";
import { buildTrip, type BuildDeps } from "./build";
import type { GPlace } from "./maps";

const g = (id: string, lat: number, lng: number, types: string[], extra: Partial<GPlace> = {}): GPlace => ({
  id,
  displayName: { text: id },
  formattedAddress: `addr ${id}`,
  location: { latitude: lat, longitude: lng },
  rating: 4.5,
  userRatingCount: 500,
  types,
  ...extra,
});
const sight = (id: string, lat = 10, lng = 106) => g(id, lat, lng, ["tourist_attraction"]);

type Opts = {
  places: GPlace[];
  nearby?: { restaurant?: GPlace[]; lodging?: GPlace[] };
  text?: GPlace[] | ((query: string, radiusM: number) => GPlace[]);
  routesFail?: boolean;
  travelS?: number;
  /** Thời gian (giây) giữa hai điểm trong ma trận Routes; mặc định travelS. */
  travel?: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number;
};
function mkDeps({ places, nearby = {}, text = [], routesFail, travelS = 600, travel }: Opts) {
  const calls = { nearby: [] as string[], text: [] as string[], matrix: 0, matrixSizes: [] as number[], legs: 0, details: [] as string[] };
  const textAll = typeof text === "function" ? [] : text;
  const all = new Map([...places, ...(nearby.restaurant ?? []), ...(nearby.lodging ?? []), ...textAll].map((p) => [p.id, p]));
  const deps: BuildDeps = {
    placeDetails: async (id) => {
      calls.details.push(id);
      if (id === "boom") throw new Error("x");
      return all.get(id) ?? null;
    },
    searchNearby: async (_c, kind, radius) => {
      calls.nearby.push(`${kind}:${radius}`);
      return nearby[kind] ?? [];
    },
    textSearchNear: async (_c, query, radius) => {
      calls.text.push(`${query}:${radius}`);
      return typeof text === "function" ? text(query, radius) : text;
    },
    computeDurationMatrix: async (pts) => {
      calls.matrix++;
      calls.matrixSizes.push(pts.length);
      if (routesFail) throw new Error("routes");
      return pts.map((a, i) => pts.map((b, j) => (i === j ? 0 : travel ? travel(a, b) : travelS)));
    },
    computeLegs: async (pts) => {
      calls.legs++;
      if (routesFail) throw new Error("routes");
      return pts.slice(1).map(() => ({ distanceM: 1000, durationS: 600, polyline: "p" }));
    },
  };
  return { deps, calls };
}
const input = (placeIds: string[], days = 1) => ({ title: "T", days, placeIds, destination: "X" });
const ids = (r: Awaited<ReturnType<typeof buildTrip>>) => {
  if (r.status !== "ok") throw new Error(`status ${r.status}`);
  return r.itinerary.days.map((d) => d.stops.map((s) => `${s.slot}:${s.place.id}`));
};
const nearbyR = (n: number, rating = 4.6, reviews = 300) =>
  Array.from({ length: n }, (_, i) => g(`nr${i}`, 10, 106, ["restaurant"], { rating, userRatingCount: reviews }));

describe("buildTrip phase 1 (needs_picks)", () => {
  test("đủ slot, ngày cuối không có hotel", async () => {
    const places = [sight("s1"), sight("s2"), sight("s3"), sight("s4"), sight("s5")];
    const { deps } = mkDeps({
      places,
      nearby: { restaurant: nearbyR(8), lodging: [g("hn", 10, 106, ["lodging"])] },
    });
    const r = await buildTrip(input(["s1", "s2", "s3", "s4", "s5"], 2), deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots.map((s) => s.slot)).toEqual(["d1-lunch", "d1-dinner", "d1-hotel", "d2-lunch", "d2-dinner"]);
    expect(r.slots[0].label).toStartWith("Ngày 1 · Ăn trưa gần ");
    expect(r.slots.every((s) => s.candidates.length > 0 && s.candidates.length <= 6)).toBe(true);
  });

  test("ứng viên AI đưa đứng trước nearby; lọc rating/review; xếp theo rating*log10", async () => {
    const places = [sight("s1"), g("aiq", 10, 106, ["restaurant"], { rating: 3.0, userRatingCount: 5 })];
    const near = [
      g("low", 10, 106, ["restaurant"], { rating: 3.9, userRatingCount: 900 }),
      g("few", 10, 106, ["restaurant"], { rating: 4.9, userRatingCount: 10 }),
      g("ok1", 10, 106, ["restaurant"], { rating: 4.2, userRatingCount: 100 }),
      g("ok2", 10, 106, ["restaurant"], { rating: 4.8, userRatingCount: 2000 }),
      g("ok3", 10, 106, ["restaurant"], { rating: 4.5, userRatingCount: 400 }),
    ];
    const { deps } = mkDeps({ places, nearby: { restaurant: near } });
    const r = await buildTrip(input(["s1", "aiq"]), deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots[0].candidates.map((c) => c.placeId)).toEqual(["aiq", "ok2", "ok3", "ok1"]);
  });

  test("quán AI đưa cách anchor 40 phút không vào danh sách; ứng viên có distanceKm và minutes", async () => {
    const places = [
      sight("s1"),
      g("aifar", 10.185, 106, ["restaurant"]), // ~20.6 km → ~40 phút
      g("ainear", 10.045, 106, ["restaurant"]), // ~5 km
    ];
    const { deps } = mkDeps({ places, nearby: { restaurant: nearbyR(3) } });
    const r = await buildTrip(input(["s1", "aifar", "ainear"]), deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    for (const slot of r.slots) expect(slot.candidates.map((c) => c.placeId)).not.toContain("aifar");
    const near = r.slots[0].candidates.find((c) => c.placeId === "ainear")!;
    expect(r.slots[0].candidates[0].placeId).toBe("ainear");
    expect(near.distanceKm).toBe(5);
    expect(near.minutes).toBe(10);
    expect(r.slots[0].candidates.every((c) => typeof c.distanceKm === "number" && typeof c.minutes === "number")).toBe(true);
  });

  test("slot không có ứng viên thì không đưa vào slots và có cảnh báo", async () => {
    const { deps } = mkDeps({ places: [sight("s1"), g("aiq", 10, 106, ["restaurant"])] });
    const r = await buildTrip(input(["s1", "aiq"]), deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots.length).toBe(2);
    const r2 = await buildTrip(input(["s1"]), deps);
    expect(r2.status).toBe("ok");
    if (r2.status === "ok") expect(r2.warnings.some((w) => w.includes("bữa trưa"))).toBe(true);
  });
});

describe("buildTrip phase 2 (picks)", () => {
  const places = [sight("s1"), sight("s2"), sight("s3")];
  const near = { restaurant: nearbyR(4), lodging: [g("hn", 10, 106, ["lodging"])] };

  test("dùng đúng quán/hotel đã chọn", async () => {
    const { deps } = mkDeps({ places, nearby: near });
    const r = await buildTrip(
      {
        ...input(["s1", "s2", "s3"], 2),
        picks: [
          { slot: "d1-lunch", placeId: "nr0" },
          { slot: "d1-dinner", placeId: "nr1" },
          { slot: "d1-hotel", placeId: "hn" },
          { slot: "d2-lunch", placeId: "nr2" },
          { slot: "d2-dinner", placeId: "nr3" },
        ],
      },
      deps,
    );
    const days = ids(r);
    expect(days[0].filter((s) => !s.startsWith("visit"))).toEqual(["lunch:nr0", "dinner:nr1", "hotel:hn"]);
    expect(days[1][0]).toBe("hotel:hn");
    expect(days[1].some((s) => s === "lunch:nr2")).toBe(true);
    expect(days[1].some((s) => s.startsWith("hotel") && days[1].at(-1) === s && s !== days[1][0])).toBe(false);
    if (r.status === "ok") for (const d of r.itinerary.days) expect(d.legs.length).toBe(d.stops.length - 1);
  });

  test("slot không chọn thì bỏ và cảnh báo; quán trùng giữ lần đầu", async () => {
    const { deps } = mkDeps({ places, nearby: near });
    const r = await buildTrip(
      {
        ...input(["s1", "s2", "s3"], 1),
        picks: [
          { slot: "d1-lunch", placeId: "nr0" },
          { slot: "d1-dinner", placeId: "nr0" },
        ],
      },
      deps,
    );
    expect(ids(r)[0].filter((s) => !s.startsWith("visit"))).toEqual(["lunch:nr0"]);
    if (r.status === "ok") expect(r.warnings.some((w) => w.includes("trùng"))).toBe(true);

    const bare = mkDeps({ places });
    const r2 = await buildTrip({ ...input(["s1"], 1), picks: [] }, bare.deps);
    expect(ids(r2)[0]).toEqual(["visit:s1"]);
    if (r2.status === "ok") expect(r2.warnings.some((w) => w.includes("bữa trưa"))).toBe(true);
  });

  test("pick cách anchor hơn 45 phút vẫn nhận nhưng cảnh báo", async () => {
    const places = [...[sight("s1"), sight("s2"), sight("s3")], g("farq", 10.3, 106, ["restaurant"])];
    const { deps } = mkDeps({ places, nearby: near });
    const r = await buildTrip({ ...input(["s1", "s2", "s3", "farq"]), finalAttempt: true, picks: [{ slot: "d1-lunch", placeId: "farq" }] }, deps);
    expect(ids(r)[0]).toContain("lunch:farq");
    if (r.status === "ok") expect(r.warnings.some((w) => /^farq cách điểm trước bữa \d+ phút$/.test(w))).toBe(true);
  });

  test("pick không nằm trong ứng viên của slot hoặc placeIds ban đầu bị bỏ kèm cảnh báo", async () => {
    const other = g("stranger", 10, 106, ["restaurant"]);
    const { deps } = mkDeps({ places: [...places, other], nearby: near });
    const picks = [
      { slot: "d1-lunch", placeId: "stranger" },
      { slot: "d1-dinner", placeId: "nr1" },
    ];
    const r = await buildTrip({ ...input(["s1", "s2", "s3"]), picks }, deps);
    // không bỏ bữa: hỏi AI chọn lại đúng slot lỗi
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots.map((s) => s.slot)).toEqual(["d1-lunch"]);
    expect(r.slots[0].candidates.length).toBeGreaterThan(0);
    expect(r.picked).toBe(1);
    // lượt cuối: tự chọn ứng viên đầu tiên và cảnh báo
    const last = await buildTrip({ ...input(["s1", "s2", "s3"]), picks, finalAttempt: true }, deps);
    if (last.status !== "ok") throw new Error(last.status);
    const lunchId = r.slots[0].candidates[0].placeId;
    expect(ids(last)[0]).toContain(`lunch:${lunchId}`);
    expect(ids(last)[0].some((s) => s.includes("stranger"))).toBe(false);
    expect(last.warnings.some((w) => w === `Tự chọn ${lunchId} cho ${r.slots[0].label}`)).toBe(true);
  });

  test("thiếu pick của slot có ứng viên → needs_picks chỉ gồm slot thiếu; đủ pick hợp lệ → ok", async () => {
    const { deps } = mkDeps({ places, nearby: near });
    const r = await buildTrip({ ...input(["s1", "s2", "s3"], 2), picks: [{ slot: "d1-lunch", placeId: "nr0" }] }, deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots.map((s) => s.slot)).toEqual(["d1-dinner", "d1-hotel", "d2-lunch", "d2-dinner"]);
    expect(r.picked).toBe(1);
    const ok = await buildTrip(
      {
        ...input(["s1", "s2", "s3"], 1),
        picks: [
          { slot: "d1-lunch", placeId: "nr0" },
          { slot: "d1-dinner", placeId: "nr1" },
        ],
      },
      deps,
    );
    expect(ok.status).toBe("ok");
  });

  test("slot không có ứng viên chỉ cảnh báo một lần", async () => {
    const { deps } = mkDeps({ places: [sight("s1")] });
    const r = await buildTrip(input(["s1"]), deps);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.warnings.filter((w) => w.includes("bữa trưa")).length).toBe(1);
    const r2 = await buildTrip({ ...input(["s1"]), picks: [] }, deps);
    if (r2.status !== "ok") throw new Error(r2.status);
    expect(r2.warnings.filter((w) => w.includes("bữa trưa")).length).toBe(1);
  });

  test("call 2 dùng lại GPlace nearby, không gọi placeDetails lại", async () => {
    const { deps, calls } = mkDeps({ places, nearby: near });
    await buildTrip({ ...input(["s1", "s2", "s3"]), finalAttempt: true, picks: [{ slot: "d1-lunch", placeId: "nr0" }] }, deps);
    expect(calls.details).not.toContain("nr0");
  });

  test("Routes lỗi vẫn ok kèm cảnh báo", async () => {
    const { deps } = mkDeps({ places, nearby: near, routesFail: true });
    const r = await buildTrip({ ...input(["s1", "s2", "s3"]), finalAttempt: true, picks: [{ slot: "d1-lunch", placeId: "nr0" }] }, deps);
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.warnings.length).toBeGreaterThan(0);
      expect(r.itinerary.days[0].legs.every((l) => l === null)).toBe(true);
    }
  });
});

describe("buildTrip lượt 2 dùng thời gian Routes cho quán/chỗ ở", () => {
  // Quán đứng gần như cùng chỗ (chim bay ~0 phút) nhưng đường thật mất 2 giờ
  const R = { lat: 10.0005, lng: 106 };
  const isR = (p: { lat: number }) => p.lat === R.lat;
  const travel = (a: { lat: number }, b: { lat: number }) => (isR(a) || isR(b) ? 7200 : 0);
  const places = [sight("s1"), sight("s2"), sight("s3"), sight("s4")];
  const near = { restaurant: [g("rr", R.lat, R.lng, ["restaurant"])] };

  test("chặng tới/rời quán lấy từ ma trận Routes gồm cả quán, không dùng ước lượng chim bay", async () => {
    const { deps, calls } = mkDeps({ places, nearby: near, travel });
    const r = await buildTrip({ ...input(["s1", "s2", "s3", "s4"]), finalAttempt: true, picks: [{ slot: "d1-lunch", placeId: "rr" }] }, deps);
    if (r.status !== "ok") throw new Error(r.status);
    const stops = r.itinerary.days[0].stops;
    const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
    const i = stops.findIndex((s) => s.slot === "lunch");
    expect(i).toBeGreaterThan(0);
    const prev = stops[i - 1];
    expect(toMin(stops[i].time) - (toMin(prev.time) + prev.durationMin)).toBeGreaterThanOrEqual(120);
    if (stops[i + 1]) expect(toMin(stops[i + 1].time) - (toMin(stops[i].time) + stops[i].durationMin)).toBeGreaterThanOrEqual(120);
    // Lượt 2 gọi thêm ma trận có cả điểm tham quan và quán
    expect(calls.matrixSizes.at(-1)).toBe(5);
  });

  test("ma trận lượt 2 lỗi → vẫn ok, dùng ước lượng và cảnh báo", async () => {
    const { deps } = mkDeps({ places, nearby: near, travel });
    let n = 0;
    const base = deps.computeDurationMatrix;
    deps.computeDurationMatrix = async (pts, mode) => {
      if (n++ > 0) throw new Error("routes");
      return base(pts, mode);
    };
    const r = await buildTrip({ ...input(["s1", "s2", "s3", "s4"]), finalAttempt: true, picks: [{ slot: "d1-lunch", placeId: "rr" }] }, deps);
    expect(r.status).toBe("ok");
    if (r.status === "ok") expect(r.warnings.some((w) => w.includes("ước lượng"))).toBe(true);
  });
});

describe("buildTrip chung", () => {
  test("id trùng và id lạ", async () => {
    const { deps, calls } = mkDeps({ places: [sight("s1")] });
    const r = await buildTrip({ ...input(["s1", "s1", "nope", "boom"]), picks: [] }, deps);
    expect(calls.details.filter((d) => d === "s1").length).toBe(1);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.warnings.filter((w) => w.startsWith("Không tìm thấy một địa điểm")).length).toBe(2);
    expect(r.warnings.some((w) => w.includes("nope") || w.includes("boom"))).toBe(false);
  });

  test("outlier 200 km bị bỏ kèm cảnh báo", async () => {
    const { deps } = mkDeps({ places: [sight("s1"), sight("s2", 10.01, 106), sight("far", 12, 106)] });
    const r = await buildTrip({ ...input(["s1", "s2", "far"]), picks: [] }, deps);
    expect(ids(r)[0].join()).not.toContain("far");
    if (r.status === "ok") expect(r.warnings.some((w) => w.startsWith("Bỏ far: cách khu vực chính"))).toBe(true);
  });

  test("không có điểm tham quan hợp lệ → error", async () => {
    const { deps } = mkDeps({ places: [] });
    expect(await buildTrip(input(["a"]), deps)).toEqual({ status: "error", message: "Không có điểm tham quan nào hợp lệ" });
  });

  test("hơn 25 điểm: không gọi ma trận chung, ma trận từng ngày không quá 25 điểm", async () => {
    const places = Array.from({ length: 30 }, (_, i) => sight(`p${i}`, 10 + i * 0.001));
    const { deps, calls } = mkDeps({ places });
    await buildTrip({ ...input(places.map((p) => p.id), 2), picks: [] }, deps);
    expect(calls.matrixSizes.every((n) => n <= 25)).toBe(true);
    expect(calls.matrixSizes).not.toContain(30);
  });
});

describe("buildTrip mở rộng tìm ứng viên (text search)", () => {
  const places = [sight("s1")];
  const textR = (n: number, extra: Partial<GPlace> = {}, lat = 10.1) =>
    Array.from({ length: n }, (_, i) => g(`tx${i}`, lat, 106, ["restaurant"], { rating: 3.9, userRatingCount: 30, ...extra }));

  test("nearby rỗng → dùng text search bán kính 20 km, lọc rating >= 3.8 và reviews >= 20", async () => {
    const text = [
      ...textR(2),
      g("lowr", 10.1, 106, ["restaurant"], { rating: 3.5, userRatingCount: 100 }),
      g("fewr", 10.1, 106, ["restaurant"], { rating: 4.5, userRatingCount: 5 }),
      g("toofar", 10.3, 106, ["restaurant"], { rating: 4.5, userRatingCount: 500 }), // ~33 km
    ];
    const { deps, calls } = mkDeps({ places, text });
    const r = await buildTrip(input(["s1"]), deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots[0].candidates.map((c) => c.placeId).sort()).toEqual(["tx0", "tx1"]);
    expect(calls.text).toContain("nhà hàng:20000");
    expect(calls.text.some((t) => t.endsWith(":50000"))).toBe(false);
  });

  test("khách sạn dùng truy vấn 'khách sạn'", async () => {
    const { deps, calls } = mkDeps({ places, text: (q) => (q === "khách sạn" ? [g("htx", 10.05, 106, ["lodging"])] : []) });
    const r = await buildTrip(input(["s1"], 2), deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots.map((s) => s.slot)).toEqual(["d1-hotel"]);
    expect(calls.text).toContain("khách sạn:20000");
  });

  test("vẫn rỗng → text search 50 km không lọc rating/reviews", async () => {
    const text = (_q: string, radius: number) =>
      radius === 50000 ? [g("wide", 10.3, 106, ["restaurant"], { rating: 3.0, userRatingCount: 2 })] : [];
    const { deps, calls } = mkDeps({ places, text });
    const r = await buildTrip(input(["s1"]), deps);
    if (r.status !== "needs_picks") throw new Error(r.status);
    expect(r.slots[0].candidates.map((c) => c.placeId)).toEqual(["wide"]);
    expect(calls.text).toContain("nhà hàng:50000");
  });

  test("tất cả đều rỗng → bỏ slot và cảnh báo", async () => {
    const { deps } = mkDeps({ places });
    const r = await buildTrip(input(["s1"]), deps);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.warnings.some((w) => w.includes("bữa trưa"))).toBe(true);
  });

  test("text search lỗi không làm hỏng lượt", async () => {
    const { deps } = mkDeps({ places });
    deps.textSearchNear = async () => {
      throw new Error("boom");
    };
    const r = await buildTrip(input(["s1"]), deps);
    expect(r.status).toBe("ok");
  });
});

describe("buildTrip lấp buổi chiều khi bữa ăn thiếu", () => {
  test("ngày thực tế kết thúc 15:15 (không có bữa) nhận điểm bị bỏ gần cuối", async () => {
    // 25 phút giữa các điểm. Ước lượng có bữa trưa: 4 điểm xong 16:15, điểm 5 xong 17:50 > 17:30 → s5 bị bỏ.
    // Thực tế không có quán nào (không ứng viên) → 4 điểm xong 15:15, s5 xếp thêm vẫn xong 16:50.
    const places = ["s1", "s2", "s3", "s4", "s5"].map((id) => sight(id));
    const { deps } = mkDeps({ places, travelS: 25 * 60 });
    const r = await buildTrip(input(["s1", "s2", "s3", "s4", "s5"]), deps);
    if (r.status !== "ok") throw new Error(r.status);
    expect(ids(r)[0].filter((s) => s.startsWith("visit")).length).toBe(5);
    expect(r.warnings.some((w) => w.includes("bỏ bớt"))).toBe(false);
  });
});

describe("buildTrip gaps", () => {
  test("buildTrip sinh gaps cho bữa không có ứng viên", async () => {
    const { deps } = mkDeps({ places: [sight("s1"), sight("s2")] });
    const r = await buildTrip(input(["s1", "s2"]), deps);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.itinerary.days[0].gaps?.map((x) => x.slot)).toEqual(["lunch", "dinner"]);
  });
});
