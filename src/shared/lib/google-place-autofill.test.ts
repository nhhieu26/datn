import { describe, expect, test } from "bun:test";
import { placeAutofillFields, toPlaceAutofill } from "./google-place-autofill";

const fakePlace = (extra: Record<string, unknown> = {}) =>
  ({
    id: "p1",
    displayName: "Quán A",
    formattedAddress: "1 Đường B, Đà Nẵng",
    location: { lat: () => 16, lng: () => 108 },
    photos: [],
    ...extra,
  }) as unknown as google.maps.places.Place;

describe("toPlaceAutofill facts", () => {
  test("thuộc tính boolean true → nhãn tiếng Việt", () => {
    const yes = toPlaceAutofill(fakePlace({ servesDinner: true }));
    expect(yes?.facts.attributes).toContain("Phục vụ bữa tối");
    expect(toPlaceAutofill(fakePlace({ servesDinner: false }))?.facts.attributes).not.toContain("Phục vụ bữa tối");
    expect(toPlaceAutofill(fakePlace({ servesDinner: null }))?.facts.attributes).not.toContain("Phục vụ bữa tối");
  });

  test("parkingOptions", () => {
    const free = toPlaceAutofill(fakePlace({ parkingOptions: { freeParkingLot: true } }));
    expect(free?.facts.attributes).toContain("Đỗ xe miễn phí");
    const freeJs = toPlaceAutofill(fakePlace({ parkingOptions: { hasFreeParkingLot: true } }));
    expect(freeJs?.facts.attributes).toContain("Đỗ xe miễn phí");
    const paid = toPlaceAutofill(fakePlace({ parkingOptions: { hasPaidParkingLot: true } }));
    expect(paid?.facts.attributes).toContain("Có chỗ đỗ xe");
    expect(paid?.facts.attributes).not.toContain("Đỗ xe miễn phí");
  });

  test("review: tối đa 5, cắt 500 ký tự, bỏ rỗng", () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ originalText: `r${i}` }));
    expect(toPlaceAutofill(fakePlace({ reviews: many }))?.facts.reviews).toHaveLength(5);
    const long = toPlaceAutofill(fakePlace({ reviews: [{ originalText: "a".repeat(800) }] }));
    expect(long?.facts.reviews[0]).toHaveLength(500);
    const mixed = toPlaceAutofill(
      fakePlace({ reviews: [{ originalText: null, text: null }, { text: "  " }, { text: "ngon" }] }),
    );
    expect(mixed?.facts.reviews).toEqual(["ngon"]);
  });

  test("không có trường mới → facts rỗng", () => {
    expect(toPlaceAutofill(fakePlace())?.facts).toEqual({
      primaryType: null,
      types: [],
      priceLevel: null,
      attributes: [],
      reviews: [],
    });
  });
});

describe("placeAutofillFields", () => {
  test("destination không lấy review", () => {
    const fields = placeAutofillFields("destination");
    expect(fields).not.toContain("reviews");
    expect(fields).toContain("types");
  });
  test("hotel lấy review và thuộc tính", () => {
    const fields = placeAutofillFields("hotel");
    expect(fields).toContain("reviews");
    expect(fields).toContain("servesDinner");
    expect(fields).toContain("priceLevel");
  });
});
