import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { searchTavily } from "./tavily";

const realFetch = globalThis.fetch;
const realKey = process.env.TAVILY_API_KEY;

type Call = { url: string; init: RequestInit };
let calls: Call[];

function mockFetch(impl: () => Response | Promise<Response>) {
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return impl();
  }) as typeof fetch;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  process.env.TAVILY_API_KEY = "test-key";
});

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.TAVILY_API_KEY;
  else process.env.TAVILY_API_KEY = realKey;
});

describe("searchTavily", () => {
  test("gửi đúng request", async () => {
    mockFetch(() => json({ results: [] }));
    await searchTavily("quán ăn Hà Nội");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.tavily.com/search");
    expect(calls[0].init.method).toBe("POST");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const body = JSON.parse(calls[0].init.body as string);
    expect(body.query).toBe("quán ăn Hà Nội");
    expect(body.search_depth).toBe("advanced");
    expect(body.max_results).toBe(20);
    expect("country" in body).toBe(false);
    expect("time_range" in body).toBe(false);
  });

  test("recentOnly", async () => {
    mockFetch(() => json({ results: [] }));
    await searchTavily("tin mới", { recentOnly: true });
    expect(JSON.parse(calls[0].init.body as string).time_range).toBe("month");
  });

  test("map kết quả", async () => {
    mockFetch(() =>
      json({
        results: [
          { title: "A", url: "https://x", content: "c".repeat(1000), published_date: "2026-11-20" },
          { title: "B", url: "https://y", content: "ngắn" },
        ],
      }),
    );
    const r = await searchTavily("q");
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.results[0].content.length).toBe(300);
    expect(r.results[0].publishedDate).toBe("2026-11-20");
    expect(r.results[1].publishedDate).toBeNull();
  });

  test("HTTP lỗi", async () => {
    mockFetch(() => json({}, 429));
    const r = await searchTavily("q");
    expect(r.status).toBe("error");
  });

  test("fetch throw", async () => {
    mockFetch(() => {
      throw new Error("timeout");
    });
    const r = await searchTavily("q");
    expect(r.status).toBe("error");
  });

  test("thiếu key", async () => {
    delete process.env.TAVILY_API_KEY;
    mockFetch(() => json({ results: [] }));
    const r = await searchTavily("q");
    expect(r.status).toBe("error");
    expect(calls).toHaveLength(0);
  });
});
