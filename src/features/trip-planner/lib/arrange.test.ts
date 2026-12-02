import { describe, expect, test } from "bun:test";
import type { Place } from "@/features/customer/chat/lib/places";
import { arrangeDays, estimateMatrix } from "./arrange";
import { toMinutes } from "./itinerary";

type Kind = Place["kind"];
const mk = (kind: Kind, id: string, name = id, lat = 10, lng = 106): Place => ({
  kind,
  id,
  name,
  lat,
  lng,
  googlePlaceId: null,
  url: "",
  address: "",
  type: "",
  rating: null,
  reviewCount: null,
  openingHours: null,
  image: null,
});
const dest = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    mk("destination", `d${i + 1}`, `Diem ${i + 1}`),
  );
const rest = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    mk("restaurant", `r${i + 1}`, `Quan ${i + 1}`),
  );
const hotel = (n: number) =>
  Array.from({ length: n }, (_, i) => mk("hotel", `h${i + 1}`, `KS ${i + 1}`));
const fake = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => Math.abs(i - j) * 600),
  );
const run = (places: Place[], days: number) =>
  arrangeDays(places, days, fake(places.length));

describe("arrangeDays", () => {
  test("1 ngay, 3 diem + 2 quan", () => {
    const { days } = run([...dest(3), ...rest(2)], 1);
    expect(days.length).toBe(1);
    const s = days[0].stops;
    expect(s[0].time).toBe("08:00");
    expect(s.filter((x) => x.slot === "lunch").length).toBe(1);
    expect(s.filter((x) => x.slot === "dinner").length).toBe(1);
    expect(s.filter((x) => x.slot === "hotel").length).toBe(0);
    const v = s.filter((x) => x.slot === "visit");
    expect(v.length).toBe(3);
    for (const x of v) expect(x.durationMin).toBe(90);
  });

  test("bua toi khong truoc 18:00", () => {
    const { days } = run([...dest(3), ...rest(2)], 1);
    const dinner = days[0].stops.find((x) => x.slot === "dinner")!;
    expect(toMinutes(dinner.time)).toBeGreaterThanOrEqual(1080);
  });

  test("2 ngay, 6 diem, 4 quan, 1 hotel", () => {
    const { days } = run([...dest(6), ...rest(4), ...hotel(1)], 2);
    expect(days.length).toBe(2);
    for (const d of days)
      expect(d.stops.filter((x) => x.slot === "visit").length).toBe(3);
    expect(days[0].stops.at(-1)!.slot).toBe("hotel");
    expect(days[1].stops[0].slot).toBe("hotel");
    expect(days[1].stops[0].placeId).toBe(days[0].stops.at(-1)!.placeId);
    expect(days[1].stops[0].time).toBe("08:00");
    const meals = days.flatMap((d) =>
      d.stops.filter((x) => x.slot === "lunch" || x.slot === "dinner"),
    );
    expect(meals.length).toBe(4);
    expect(new Set(meals.map((m) => m.placeId)).size).toBe(4);
  });

  test("gioi han 4 diem/ngay", () => {
    const { days, warnings } = run([...dest(6), ...rest(2)], 1);
    const v = days[0].stops.filter((x) => x.slot === "visit");
    expect(v.map((x) => x.placeId)).toEqual(["d1", "d2", "d3", "d4"]);
    expect(
      warnings.some((w) => w.includes("Diem 5") && w.includes("Diem 6")),
    ).toBe(true);
  });

  test("khong co quan", () => {
    const { days, warnings } = run(dest(3), 1);
    expect(
      days[0].stops.some((x) => x.slot === "lunch" || x.slot === "dinner"),
    ).toBe(false);
    expect(warnings.some((w) => w.includes("quán"))).toBe(true);
  });

  test("2 ngay khong hotel", () => {
    const { days, warnings } = run([...dest(4), ...rest(4)], 2);
    expect(days.some((d) => d.stops.some((x) => x.slot === "hotel"))).toBe(
      false,
    );
    expect(warnings.some((w) => w.includes("chỗ ở"))).toBe(true);
  });

  test("it diem hon so ngay", () => {
    const { days, warnings } = run([...dest(2), ...rest(6)], 3);
    expect(days.length).toBe(3);
    expect(warnings.some((w) => w.includes("ít điểm"))).toBe(true);
    expect(days[2].stops.some((x) => x.slot === "lunch")).toBe(true);
    for (const d of days)
      for (const x of d.stops.filter((y) => y.slot === "lunch"))
        expect(toMinutes(x.time)).toBeGreaterThanOrEqual(660);
  });

  test("khong co diem tham quan", () => {
    const { days } = run(rest(2), 1);
    expect(days[0].stops.some((x) => x.slot === "lunch")).toBe(true);
    expect(days[0].stops.some((x) => x.slot === "dinner")).toBe(true);
    for (const x of days[0].stops.filter((y) => y.slot === "lunch"))
      expect(toMinutes(x.time)).toBeGreaterThanOrEqual(660);
  });

  test("quan xa hon 90 phut bi bo qua kem canh bao", () => {
    const places = [...dest(1), ...rest(1)];
    const m = [
      [0, 7200],
      [7200, 0],
    ];
    const { days, warnings } = arrangeDays(places, 1, m);
    expect(
      days[0].stops.some((x) => x.slot === "lunch" || x.slot === "dinner"),
    ).toBe(false);
    expect(
      warnings.some((w) =>
        w.includes("Ngày 1: không có quán trong bán kính 90 phút cho bữa trưa"),
      ),
    ).toBe(true);
    expect(
      warnings.some((w) =>
        w.includes("Ngày 1: không có quán trong bán kính 90 phút cho bữa tối"),
      ),
    ).toBe(true);
  });

  test("canh bao 12 tieng dua tren gio den diem cuoi", () => {
    const places = [...dest(4), ...rest(2)];
    const uniform = (minutes: number) =>
      places.map((_, i) => places.map((_, j) => (i === j ? 0 : minutes * 60)));

    const long = arrangeDays(places, 1, uniform(65));
    const last = long.days[0].stops.at(-1)!;
    expect(toMinutes(last.time)).toBeGreaterThan(1200);
    const w = long.warnings.find((x) => x.includes("kéo dài"));
    expect(w).toBeDefined();
    expect(w).toContain(`08:00–${last.time}`);

    const short = arrangeDays(places, 1, uniform(50));
    expect(short.days[0].stops.at(-1)!.time).toBe("19:10");
    expect(short.warnings.some((x) => x.includes("kéo dài"))).toBe(false);
  });

  test("ma tran co Infinity", () => {
    const places = [...dest(4), ...rest(2), ...hotel(1)];
    const m = fake(places.length).map((r, i) =>
      r.map((v, j) => (i !== j && (i + j) % 3 === 0 ? Infinity : v)),
    );
    const { days } = arrangeDays(places, 2, m);
    for (const d of days)
      for (const s of d.stops) expect(s.time).toMatch(/^\d{2}:\d{2}$/);
  });
});

describe("estimateMatrix", () => {
  test("khoang 10km", () => {
    const m = estimateMatrix([
      { lat: 10, lng: 106 },
      { lat: 10 + 10 / 111.19, lng: 106 },
    ]);
    expect(m[0][1]).toBeGreaterThan(1100);
    expect(m[0][1]).toBeLessThan(1250);
    expect(m[0][0]).toBe(0);
    expect(m[0][1]).toBeCloseTo(m[1][0], 6);
  });
});
