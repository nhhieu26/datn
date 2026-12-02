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
  routesFail?: boolean;
};
function mkDeps({ places, nearby = {}, routesFail }: Opts) {
  const calls = { nearby: [] as string[], matrix: 0, legs: 0, details: [] as string[] };
  const all = new Map([...places, ...(nearby.restaurant ?? []), ...(nearby.lodging ?? [])].map((p) => [p.id, p]));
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
    computeDurationMatrix: async (pts) => {
      calls.matrix++;
      if (routesFail) throw new Error("routes");
      return pts.map((_, i) => pts.map((_, j) => (i === j ? 0 : 600)));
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

    const r2 = await buildTrip({ ...input(["s1"], 1), picks: [] }, deps);
    expect(ids(r2)[0]).toEqual(["visit:s1"]);
    if (r2.status === "ok") expect(r2.warnings.some((w) => w.includes("bữa trưa"))).toBe(true);
  });

  test("Routes lỗi vẫn ok kèm cảnh báo", async () => {
    const { deps } = mkDeps({ places, nearby: near, routesFail: true });
    const r = await buildTrip({ ...input(["s1", "s2", "s3"]), picks: [{ slot: "d1-lunch", placeId: "nr0" }] }, deps);
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.warnings.length).toBeGreaterThan(0);
      expect(r.itinerary.days[0].legs.every((l) => l === null)).toBe(true);
    }
  });
});

describe("buildTrip chung", () => {
  test("id trùng và id lạ", async () => {
    const { deps, calls } = mkDeps({ places: [sight("s1")] });
    const r = await buildTrip({ ...input(["s1", "s1", "nope", "boom"]), picks: [] }, deps);
    expect(calls.details.filter((d) => d === "s1").length).toBe(1);
    if (r.status !== "ok") throw new Error(r.status);
    expect(r.warnings.filter((w) => w.includes("nope") || w.includes("boom")).length).toBe(2);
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

  test("hơn 25 điểm không gọi ma trận Routes", async () => {
    const places = Array.from({ length: 26 }, (_, i) => sight(`p${i}`, 10 + i * 0.001));
    const { deps, calls } = mkDeps({ places });
    await buildTrip({ ...input(places.map((p) => p.id), 7), picks: [] }, deps);
    expect(calls.matrix).toBe(0);
  });
});
