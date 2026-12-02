import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { clearMapsCache, placeDetails, searchNearby, textSearch } from "./maps";

const realFetch = globalThis.fetch;
let calls = 0;
let mode: "ok" | "fail" = "ok";

beforeEach(() => {
  process.env.GOOGLE_MAPS_API_KEY = "k";
  calls = 0;
  mode = "ok";
  clearMapsCache();
  globalThis.fetch = (async () => {
    calls++;
    if (mode === "fail") return new Response("x", { status: 500 });
    return new Response(JSON.stringify({ id: "p1", places: [{ id: "p1" }] }), { status: 200 });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("maps cache", () => {
  test("placeDetails: lần 2 không gọi lại", async () => {
    await placeDetails("p1");
    await placeDetails("p1");
    expect(calls).toBe(1);
  });

  test("searchNearby: key làm tròn 5 chữ số, cache hit", async () => {
    await searchNearby({ lat: 10.1234501, lng: 106 }, "restaurant", 3000);
    await searchNearby({ lat: 10.1234502, lng: 106 }, "restaurant", 3000);
    expect(calls).toBe(1);
    await searchNearby({ lat: 10.1234501, lng: 106 }, "lodging", 3000);
    expect(calls).toBe(2);
  });

  test("lỗi không được cache", async () => {
    mode = "fail";
    await expect(placeDetails("p1")).rejects.toThrow();
    mode = "ok";
    await placeDetails("p1");
    expect(calls).toBe(2);
    await placeDetails("p1");
    expect(calls).toBe(2);
  });

  test("listPlaces (textSearch) cache trước placeDetails khi có id và location", async () => {
    globalThis.fetch = (async () => {
      calls++;
      return new Response(
        JSON.stringify({
          places: [
            { id: "p_cached", location: { latitude: 20.1, longitude: 105.9 }, displayName: { text: "Quán A" } },
            { id: "p_noloc", displayName: { text: "Quán B" } },
          ],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    await textSearch("Quán A");
    expect(calls).toBe(1);

    const hit = await placeDetails("p_cached");
    expect(hit?.displayName?.text).toBe("Quán A");
    expect(calls).toBe(1);

    await placeDetails("p_noloc");
    expect(calls).toBe(2);
  });
});
