// Client tối giản cho Tavily Search API — tìm web, không bao giờ throw.
// https://docs.tavily.com/documentation/api-reference/endpoint/search

const SEARCH_URL = "https://api.tavily.com/search";
const TIMEOUT_MS = 20_000;
const MAX_RESULTS = 20;
const CONTENT_MAX = 300;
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

export async function searchTavily(query: string, opts: { recentOnly?: boolean } = {}): Promise<WebSearchResult> {
  const key = apiKey();
  if (!key) return fail("thiếu TAVILY_API_KEY");

  try {
    // Không gửi `country`: Tavily chỉ hỗ trợ khi topic=general và làm lệch kết quả tiếng Việt.
    const res = await fetch(SEARCH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        query,
        search_depth: "advanced",
        max_results: MAX_RESULTS,
        ...(opts.recentOnly ? { time_range: "month" } : {}),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return fail(`HTTP ${res.status}`);

    const data = (await res.json()) as { results?: TavilyRaw[] };
    const results = (data.results ?? []).map((r) => ({
      title: r.title ?? "",
      url: r.url ?? "",
      content: (r.content ?? "").slice(0, CONTENT_MAX),
      publishedDate: r.published_date ?? null,
    }));
    return { status: "ok", results };
  } catch (e) {
    return fail(e);
  }
}
