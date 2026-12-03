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

  test("lỗi lần đầu → thử lại 1 lần, thành công thì trả ok", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    let n = 0;
    mockFetch(() => (n++ === 0 ? new Response("quota", { status: 429 }) : json([g("a", "A")])));
    const r = await createPlaceFinder()("A", "X");
    expect(r.status === "ok" && r.candidates.map((c) => c.placeId)).toEqual(["a"]);
    expect(calls.length).toBe(2);
    spy.mockRestore();
  });

  test("lỗi cả 2 lần → error (không phải not_found) và log lỗi", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    mockFetch(() => {
      throw new Error("boom");
    });
    const r = await createPlaceFinder()("A", "X");
    expect(r).toEqual({ status: "error", message: "boom" });
    expect(calls.length).toBe(2);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  test("lần thử lại không tính vào giới hạn 30", async () => {
    const spy = spyOn(console, "error").mockImplementation(() => {});
    mockFetch(() => new Response("err", { status: 500 }));
    const find = createPlaceFinder(1);
    expect((await find("A", "X")).status).toBe("error");
    expect((await find("B", "X")).status).toBe("limit");
    spy.mockRestore();
  });

  test("lần thứ 31 trả limit và không gọi fetch", async () => {
    mockFetch(() => json([g("a", "A")]));
    const find = createPlaceFinder();
    for (let i = 0; i < 30; i++) await find("A", "X");
    expect(calls.length).toBe(30);
    const r = await find("A", "X");
    expect(r).toEqual({ status: "limit", message: "Đã tra đủ địa điểm. Dừng gọi findPlace, dùng các placeId đã chọn cho bước tiếp theo." });
    expect(calls.length).toBe(30);
  });

  test("cho phép tùy chỉnh limit và limitMessage", async () => {
    mockFetch(() => json([g("a", "A")]));
    const find = createPlaceFinder(2, "Đã tra đủ địa điểm. Gọi showPlaces ngay.");
    await find("A", "X");
    await find("B", "X");
    const r = await find("C", "X");
    expect(r).toEqual({ status: "limit", message: "Đã tra đủ địa điểm. Gọi showPlaces ngay." });
    expect(calls.length).toBe(2);
  });
});
