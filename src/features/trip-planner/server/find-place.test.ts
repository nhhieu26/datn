import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { createPlaceFinder } from "./find-place";

const g = (id: string, name: string, extra: object = {}) => ({
  id,
  displayName: { text: name },
  formattedAddress: `addr ${id}`,
  types: ["tourist_attraction", "point_of_interest"],
  rating: 4.5,
  userRatingCount: 100,
  businessStatus: "OPERATIONAL",
  location: { latitude: 10, longitude: 106 },
  ...extra,
});

const realFetch = globalThis.fetch;
let calls: { url: string; body: { textQuery: string; pageSize: number; regionCode: string } }[];
const mockFetch = (impl: () => Response | Promise<Response>) => {
  globalThis.fetch = (async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return impl();
  }) as unknown as typeof fetch;
};
const json = (places: object[]) => new Response(JSON.stringify({ places }));

beforeEach(() => {
  calls = [];
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("createPlaceFinder", () => {
  test("trả đủ ứng viên đúng thứ tự và đúng trường", async () => {
    mockFetch(() => json([g("a", "Chùa Cầu"), g("b", "Chùa Cầu Quán"), g("c", "Khác", { rating: undefined, userRatingCount: undefined })]));
    const r = await createPlaceFinder()("Chùa Cầu", "Hội An");
    expect(r).toEqual({
      status: "ok",
      candidates: [
        { placeId: "a", name: "Chùa Cầu", address: "addr a", types: ["tourist_attraction", "point_of_interest"], rating: 4.5, reviews: 100 },
        { placeId: "b", name: "Chùa Cầu Quán", address: "addr b", types: ["tourist_attraction", "point_of_interest"], rating: 4.5, reviews: 100 },
        { placeId: "c", name: "Khác", address: "addr c", types: ["tourist_attraction", "point_of_interest"], rating: null, reviews: null },
      ],
    });
    expect(calls[0].body).toMatchObject({ textQuery: "Chùa Cầu, Hội An", pageSize: 8, regionCode: "VN" });
  });

  test("bỏ quán đóng cửa vĩnh viễn", async () => {
    mockFetch(() => json([g("a", "A", { businessStatus: "CLOSED_PERMANENTLY" }), g("b", "B", { businessStatus: "CLOSED_TEMPORARILY" })]));
    const r = await createPlaceFinder()("A", "X");
    expect(r.status === "ok" && r.candidates.map((c) => c.placeId)).toEqual(["b"]);
  });

  test("mảng rỗng hoặc chỉ toàn đóng cửa → not_found", async () => {
    mockFetch(() => json([]));
    expect(await createPlaceFinder()("A", "X")).toEqual({ status: "not_found" });
    mockFetch(() => json([g("a", "A", { businessStatus: "CLOSED_PERMANENTLY" })]));
    expect(await createPlaceFinder()("A", "X")).toEqual({ status: "not_found" });
  });

  test("fetch lỗi → not_found và log lỗi", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    mockFetch(() => {
      throw new Error("boom");
    });
    expect(await createPlaceFinder()("A", "X")).toEqual({ status: "not_found" });
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  test("lần thứ 31 trả limit và không gọi fetch", async () => {
    mockFetch(() => json([g("a", "A")]));
    const find = createPlaceFinder();
    for (let i = 0; i < 30; i++) await find("A", "X");
    expect(calls.length).toBe(30);
    const r = await find("A", "X");
    expect(r).toEqual({ status: "limit", message: "Đã tra đủ địa điểm. Gọi arrangeTrip ngay với các placeId đã chọn." });
    expect(calls.length).toBe(30);
  });
});
