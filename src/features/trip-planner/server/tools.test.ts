import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createTripTools } from "./tools";

const realFetch = globalThis.fetch;
let fetchCalls = 0;

beforeEach(() => {
  fetchCalls = 0;
  process.env.GOOGLE_MAPS_API_KEY = "test-key";
  // Google trả 404 → placeDetails = null: đủ để chạy suggestPlaces mà không cần dữ liệu thật
  globalThis.fetch = (async () => {
    fetchCalls++;
    return new Response("", { status: 404 });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

// Gọi execute trực tiếp; options không dùng đến
type Exec = (input: unknown, options: { toolCallId: string; messages: [] }) => Promise<unknown>;
const run = (t: { execute?: unknown }, input: unknown) => (t.execute as Exec)(input, { toolCallId: "t", messages: [] });

describe("createTripTools", () => {
  test("đã gợi ý địa điểm trong lượt thì arrangeTrip trả lỗi, không dựng lộ trình", async () => {
    const tools = createTripTools();
    await run(tools.suggestPlaces, { placeIds: ["gone-place-1"] });
    const before = fetchCalls;
    const r = await run(tools.arrangeTrip, { title: "t", days: 1, destination: "Đà Lạt", placeIds: ["a"] });
    expect(r).toEqual({ status: "error", message: "Lượt này là gợi ý địa điểm, không dựng lộ trình." });
    expect(fetchCalls).toBe(before);
  });
});
