import { describe, expect, test } from "bun:test";
import { getCards, isMapCard } from "./cards";
import type { ChatPlace } from "./show-places";
import type { ChatMessage } from "./tools";

const place = (i: number, extra: Partial<ChatPlace> = {}): ChatPlace => ({
  id: `id${i}`,
  kind: "restaurant",
  name: `Quán ${i}`,
  address: `Địa chỉ ${i}`,
  type: "Nhà hàng",
  lat: 20 + i * 0.01,
  lng: 105 + i * 0.01,
  rating: 4.5,
  reviewCount: 50,
  photo: `places/id${i}/photos/ph${i}`,
  url: `https://maps.google.com/?cid=${i}`,
  ...extra,
});

describe("getCards", () => {
  test("ghép thẻ Tour + showPlaces, đổi mã ảnh và giới hạn tối đa 5 thẻ", () => {
    const msg: ChatMessage = {
      id: "m1",
      role: "assistant",
      parts: [
        {
          type: "tool-searchTours",
          toolCallId: "t1",
          state: "output-available",
          input: { query: "ninh bình" },
          output: [
            {
              title: "Tour Tràng An",
              url: "/tours/trang-an",
              image: "https://cdn.example.com/tour.jpg",
              province: "Ninh Bình",
              duration: "2N1Đ",
              price: 1500000,
              rating: 4.8,
              reviewCount: 20,
              description: "Khám phá Tràng An",
              itinerary: null,
            },
          ],
        },
        {
          type: "tool-showPlaces",
          toolCallId: "s1",
          state: "output-available",
          input: {
            items: [
              { placeId: "id1", kind: "restaurant" },
              { placeId: "id2", kind: "hotel" },
              { placeId: "id3", kind: "destination" },
              { placeId: "id4", kind: "restaurant" },
              { placeId: "id5", kind: "restaurant" },
            ],
          },
          output: {
            status: "ok",
            places: [
              place(1),
              place(2, { kind: "hotel", photo: null }),
              place(3, { kind: "destination", photo: "invalid-format" }),
              place(4),
              place(5),
            ],
          },
        },
      ],
    };

    const cards = getCards(msg);
    expect(cards).toHaveLength(5);
    expect(cards[0]).toMatchObject({
      kind: "Tour",
      title: "Tour Tràng An",
      url: "/tours/trang-an",
      image: "https://cdn.example.com/tour.jpg",
    });
    expect(isMapCard(cards[0])).toBe(false);

    expect(cards[1]).toMatchObject({
      kind: "Nhà hàng",
      title: "Quán 1",
      url: "https://maps.google.com/?cid=1",
      image: "/api/place-photo/id1/ph1",
      subtitle: "Nhà hàng",
      highlight: "Địa chỉ 1",
      label: "Xem trên Google Maps",
    });
    expect(isMapCard(cards[1])).toBe(true);

    expect(cards[2]).toMatchObject({
      kind: "Khách sạn",
      image: "/image-notfound.png",
    });
    expect(cards[3]).toMatchObject({
      kind: "Điểm đến",
      image: "/image-notfound.png",
    });
  });

  test("bỏ qua showPlaces lỗi hoặc chưa hoàn tất", () => {
    const msg: ChatMessage = {
      id: "m2",
      role: "assistant",
      parts: [
        {
          type: "tool-showPlaces",
          toolCallId: "s1",
          state: "output-available",
          input: { items: [{ placeId: "id1", kind: "hotel" }] },
          output: { status: "error", message: "Lỗi" },
        },
        {
          type: "tool-showPlaces",
          toolCallId: "s2",
          state: "input-available",
          input: { items: [{ placeId: "id2", kind: "hotel" }] },
        },
      ],
    };

    expect(getCards(msg)).toEqual([]);
  });
});
