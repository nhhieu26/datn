import { describe, expect, test } from "bun:test";
import { toParts } from "../server/edit";
import type { TripChatMessage } from "../server/tools";
import type { Itinerary, Slot, Stop, TripDay, TripPlace } from "../types";
import {
  canRemove,
  hasPlace,
  isLeadingHotel,
  isStaleResponse,
  migrateTrip,
  moveStop,
  pendingItinerary,
  removeStop,
  toEditDays,
  toggleLock,
} from "./edit-client";
import type { Trip } from "./storage";

const place = (id: string): TripPlace => ({ id, name: `Tên ${id}`, address: "", lat: 10, lng: 106, rating: null, reviews: null, photo: null, mapsUrl: null });
const stop = (id: string, slot: Slot = "visit"): Stop => ({ time: "08:00", slot, durationMin: 60, place: place(id) });
const day = (stops: Stop[]): TripDay => ({ start: "08:00", end: "20:00", stops, legs: [] });
// Ngày 1: a, lunch, b, hotel h1. Ngày 2: hotel h1 (đêm trước), c, dinner d
const itinerary: Itinerary = {
  title: "T",
  days: [day([stop("a"), stop("l1", "lunch"), stop("b"), stop("h1", "hotel")]), day([stop("h1", "hotel"), stop("c"), stop("d", "dinner")])],
};
const ids = (days: { stops: { place: TripPlace }[] }[]) => days.map((d) => d.stops.map((s) => s.place.id));

const arrange = (callId: string, it: Itinerary, state = "output-available", status = "ok") =>
  ({
    type: "tool-arrangeTrip",
    toolCallId: callId,
    state,
    input: {},
    output: status === "ok" ? { status: "ok", itinerary: it, warnings: ["w"] } : { status: "error", message: "x" },
  }) as unknown as TripChatMessage["parts"][number];
const msg = (id: string, ...parts: TripChatMessage["parts"]): TripChatMessage => ({ id, role: "assistant", parts }) as TripChatMessage;
const textMsg = (id: string) => msg(id, { type: "text", text: "xin chào" });

describe("pendingItinerary", () => {
  test("bỏ qua kết quả đã áp", () => {
    expect(pendingItinerary([msg("1", arrange("c1", itinerary))], "c1")).toBeNull();
  });
  test("trả kết quả arrangeTrip mới", () => {
    const r = pendingItinerary([msg("1", arrange("c1", itinerary)), msg("2", arrange("c2", itinerary))], "c1");
    expect(r).toEqual({ callId: "c2", itinerary, warnings: ["w"] });
  });
  test("không coi tin nhắn không có arrangeTrip là lộ trình mới", () => {
    expect(pendingItinerary([msg("1", arrange("c1", itinerary)), textMsg("2")], "c1")).toBeNull();
  });
  test("bỏ qua arrangeTrip lỗi hoặc chưa xong", () => {
    expect(pendingItinerary([msg("1", arrange("c1", itinerary, "output-available", "error"))], null)).toBeNull();
    expect(pendingItinerary([msg("1", arrange("c1", itinerary, "input-available"))], null)).toBeNull();
  });
});

describe("migrateTrip", () => {
  const base = { id: "t", title: "T", itinerary, warnings: [], createdAt: 0, updatedAt: 0 };
  test("đặt appliedCallId cho trip cũ", () => {
    const old = { ...base, messages: [msg("1", arrange("c1", itinerary)), msg("2", arrange("c2", itinerary))] } as unknown as Trip;
    expect(migrateTrip(old).appliedCallId).toBe("c2");
  });
  test("trip cũ không có arrangeTrip -> null; trip đã có trường thì giữ", () => {
    expect(migrateTrip({ ...base, messages: [textMsg("1")] } as unknown as Trip).appliedCallId).toBeNull();
    const t = { ...base, messages: [msg("1", arrange("c1", itinerary))], appliedCallId: "x" } as Trip;
    expect(migrateTrip(t).appliedCallId).toBe("x");
  });
});

describe("sửa dữ liệu", () => {
  test("toEditDays bỏ hotel đầu ngày", () => {
    expect(ids(toEditDays(itinerary))).toEqual([["a", "l1", "b", "h1"], ["c", "d"]]);
  });
  test("removeStop xóa đúng stop theo chỉ số hiển thị", () => {
    expect(ids(removeStop(toEditDays(itinerary), 1, 1, itinerary))).toEqual([["a", "l1", "b", "h1"], ["d"]]);
    expect(ids(removeStop(toEditDays(itinerary), 0, 1, itinerary))[0]).toEqual(["a", "b", "h1"]);
  });
  test("moveStop sang ngày khác và tự khóa", () => {
    const r = moveStop(toEditDays(itinerary), { di: 0, si: 0 }, { di: 1, si: 2 }, itinerary);
    expect(ids(r)).toEqual([["l1", "b", "h1"], ["c", "a", "d"]]);
    expect(r[1].stops[1].locked).toBe(true);
  });
  test("moveStop trong cùng ngày", () => {
    const r = moveStop(toEditDays(itinerary), { di: 0, si: 0 }, { di: 0, si: 2 }, itinerary);
    expect(ids(r)[0]).toEqual(["l1", "b", "a", "h1"]);
  });
  test("toggleLock bật tắt", () => {
    const on = toggleLock(toEditDays(itinerary), 1, 1, itinerary);
    expect(on[1].stops[0].locked).toBe(true);
    expect(toggleLock(on, 1, 1, itinerary)[1].stops[0].locked).toBe(false);
  });
});

describe("canRemove / hasPlace", () => {
  const one: Itinerary = { title: "T", days: [day([stop("a"), stop("l", "lunch")])] };
  test("false với điểm tham quan cuối cùng", () => {
    expect(canRemove(one, 0, 0)).toBe(false);
  });
  test("true với quán", () => {
    expect(canRemove(one, 0, 1)).toBe(true);
  });
  test("true khi còn điểm tham quan khác", () => {
    expect(canRemove(itinerary, 0, 0)).toBe(true);
  });
  test("hasPlace", () => {
    expect(hasPlace(itinerary, "c")).toBe(true);
    expect(hasPlace(itinerary, "zz")).toBe(false);
    expect(hasPlace(null, "c")).toBe(false);
  });
});

describe("isStaleResponse", () => {
  test("cũ khi lộ trình đã bị thay, mới khi vẫn là bản đã gửi", () => {
    expect(isStaleResponse(itinerary, itinerary)).toBe(false);
    expect(isStaleResponse(itinerary, { ...itinerary })).toBe(true);
    expect(isStaleResponse(itinerary, null)).toBe(true);
  });
});

describe("hotel đầu ngày / hotel của ngày", () => {
  // Ngày 1 chỉ có hotel h0; ngày 2: h0 (đêm trước) + h1; ngày 3: h1 (đêm trước) + c
  const hotelOnly: Itinerary = {
    title: "T",
    days: [day([stop("h0", "hotel")]), day([stop("h0", "hotel"), stop("h1", "hotel")]), day([stop("h1", "hotel"), stop("c")])],
  };
  test("isLeadingHotel", () => {
    expect(isLeadingHotel(hotelOnly, 0)).toBe(false); // ngày 1: hotel của chính nó
    expect(isLeadingHotel(hotelOnly, 1)).toBe(true);
    expect(isLeadingHotel(hotelOnly, 2)).toBe(true);
    expect(isLeadingHotel(itinerary, 1)).toBe(true);
    expect(isLeadingHotel(itinerary, 0)).toBe(false);
  });
  test("ngày trước chỉ có hotel đầu ngày thì không có hotel riêng", () => {
    const it: Itinerary = { title: "T", days: [day([stop("a"), stop("h0", "hotel")]), day([stop("h0", "hotel")]), day([stop("h0", "hotel"), stop("c")])] };
    expect(isLeadingHotel(it, 1)).toBe(true);
    expect(isLeadingHotel(it, 2)).toBe(false); // ngày 2 không có hotel riêng
  });
  test("hotel khác id với hotel ngày trước không phải hotel đầu ngày", () => {
    const it: Itinerary = { title: "T", days: [day([stop("a"), stop("h0", "hotel")]), day([stop("hx", "hotel"), stop("c")])] };
    expect(isLeadingHotel(it, 1)).toBe(false);
  });
  test("toEditDays -> toParts giữ hotel riêng của ngày", () => {
    const parts = toParts(toEditDays(hotelOnly));
    expect(parts.map((p) => p.hotel?.id ?? null)).toEqual(["h0", "h1", null]);
  });
  test("canRemove true với hotel riêng ngày 1, false với hotel đầu ngày", () => {
    expect(canRemove(hotelOnly, 0, 0)).toBe(true);
    expect(canRemove(hotelOnly, 1, 0)).toBe(false);
    expect(canRemove(hotelOnly, 1, 1)).toBe(true);
  });
});
