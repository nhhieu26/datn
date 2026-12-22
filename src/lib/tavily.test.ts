import { afterEach, beforeEach, describe, expect, mock, setSystemTime, test } from "bun:test";

// unstable_cache cần môi trường Next → thay bằng Map; giống bản thật: không lưu khi hàm throw
const store = new Map<string, unknown>();
mock.module("next/cache", () => ({
  unstable_cache:
    <A extends unknown[], T>(fn: (...args: A) => Promise<T>, keyParts: string[]) =>
    async (...args: A): Promise<T> => {
      const key = JSON.stringify([keyParts, args]);
      if (!store.has(key)) store.set(key, await fn(...args));
      return store.get(key) as T;
    },
}));

const { searchTavily } = await import("./tavily");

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
  store.clear();
  process.env.TAVILY_API_KEY = "test-key";
});

afterEach(() => {
  globalThis.fetch = realFetch;
  setSystemTime();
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

describe("cache", () => {
  const found = () => json({ results: [{ title: "A", url: "https://x", content: "c" }] });

  test("cùng truy vấn, khác hoa/thường và khoảng trắng → gọi 1 lần", async () => {
    mockFetch(found);
    const first = await searchTavily("Quán ăn  Ninh Bình");
    const second = await searchTavily(" quán ăn ninh bình ");
    expect(calls).toHaveLength(1);
    expect(second).toEqual(first);
  });

  test("khác truy vấn hoặc recentOnly → gọi riêng", async () => {
    mockFetch(found);
    await searchTavily("q");
    await searchTavily("q", { recentOnly: true });
    await searchTavily("q2");
    expect(calls).toHaveLength(3);
  });

  test("không lưu kết quả lỗi", async () => {
    mockFetch(() => json({}, 500));
    expect((await searchTavily("q")).status).toBe("error");
    mockFetch(found);
    expect((await searchTavily("q")).status).toBe("ok");
    expect(calls).toHaveLength(2);
  });

  test("không lưu kết quả rỗng", async () => {
    mockFetch(() => json({ results: [] }));
    expect(await searchTavily("q")).toEqual({ status: "ok", results: [] });
    await searchTavily("q");
    expect(calls).toHaveLength(2);
  });

  test.each([
    [true, 6],
    [false, 24],
  ])("recentOnly=%p hết hạn sau %p giờ", async (recentOnly, hours) => {
    mockFetch(found);
    const start = Date.parse("2026-12-22T00:00:00Z");
    setSystemTime(new Date(start));
    await searchTavily("q", { recentOnly });
    setSystemTime(new Date(start + hours * 3_600_000 - 1));
    await searchTavily("q", { recentOnly });
    expect(calls).toHaveLength(1);
    setSystemTime(new Date(start + hours * 3_600_000));
    await searchTavily("q", { recentOnly });
    expect(calls).toHaveLength(2);
  });
});
