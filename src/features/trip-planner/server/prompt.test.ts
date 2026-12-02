import { describe, expect, test } from "bun:test";
import { summarizeItinerary } from "../lib/format";
import type { Itinerary, Slot, TripDay } from "../types";
import { tripInstructions } from "./prompt";

const stop = (slot: Slot, name: string) => ({
  time: "08:00",
  slot,
  durationMin: 60,
  place: { id: name, name, address: "", lat: 0, lng: 0, rating: null, reviews: null, photo: null, mapsUrl: null },
});
const day = (...stops: ReturnType<typeof stop>[]): TripDay => ({ start: "08:00", end: "21:00", stops, legs: [] });

describe("tripInstructions", () => {
  test("nối lộ trình hiện tại", () => {
    const text = tripInstructions("Ngày 1: A, B");
    expect(text).toContain("\nLộ trình hiện tại (người dùng có thể đã sửa tay):\nNgày 1: A, B");
    expect(text).toContain("suggestPlaces");
  });

  test("không có lộ trình thì không nối", () => {
    expect(tripInstructions()).not.toContain("Lộ trình hiện tại");
  });
});

describe("summarizeItinerary", () => {
  test("lộ trình 2 ngày, bỏ khách sạn đầu ngày", () => {
    const it: Itinerary = {
      title: "t",
      days: [
        day(stop("visit", "A"), stop("visit", "B"), stop("lunch", "X"), stop("extra", "C"), stop("dinner", "Y"), stop("hotel", "Z")),
        day(stop("hotel", "Z"), stop("visit", "D"), stop("lunch", "W")),
      ],
    };
    expect(summarizeItinerary(it)).toBe("Ngày 1: A, B (trưa: X), C (tối: Y) (nghỉ: Z)\nNgày 2: D (trưa: W)");
  });
});
