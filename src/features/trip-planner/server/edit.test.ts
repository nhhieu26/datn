import { describe, expect, test } from "bun:test";
import type { Stop, TripPlace } from "../types";
import { droppedWarning, estimateMinutes, planDays } from "./arrange";
import { addPlace, computeGaps, redistribute, toParts, type DayParts, type EditDay } from "./edit";

const mk = (id: string, lat = 10, lng = 106): TripPlace => ({
  id,
  name: id,
  address: "",
  lat,
  lng,
  rating: null,
  reviews: null,
  photo: null,
  mapsUrl: null,
});
const duration = estimateMinutes;
const sight = (p: TripPlace, locked = false) => ({ place: p, extra: false, locked });
const day = (over: Partial<DayParts> = {}): DayParts => ({ sights: [], lunch: null, dinner: null, hotel: null, ...over });
const ids = (d: DayParts) => d.sights.map((s) => s.place.id);
const stop = (p: TripPlace, slot: Stop["slot"]): Stop => ({ time: "08:00", slot, durationMin: 60, place: p });

describe("toParts", () => {
  test("toParts tách sights, quán, khách sạn (mọi hotel trong EditDay là của ngày đó)", () => {
    const [a, e, l, d, h1] = ["a", "e", "l", "d", "h1"].map((x) => mk(x));
    const days: EditDay[] = [
      {
        stops: [
          { place: a, slot: "visit", locked: true },
          { place: e, slot: "extra" },
          { place: l, slot: "lunch" },
          { place: d, slot: "dinner" },
          { place: h1, slot: "hotel" },
        ],
      },
    ];
    const [p] = toParts(days);
    expect(p.sights.map((s) => [s.place.id, s.extra, s.locked])).toEqual([
      ["a", false, true],
      ["e", true, false],
    ]);
    expect([p.lunch?.id, p.dinner?.id, p.hotel?.id]).toEqual(["l", "d", "h1"]);
  });

  test("toParts giữ hotel ở đầu EditDay", () => {
    const [p] = toParts([{ stops: [{ place: mk("h"), slot: "hotel" }] }]);
    expect(p.hotel?.id).toBe("h");
  });
});

describe("addPlace", () => {
  test("addPlace từ chối địa điểm đã có", () => {
    const parts = [day({ sights: [sight(mk("a"))] })];
    const r = addPlace(parts, mk("a"), "visit", duration);
    expect(r.error).toBe("Địa điểm đã có trong lộ trình.");
    expect(r.parts).toEqual(parts);
  });

  test("addPlace nhà hàng vào bữa trống gần nhất", () => {
    const a = mk("a", 10, 106);
    const b = mk("b", 11, 107); // ngày 2, xa ngày 1
    const parts = [
      day({ sights: [sight(a)], lunch: mk("l1", 10, 106), dinner: mk("d1", 10, 106), hotel: mk("h1", 10, 106) }),
      day({ sights: [sight(b)], lunch: mk("l2", 11, 107) }),
    ];
    const r = addPlace(parts, mk("q", 11.001, 107.001), "food", duration);
    expect(r.error).toBeUndefined();
    expect(r.parts[1].dinner?.id).toBe("q");
    expect(r.pinned).toBeUndefined();
  });

  test("addPlace nhà hàng thành điểm phụ khi hết bữa trống", () => {
    const parts = [day({ sights: [sight(mk("a"))], lunch: mk("l"), dinner: mk("d") })];
    const r = addPlace(parts, mk("q"), "food", duration);
    expect(r.parts[0].sights.at(-1)).toEqual({ place: mk("q"), extra: true, locked: false });
    expect(r.pinned).toBe("q");
  });

  test("addPlace khách sạn điền mọi đêm trống", () => {
    const parts = [day({ sights: [sight(mk("a"))] }), day({ sights: [sight(mk("b"))] }), day({ sights: [sight(mk("c"))] })];
    const r = addPlace(parts, mk("h"), "hotel", duration);
    expect(r.parts.map((p) => p.hotel?.id)).toEqual(["h", "h", undefined]);
  });

  test("addPlace khách sạn thay đêm gần nhất khi đủ", () => {
    const parts = [
      day({ sights: [sight(mk("a", 10, 106))], hotel: mk("h1", 10, 106) }),
      day({ sights: [sight(mk("b", 12, 108))], hotel: mk("h2", 12, 108) }),
      day({ sights: [sight(mk("c", 14, 110))] }),
    ];
    const r = addPlace(parts, mk("h", 12.01, 108.01), "hotel", duration);
    expect(r.parts.map((p) => p.hotel?.id)).toEqual(["h1", "h", undefined]);
  });

  test("addPlace khách sạn chuyến 1 ngày báo lỗi", () => {
    const r = addPlace([day({ sights: [sight(mk("a"))] })], mk("h"), "hotel", duration);
    expect(r.error).toBe("Chuyến 1 ngày không cần chỗ nghỉ.");
  });
});

describe("redistribute", () => {
  const cluster = (prefix: string, lat: number, n: number) =>
    Array.from({ length: n }, (_, i) => mk(`${prefix}${i + 1}`, lat + i * 0.005, 106));

  test("redistribute không khóa bằng planDays", () => {
    const d1 = [...cluster("a", 10, 3), ...cluster("c", 10.4, 1)];
    const d2 = cluster("b", 11, 3);
    const parts = [day({ sights: d1.map((p) => sight(p)) }), day({ sights: d2.map((p) => sight(p)) })];
    const expected = planDays([...d1, ...d2], 2, duration);
    const r = redistribute(parts, duration);
    expect(r.parts.map(ids)).toEqual(expected.days.map((d) => d.map((p) => p.id)));
    expect(r.dropped.map((p) => p.id)).toEqual(expected.dropped.map((p) => p.id));
  });

  test("redistribute giữ điểm khóa đúng ngày và vị trí", () => {
    const d1 = cluster("a", 10, 4);
    const d2 = cluster("b", 11, 4);
    const parts = [
      day({ sights: d1.map((p, i) => sight(p, i === 1)) }),
      day({ sights: d2.map((p, i) => sight(p, i === 2)) }),
    ];
    const r = redistribute(parts, duration);
    expect(ids(r.parts[0])[1]).toBe("a2");
    expect(ids(r.parts[1])[2]).toBe("b3");
    expect(r.parts[0].sights[1].locked).toBe(true);
    const all = r.parts.flatMap(ids);
    expect(all.length + r.dropped.length).toBe(8);
  });

  test("redistribute kẹp chỉ số điểm khóa khi ngày ngắn đi", () => {
    const near = [mk("s1", 10, 106), mk("s2", 10.002, 106)];
    const far = [mk("s3", 11, 106), mk("s4", 11.002, 106)];
    const locked = mk("s5", 10.004, 106);
    const parts = [
      day({ sights: [...near, ...far].map((p) => sight(p)).concat(sight(locked, true)) }),
      day({ sights: [sight(mk("s6", 11.004, 106))] }),
    ];
    const r = redistribute(parts, duration);
    expect(r.parts[0].sights.length).toBeLessThan(5);
    expect(ids(r.parts[0]).at(-1)).toBe("s5");
    expect(r.parts.flatMap(ids).sort()).toEqual(["s1", "s2", "s3", "s4", "s5", "s6"]);
  });

  test("redistribute không bỏ điểm pinned khi mọi ngày đủ 5 điểm", () => {
    const d1 = cluster("a", 10, 5);
    const d2 = cluster("b", 11, 5);
    const pin = mk("pin", 10.5, 106);
    const parts = [
      day({ sights: [...d1.map((p) => sight(p, p.id === "a1")), sight(pin)] }),
      day({ sights: d2.map((p) => sight(p)) }),
    ];
    const r = redistribute(parts, duration, "pin");
    expect(r.dropped.map((p) => p.id)).not.toContain("pin");
    expect(r.dropped.length).toBeGreaterThan(0);
    expect(r.warnings).toContain(droppedWarning(r.dropped));
    expect(r.parts.flatMap(ids)).toContain("pin");
    expect(r.parts[0].sights.some((s) => s.place.id === "a1" && s.locked)).toBe(true);
    for (const p of r.parts) expect(p.sights.length).toBeLessThanOrEqual(5);
  });

  test("redistribute cảnh báo khi ngày quá 5 điểm vì toàn điểm khóa", () => {
    const six = cluster("a", 10, 6).map((p) => sight(p, true));
    const r = redistribute([day({ sights: six }), day({ sights: [sight(mk("b1", 11, 106))] })], duration);
    expect(r.parts[0].sights.length).toBe(6);
    expect(r.warnings).toContain("Ngày 1 có hơn 5 điểm tham quan do điểm đã khóa.");
  });

  test("redistribute giữ nguyên quán và khách sạn", () => {
    const [l, dn, h] = [mk("l"), mk("d"), mk("h")];
    const parts = [
      day({ sights: cluster("a", 10, 3).map((p) => sight(p)), lunch: l, dinner: dn, hotel: h }),
      day({ sights: cluster("b", 11, 3).map((p) => sight(p, true)), lunch: mk("l2") }),
    ];
    const r = redistribute(parts, duration);
    expect([r.parts[0].lunch, r.parts[0].dinner, r.parts[0].hotel]).toEqual([l, dn, h]);
    expect(r.parts[1].lunch?.id).toBe("l2");
    expect(r.parts[1].dinner).toBeNull();
  });
});

describe("computeGaps", () => {
  test("computeGaps sinh ô trống đúng vị trí", () => {
    const h0 = mk("h0");
    const a = mk("a", 10, 106);
    const b = mk("b", 10.001, 106);
    const stops = [stop(h0, "hotel"), stop(a, "visit"), stop(b, "visit")];
    const sights = [sight(a), sight(b)];
    const gaps = computeGaps(stops, day({ sights }), false);
    expect(gaps.map((g) => g.slot)).toEqual(["lunch", "dinner", "hotel"]);
    expect(gaps[1].after).toBe(2);
    expect(gaps[2].after).toBe(2);
    expect(stops[gaps[0].after]).toBeDefined();
    // ngày cuối: không có gap hotel
    expect(computeGaps(stops, day({ sights }), true).map((g) => g.slot)).toEqual(["lunch", "dinner"]);
    // đủ cả: không gap
    const full = [...stops, stop(mk("l"), "lunch"), stop(mk("d"), "dinner"), stop(mk("h1"), "hotel")];
    expect(computeGaps(full, day({ sights, lunch: mk("l"), dinner: mk("d"), hotel: mk("h1") }), false)).toEqual([]);
  });

  test("computeGaps dinner đặt sau stop cuối không phải hotel", () => {
    const a = mk("a");
    const stops = [stop(mk("h0"), "hotel"), stop(a, "visit"), stop(mk("l"), "lunch"), stop(mk("h1"), "hotel")];
    const gaps = computeGaps(stops, day({ sights: [sight(a)], lunch: mk("l"), hotel: mk("h1") }), false);
    expect(gaps).toEqual([{ slot: "dinner", after: 2 }]);
  });
});
