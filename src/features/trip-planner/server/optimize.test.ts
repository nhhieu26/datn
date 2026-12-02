import { describe, expect, test } from "bun:test";
import type { TripPlace } from "../types";
import type { EditDay } from "./edit";
import type { GPlace } from "./maps";
import { optimizeInputSchema, optimizeTrip, type OptimizeDeps } from "./optimize";

const tp = (id: string, lat = 10, lng = 106): TripPlace => ({
  id, name: id, address: `addr ${id}`, lat, lng, rating: 4.5, reviews: 100, photo: null, mapsUrl: null,
});
const gp = (id: string, types: string[], lat = 10.01, lng = 106): GPlace => ({
  id, displayName: { text: id }, formattedAddress: `addr ${id}`, location: { latitude: lat, longitude: lng },
  rating: 4.5, userRatingCount: 500, types,
});
function mkDeps(
  places: GPlace[] = [],
  routesFail = false,
  travel?: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number,
): OptimizeDeps {
  return {
    placeDetails: async (id) => places.find((p) => p.id === id) ?? null,
    computeDurationMatrix: async (pts) => {
      if (routesFail) throw new Error("routes");
      return pts.map((a, i) => pts.map((_, j) => (i === j ? 0 : travel ? travel(a, pts[j]) : 600)));
    },
    computeLegs: async (pts) => {
      if (routesFail) throw new Error("routes");
      return pts.slice(1).map(() => ({ distanceM: 1000, durationS: 600, polyline: "p" }));
    },
  };
}
const day = (...stops: EditDay["stops"]): EditDay => ({ stops });
const v = (id: string, locked?: boolean) => ({ place: tp(id), slot: "visit" as const, ...(locked ? { locked } : {}) });
const ok = async (p: ReturnType<typeof optimizeTrip>) => {
  const r = await p;
  if (r.status !== "ok") throw new Error(r.status === "error" ? r.message : r.status);
  return r;
};

describe("optimizeTrip", () => {
  test("thêm điểm tham quan và giữ số ngày", async () => {
    const days = [day(v("a"), v("b")), day(v("c"))];
    const r = await ok(optimizeTrip({ mode: "optimize", title: "T", days, add: "n1" }, mkDeps([gp("n1", ["tourist_attraction"])])));
    expect(r.itinerary.days.length).toBe(2);
    const all = r.itinerary.days.flatMap((d) => d.stops.map((s) => s.place.id));
    expect(all).toContain("n1");
  });

  test("không gọi tìm quán khi thiếu bữa; ngày thiếu bữa có gaps", async () => {
    const r = await ok(optimizeTrip({ mode: "schedule", title: "T", days: [day(v("a"), v("b"))] }, mkDeps()));
    expect(r.itinerary.days[0].gaps?.map((g) => g.slot)).toEqual(expect.arrayContaining(["lunch", "dinner"]));
  });

  test("schedule giữ nguyên thứ tự", async () => {
    const r = await ok(optimizeTrip({ mode: "schedule", title: "T", days: [day(v("c"), v("a"), v("b"))] }, mkDeps()));
    expect(r.itinerary.days[0].stops.map((s) => s.place.id)).toEqual(["c", "a", "b"]);
    expect(r.itinerary.days[0].stops[0].time).toBe("08:00");
  });

  test("schedule giữ vị trí bữa ăn theo thứ tự người dùng kéo", async () => {
    const meal = (id: string, slot: "lunch" | "dinner") => ({ place: tp(id), slot });
    // Kéo "c" lên trước bữa trưa và cả bữa tối: không được tự xếp lại theo mốc 11:30 / cuối ngày
    const days = [day(v("a"), v("c", true), meal("l", "lunch"), v("b"), meal("d", "dinner"), v("e"))];
    const r = await ok(optimizeTrip({ mode: "schedule", title: "T", days }, mkDeps()));
    expect(r.itinerary.days[0].stops.map((s) => s.place.id)).toEqual(["a", "c", "l", "b", "d", "e"]);
    const before = [day(meal("l", "lunch"), v("a"), v("b"))];
    const r2 = await ok(optimizeTrip({ mode: "schedule", title: "T", days: before }, mkDeps()));
    expect(r2.itinerary.days[0].stops.map((s) => s.place.id)).toEqual(["l", "a", "b"]);
  });

  test("giữ cờ locked trên stop", async () => {
    const r = await ok(optimizeTrip({ mode: "optimize", title: "T", days: [day(v("a", true), v("b"))] }, mkDeps()));
    const stops = r.itinerary.days[0].stops;
    expect(stops.find((s) => s.place.id === "a")?.locked).toBe(true);
    expect(stops.find((s) => s.place.id === "b")?.locked).toBeUndefined();
  });

  test("báo lỗi khi không lấy được chi tiết địa điểm thêm", async () => {
    const r = await optimizeTrip({ mode: "optimize", title: "T", days: [day(v("a"))], add: "zzz" }, mkDeps());
    expect(r).toEqual({ status: "error", message: "Không lấy được thông tin địa điểm." });
  });

  test("vẫn trả ok khi Routes lỗi", async () => {
    const r = await ok(optimizeTrip({ mode: "optimize", title: "T", days: [day(v("a"), v("b"))] }, mkDeps([], true)));
    expect(r.warnings.some((w) => w.includes("ước lượng"))).toBe(true);
    expect(r.itinerary.days[0].legs.every((l) => l === null)).toBe(true);
  });
});

describe("optimizeInputSchema", () => {
  const stop = { place: tp("a"), slot: "visit" as const };
  test("từ chối 8 ngày và 41 stop", () => {
    const base = { mode: "schedule" as const, title: "T" };
    expect(optimizeInputSchema.safeParse({ ...base, days: Array.from({ length: 8 }, (_, i) => ({ stops: [{ ...stop, place: tp(`p${i}`) }] })) }).success).toBe(false);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: Array.from({ length: 41 }, (_, i) => ({ ...stop, place: tp(`q${i}`) })) }] }).success).toBe(false);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: [stop] }] }).success).toBe(true);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: [stop] }], add: "x" }).success).toBe(false);
  });
  test("từ chối id trùng giữa các điểm không phải hotel, cho phép hotel lặp qua các đêm", () => {
    const base = { mode: "schedule" as const, title: "T" };
    const hotel = { place: tp("h"), slot: "hotel" as const };
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: [stop, stop] }] }).success).toBe(false);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: [stop] }, { stops: [{ ...stop, slot: "lunch" as const }] }] }).success).toBe(false);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: [stop, hotel] }, { stops: [{ ...stop, place: tp("b") }, hotel] }] }).success).toBe(true);
  });
});

describe("optimizeTrip (bổ sung)", () => {
  const slotOf = (r: Awaited<ReturnType<typeof ok>>, id: string) =>
    r.itinerary.days.flatMap((d) => d.stops).find((s) => s.place.id === id);

  test("thêm nhà hàng vào bữa trống", async () => {
    const days = [day(v("a"), v("b"))];
    const r = await ok(optimizeTrip({ mode: "optimize", title: "T", days, add: "r1" }, mkDeps([gp("r1", ["restaurant"])])));
    const s = slotOf(r, "r1");
    expect(["lunch", "dinner"]).toContain(s?.slot);
  });

  test("thêm khách sạn chuyến 1 ngày báo lỗi", async () => {
    const r = await optimizeTrip({ mode: "optimize", title: "T", days: [day(v("a"))], add: "h1" }, mkDeps([gp("h1", ["lodging"])]));
    expect(r).toEqual({ status: "error", message: "Chuyến 1 ngày không cần chỗ nghỉ." });
  });

  test("từ chối địa điểm đã có", async () => {
    const r = await optimizeTrip({ mode: "optimize", title: "T", days: [day(v("a"))], add: "a" }, mkDeps([gp("a", ["tourist_attraction"])]));
    expect(r).toEqual({ status: "error", message: "Địa điểm đã có trong lộ trình." });
  });

  test("giữ điểm khóa đúng ngày khi chia lại", async () => {
    // d sát a, b nhưng xa c; d khóa ở ngày 2 (vị trí 1) thì không được chuyển sang ngày 1
    const near = (lat: number) => (lat < 10.1 ? 1 : 2);
    const travel = (a: { lat: number }, b: { lat: number }) => (near(a.lat) === near(b.lat) ? 300 : 7200);
    const at = (id: string, lat: number, locked = false) => ({ place: tp(id, lat), slot: "visit" as const, ...(locked ? { locked } : {}) });
    const days = [day(at("a", 10), at("b", 10.001)), day(at("c", 10.5), at("d", 10.002, true))];
    const r = await ok(optimizeTrip({ mode: "optimize", title: "T", days }, mkDeps([], false, travel)));
    const ids = r.itinerary.days[1].stops.map((s) => s.place.id);
    expect(ids).toContain("d");
    expect(ids.indexOf("d")).toBe(1);
    expect(r.itinerary.days[1].stops[1].locked).toBe(true);
  });

  test("điểm phụ 60 phút", async () => {
    const days = [day(v("a"), { place: tp("e"), slot: "extra" })];
    const r = await ok(optimizeTrip({ mode: "schedule", title: "T", days }, mkDeps()));
    const s = slotOf(r, "e");
    expect(s?.slot).toBe("extra");
    expect(s?.durationMin).toBe(60);
  });

  test("cảnh báo quán xa", async () => {
    const days = [day(v("a"), v("b"), { place: tp("far", 10.5, 106), slot: "lunch" })];
    const r = await ok(optimizeTrip({ mode: "schedule", title: "T", days }, mkDeps()));
    expect(r.warnings.some((w) => w.includes("far"))).toBe(true);
  });
});

describe("optimizeTrip (số lần gọi Routes)", () => {
  const counted = (places: GPlace[] = []) => {
    const deps = mkDeps(places);
    let calls = 0;
    const inner = deps.computeDurationMatrix;
    deps.computeDurationMatrix = async (...a) => {
      calls++;
      return inner(...a);
    };
    return { deps, calls: () => calls };
  };
  const full = [
    day(v("a"), v("b"), { place: tp("l1"), slot: "lunch" }, { place: tp("h1"), slot: "hotel" }),
    day(v("c"), { place: tp("d2"), slot: "dinner" }),
  ];
  test.each([
    ["optimize", undefined],
    ["optimize", "n1"],
    ["optimize", "r1"],
    ["schedule", undefined],
  ] as const)("%s add=%s gọi ma trận đúng một lần", async (mode, add) => {
    const { deps, calls } = counted([gp("n1", ["tourist_attraction"]), gp("r1", ["restaurant"])]);
    await ok(optimizeTrip({ mode, title: "T", days: full, add }, deps));
    expect(calls()).toBe(1);
  });
  test("quá 25 điểm: không gọi ma trận, có cảnh báo ước lượng", async () => {
    const { deps, calls } = counted();
    const many = [day(...Array.from({ length: 13 }, (_, i) => v(`x${i}`))), day(...Array.from({ length: 13 }, (_, i) => v(`y${i}`)))];
    const r = await ok(optimizeTrip({ mode: "schedule", title: "T", days: many }, deps));
    expect(calls()).toBe(0);
    expect(r.warnings.some((w) => w.includes("ước lượng"))).toBe(true);
  });
});
