import { describe, expect, test } from "bun:test";
import type { Stop, TripDay } from "../types";
import { dayDirectionsUrl } from "./directions";

const stop = (id: string, slot: Stop["slot"] = "visit"): Stop => ({
  time: "08:00",
  slot,
  durationMin: 90,
  place: { id, name: `Tên ${id}`, address: `Địa chỉ ${id}`, lat: 10, lng: 106, rating: null, reviews: null, photo: null, mapsUrl: null },
});
const day = (stops: Stop[]): TripDay => ({ start: "08:00", end: "20:00", stops, legs: [] });

describe("dayDirectionsUrl", () => {
  test("đi qua đúng thứ tự các điểm của ngày, bỏ điểm trùng liền kề", () => {
    const url = dayDirectionsUrl(day([stop("h", "hotel"), stop("a"), stop("a"), stop("l", "lunch"), stop("b"), stop("h", "hotel")]));
    const p = new URL(url!).searchParams;
    expect(p.get("origin_place_id")).toBe("h");
    expect(p.get("waypoint_place_ids")).toBe("a|l|b");
    expect(p.get("destination_place_id")).toBe("h");
    expect(p.get("origin")).toBe("Tên h, Địa chỉ h");
  });

  test("ngày dưới 2 điểm khác nhau → null (không hiện nút)", () => {
    expect(dayDirectionsUrl(day([]))).toBeNull();
    expect(dayDirectionsUrl(day([stop("a"), stop("a")]))).toBeNull();
  });
});
