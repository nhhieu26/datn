import { describe, expect, test } from "bun:test";
import type { TripPlace } from "../types";
import { dinnerAnchor, lunchAnchor, planDays, scheduleDay } from "./arrange";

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
const sights = (n: number) => Array.from({ length: n }, (_, i) => mk(`s${i + 1}`));
// 10 phút giữa hai điểm bất kỳ
const flat = () => 10;
const mins = (t: string) => {
  const m = /^(\d+):(\d+)/.exec(t)!;
  return Number(m[1]) * 60 + Number(m[2]) + (t.includes("(+1)") ? 1440 : 0);
};
const base = { dayIndex: 0, isLastDay: true, lunch: null, dinner: null, hotel: null, startFrom: null, duration: flat };

describe("planDays", () => {
  test("tối đa 4 điểm mỗi ngày, bỏ cuối danh sách và cảnh báo", () => {
    const r = planDays(sights(6), 1, flat);
    expect(r.days[0].length).toBe(4);
    expect(r.dropped.map((p) => p.id)).toEqual(["s5", "s6"]);
    expect(r.warnings).toContain("Chỉ xếp tối đa 4 điểm mỗi ngày, bỏ bớt: s5, s6.");
  });

  test("bắt đầu từ điểm ưu tiên cao nhất, mỗi điểm đúng một lần", () => {
    const r = planDays(sights(7), 2, flat);
    expect(r.days[0][0].id).toBe("s1");
    expect(r.days.flat().map((p) => p.id).sort()).toEqual(sights(7).map((p) => p.id).sort());
    expect(r.days.every((d) => d.length <= 4)).toBe(true);
  });

  test("ít điểm hơn số ngày: ngày trống vẫn tồn tại, có cảnh báo", () => {
    const r = planDays(sights(2), 3, flat);
    expect(r.days.map((d) => d.length)).toEqual([1, 1, 0]);
    expect(r.warnings.some((w) => w.includes("ít điểm"))).toBe(true);
  });

  test("Infinity không ra NaN", () => {
    const r = planDays(sights(5), 2, (a, b) => (a.id === "s1" && b.id === "s2" ? Infinity : 10));
    expect(r.days.flat().length).toBe(5);
  });

  test("chia ngày cân bằng theo thời gian", () => {
    const r = planDays(sights(8), 2, flat);
    expect(r.days.map((d) => d.length)).toEqual([4, 4]);
  });
});

describe("scheduleDay", () => {
  const lunch = mk("L");
  const dinner = mk("D");
  const hotel = mk("H");

  test("1 ngày: 08:00 bắt đầu, trưa >= 11:00, tối >= 18:00, không hotel ở ngày cuối", () => {
    const r = scheduleDay({ ...base, sights: sights(3), lunch, dinner, hotel });
    expect(r.stops[0].time).toBe("08:00");
    const slots = r.stops.map((s) => s.slot);
    expect(slots.filter((s) => s === "lunch").length).toBe(1);
    expect(slots.filter((s) => s === "dinner").length).toBe(1);
    expect(slots).not.toContain("hotel");
    const l = r.stops.find((s) => s.slot === "lunch")!;
    const d = r.stops.find((s) => s.slot === "dinner")!;
    expect(mins(l.time)).toBeGreaterThanOrEqual(660);
    expect(mins(d.time)).toBeGreaterThanOrEqual(1080);
    expect(l.durationMin).toBe(60);
    for (const v of r.stops.filter((s) => s.slot === "visit")) expect(v.durationMin).toBe(90);
  });

  test("ngày không có điểm vẫn có bữa trưa >= 11:00", () => {
    const r = scheduleDay({ ...base, sights: [], lunch, dinner });
    const l = r.stops.find((s) => s.slot === "lunch")!;
    expect(mins(l.time)).toBeGreaterThanOrEqual(660);
    expect(r.stops.some((s) => s.slot === "dinner")).toBe(true);
  });

  test("ngày không phải cuối: kết thúc ở hotel, 0 phút", () => {
    const r = scheduleDay({ ...base, isLastDay: false, sights: sights(2), lunch, dinner, hotel });
    const last = r.stops.at(-1)!;
    expect(last.slot).toBe("hotel");
    expect(last.durationMin).toBe(0);
  });

  test("ngày sau bắt đầu từ hotel đêm trước lúc 08:00", () => {
    const r = scheduleDay({ ...base, dayIndex: 1, sights: sights(1), lunch, dinner, startFrom: hotel });
    expect(r.stops[0]).toMatchObject({ slot: "hotel", time: "08:00", durationMin: 0 });
    expect(r.stops[1].slot).toBe("visit");
  });

  test("bữa trưa chèn sau điểm kết thúc gần 11:30 nhất", () => {
    // 4 điểm: kết thúc 09:40, 11:20, 13:00, 14:40 → trưa sau điểm thứ 2
    const r = scheduleDay({ ...base, sights: sights(4), lunch });
    expect(r.stops.map((s) => s.slot)).toEqual(["visit", "visit", "lunch", "visit", "visit"]);
    expect(lunchAnchor({ sights: sights(4), startFrom: null, duration: flat })?.id).toBe("s2");
  });

  test("dinnerAnchor là điểm cuối cùng trước bữa tối", () => {
    expect(dinnerAnchor({ sights: sights(4), lunch, startFrom: null, duration: flat })?.id).toBe("s4");
    expect(dinnerAnchor({ sights: [], lunch, startFrom: null, duration: flat })?.id).toBe("L");
  });

  test("ngày dài hơn 12 giờ chỉ cảnh báo, không bỏ điểm", () => {
    const r = scheduleDay({ ...base, sights: sights(4), lunch, dinner, duration: () => 120 });
    expect(r.stops.filter((s) => s.slot === "visit").length).toBe(4);
    expect(r.warnings.some((w) => w.includes("12"))).toBe(true);
  });

  test("Infinity không ra giờ NaN (coi như 24 giờ)", () => {
    const r = scheduleDay({ ...base, sights: sights(2), lunch, dinner, duration: () => Infinity });
    for (const s of r.stops) expect(s.time).not.toContain("NaN");
    expect(r.stops.some((s) => s.time.includes("(+1)") || s.time.includes("(+2)"))).toBe(true);
  });

  test("giờ quá 24:00 hiển thị dạng HH:mm (+1)", () => {
    const r = scheduleDay({ ...base, sights: sights(1), dinner, duration: (a) => (a.id === "s1" ? 1000 : 10) });
    expect(r.stops.at(-1)!.time).toMatch(/^\d\d:\d\d \(\+1\)$/);
  });
});
