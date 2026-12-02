import { describe, expect, test } from "bun:test";
import type { GPlace } from "@/features/trip-planner/server/maps";
import { showPlaces } from "./show-places";

const gp = (id: string, extra: Partial<GPlace> = {}): GPlace => ({
  id,
  displayName: { text: `Tên ${id}` },
  formattedAddress: `Địa chỉ ${id}`,
  location: { latitude: 20.25, longitude: 105.91 },
  rating: 4.6,
  userRatingCount: 120,
  businessStatus: "OPERATIONAL",
  photos: [{ name: `places/${id}/photos/ph1` }],
  googleMapsUri: `https://maps.google.com/?cid=${id}`,
  primaryTypeDisplayName: { text: "Nhà hàng đặc sản" },
  ...extra,
});

describe("showPlaces", () => {
  test("khử trùng placeId giữ thứ tự đầu tiên & kind, giới hạn tối đa 5 mục", async () => {
    const requested: string[] = [];
    const res = await showPlaces(
      [
        { placeId: "p1", kind: "restaurant" },
        { placeId: "p2", kind: "hotel" },
        { placeId: "p1", kind: "destination" },
        { placeId: "p3", kind: "destination" },
        { placeId: "p4", kind: "restaurant" },
        { placeId: "p5", kind: "hotel" },
        { placeId: "p6", kind: "destination" },
      ],
      {
        placeDetails: async (id) => {
          requested.push(id);
          return gp(id);
        },
      },
    );

    expect(requested).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.places.map((p) => [p.id, p.kind])).toEqual([
        ["p1", "restaurant"],
        ["p2", "hotel"],
        ["p3", "destination"],
        ["p4", "restaurant"],
        ["p5", "hotel"],
      ]);
    }
  });

  test("bỏ địa điểm CLOSED_PERMANENTLY, thiếu location, null hoặc lỗi", async () => {
    const res = await showPlaces(
      [
        { placeId: "closed", kind: "restaurant" },
        { placeId: "noloc", kind: "hotel" },
        { placeId: "missing", kind: "destination" },
        { placeId: "err", kind: "restaurant" },
        { placeId: "ok", kind: "restaurant" },
      ],
      {
        placeDetails: async (id) => {
          if (id === "closed") return gp(id, { businessStatus: "CLOSED_PERMANENTLY" });
          if (id === "noloc") return gp(id, { location: undefined });
          if (id === "missing") return null;
          if (id === "err") throw new Error("network");
          return gp(id);
        },
      },
    );

    expect(res.status).toBe("ok");
    if (res.status === "ok") {
      expect(res.places.map((p) => p.id)).toEqual(["ok"]);
    }
  });

  test("fallback type theo kind và fallback URL Google Maps khi thiếu googleMapsUri", async () => {
    const res = await showPlaces(
      [
        { placeId: "p1", kind: "hotel" },
        { placeId: "p2", kind: "destination" },
      ],
      {
        placeDetails: async (id) =>
          gp(id, {
            displayName: { text: "Chùa Bái Đính" },
            primaryTypeDisplayName: undefined,
            googleMapsUri: undefined,
            rating: undefined,
            userRatingCount: undefined,
            photos: undefined,
          }),
      },
    );

    expect(res).toEqual({
      status: "ok",
      places: [
        {
          id: "p1",
          kind: "hotel",
          name: "Chùa Bái Đính",
          address: "Địa chỉ p1",
          type: "Khách sạn",
          lat: 20.25,
          lng: 105.91,
          rating: null,
          reviewCount: null,
          photo: null,
          url: "https://www.google.com/maps/search/?api=1&query=Ch%C3%B9a%20B%C3%A1i%20%C4%90%C3%ADnh&query_place_id=p1",
        },
        {
          id: "p2",
          kind: "destination",
          name: "Chùa Bái Đính",
          address: "Địa chỉ p2",
          type: "Điểm tham quan",
          lat: 20.25,
          lng: 105.91,
          rating: null,
          reviewCount: null,
          photo: null,
          url: "https://www.google.com/maps/search/?api=1&query=Ch%C3%B9a%20B%C3%A1i%20%C4%90%C3%ADnh&query_place_id=p2",
        },
      ],
    });
  });

  test("trả về error khi không còn địa điểm hợp lệ nào", async () => {
    const res = await showPlaces([{ placeId: "p1", kind: "hotel" }], {
      placeDetails: async () => null,
    });
    expect(res).toEqual({ status: "error", message: "Không lấy được thông tin địa điểm hợp lệ." });
  });
});
