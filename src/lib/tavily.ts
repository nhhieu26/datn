// Client tối giản cho Tavily Search API — tìm web, không bao giờ throw.
// https://docs.tavily.com/documentation/api-reference/endpoint/search
import { unstable_cache } from "next/cache";

const SEARCH_URL = "https://api.tavily.com/search";
const TIMEOUT_MS = 20_000;
const MAX_RESULTS = 20;
const CONTENT_MAX = 300;
const HOUR_S = 3600;
// Đổi khi sửa tham số tìm kiếm hoặc dạng kết quả, để không dùng lại cache cũ
const CACHE_VERSION = "tavily-v1";
const ERROR_MESSAGE = "Tìm web thất bại, hãy thử truy vấn khác.";

export type WebResult = { title: string; url: string; content: string; publishedDate: string | null };
export type WebSearchResult =
  | { status: "ok"; results: WebResult[] }
  | { status: "error"; message: string };

type TavilyRaw = { title?: string; url?: string; content?: string; published_date?: string | null };

const apiKey = () => process.env.TAVILY_API_KEY;

const fail = (reason: unknown): WebSearchResult => {
  console.error("tavily:", reason);
  return { status: "error", message: ERROR_MESSAGE };
};

/** Throw thay vì trả mảng rỗng để unstable_cache không lưu kết quả rỗng. */
class NoResultsError extends Error {}

async function fetchTavily(query: string, recentOnly: boolean, key: string): Promise<WebResult[]> {
  // Không gửi `country`: Tavily chỉ hỗ trợ khi topic=general và làm lệch kết quả tiếng Việt.
  const res = await fetch(SEARCH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      query,
      search_depth: "advanced",
      max_results: MAX_RESULTS,
      ...(recentOnly ? { time_range: "month" } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const data = (await res.json()) as { results?: TavilyRaw[] };
  if (!data.results?.length) throw new NoResultsError();
  return data.results.map((r) => ({
    title: r.title ?? "",
    url: r.url ?? "",
    content: (r.content ?? "").slice(0, CONTENT_MAX),
    publishedDate: r.published_date ?? null,
  }));
}

const normalize = (query: string) => query.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

/** Tìm web, dùng lại kết quả của truy vấn giống nhau (6 giờ với bài mới, 24 giờ với còn lại). */
export async function searchTavily(query: string, opts: { recentOnly?: boolean } = {}): Promise<WebSearchResult> {
  const key = apiKey();
  if (!key) return fail("thiếu TAVILY_API_KEY");

  const recentOnly = opts.recentOnly ?? false;
  const ttl = (recentOnly ? 6 : 24) * HOUR_S;
  // unstable_cache trả bản cũ một lần sau khi hết hạn → đưa khung thời gian vào khóa để không quá TTL
  const window = Math.floor(Date.now() / (ttl * 1000));
  const cached = unstable_cache(
    () => fetchTavily(query, recentOnly, key),
    [CACHE_VERSION, normalize(query), String(recentOnly), String(window)],
    { revalidate: ttl },
  );

  try {
    return { status: "ok", results: await cached() };
  } catch (e) {
    if (e instanceof NoResultsError) return { status: "ok", results: [] };
    return fail(e);
  }
}
