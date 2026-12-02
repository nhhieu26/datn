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
function mkDeps(places: GPlace[] = [], routesFail = false): OptimizeDeps {
  return {
    placeDetails: async (id) => places.find((p) => p.id === id) ?? null,
    computeDurationMatrix: async (pts) => {
      if (routesFail) throw new Error("routes");
      return pts.map((a, i) => pts.map((_, j) => (i === j ? 0 : 600)));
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
    expect(optimizeInputSchema.safeParse({ ...base, days: Array.from({ length: 8 }, () => ({ stops: [stop] })) }).success).toBe(false);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: Array(41).fill(stop) }] }).success).toBe(false);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: [stop] }] }).success).toBe(true);
    expect(optimizeInputSchema.safeParse({ ...base, days: [{ stops: [stop] }], add: "x" }).success).toBe(false);
  });
});
