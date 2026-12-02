# Trip Planner Rewrite Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thay AI lộ trình cũ (LLM tự điền giờ/slot rồi bị bắt sửa) bằng luồng: AI tìm web qua Tavily → AI tra Google Maps lấy placeId → code tự xếp lộ trình → AI chỉ viết tóm tắt.

**Architecture:** 4 tool cho model (`askUser`, `searchWeb`, `findPlace`, `arrangeTrip`). Tìm web là client Tavily mỏng trong `src/lib/tavily.ts`. Thuật toán xếp lộ trình là hàm thuần trong `arrange.ts`, bọc bởi `build.ts` (đọc DB, gọi Google Routes). UI giữ chat + bản đồ + danh sách, bỏ chọn phương tiện và sửa tay.

**Tech Stack:** Next.js (bản mới, xem `node_modules/next/dist/docs/`), Vercel AI SDK (`ai`, `@ai-sdk/react`), Gemini qua `@/lib/vertex`, Tavily Search API (REST qua `fetch`), Prisma, Google Places/Routes, `bun test`.

**Spec:** `docs/superpowers/specs/2026-12-02-trip-planner-rewrite-design.md`

## Global Constraints

- Model: `TRIP_MODEL = "gemini-3-flash-preview"` qua `vertex(...)` như hiện tại.
- Không đổi `prisma/schema.prisma` (bảng `ExternalPlace*` dùng chung DB với app khác).
- Phương tiện cố định ô tô: truyền `"car"` cho `computeDurationMatrix` / `computeLegs`.
- Tham quan 90 phút, bữa ăn 60 phút, hotel 0 phút; ngày bắt đầu 08:00; tối đa 4 điểm tham quan/ngày; ngày > 12 tiếng chỉ cảnh báo.
- `findPlace` trả `placeId` = `ExternalPlace.id` (id DB), không phải Google place id.
- Tavily: `POST https://api.tavily.com/search`, header `Authorization: Bearer ${TAVILY_API_KEY}`, body `search_depth: "advanced"`, `max_results: 20`; **không bao giờ gửi `country`**; `content` mỗi kết quả cắt 300 ký tự; timeout 20s.
- Route `/api/trip-chat`: `stopWhen: isStepCount(20)`, `maxDuration = 300`.
- Link nguồn hiển thị chỉ lấy từ `url` Tavily trả về.
- Mọi text hiển thị/prompt bằng tiếng Việt.
- Working tree có thay đổi chưa commit KHÔNG thuộc việc này (form provider/admin, `google-place-*`, `.mcp.json`, `.claude/settings.json`): chỉ `git add` đúng file của task, không bao giờ `git add -A`/`git add .`. Không bao giờ commit `.env*` thật (chỉ `.env.example`).
- Kiểm tra chung sau mỗi task: `bunx tsc --noEmit` không lỗi mới trong file đã sửa; `bun run lint` sạch với file đã sửa.

## Review Focus

- Ít điểm hơn số ngày (vd 2 điểm cho 3 ngày): không crash, ngày trống vẫn có bữa nếu còn quán, có cảnh báo.
- `placeIds` trùng nhau hoặc chứa id không tồn tại: bỏ trùng, id lạ → cảnh báo, không throw.
- Ma trận có `Infinity` (không có đường): không ra giờ `NaN`; coi như 24h như code cũ.
- Tavily lỗi (thiếu key, 401/429, timeout, JSON lạ): trả `{ status: "error" }`, không throw làm hỏng cả lượt chat.
- Hơn 25 địa điểm: không gọi Routes matrix (giới hạn 25), dùng ma trận ước lượng.

---

### Task 1: Thuật toán xếp lộ trình thuần (`arrange.ts`)

**Files:**
- Create: `src/features/trip-planner/lib/arrange.ts`
- Create: `src/features/trip-planner/lib/arrange.test.ts`
- Modify: `src/features/trip-planner/lib/itinerary.ts` (thêm `export` cho `bestOrder`, không đổi thân)

**Interfaces:**
- Consumes: `Place` (`@/features/customer/chat/lib/places`), `Stop`, `fromMinutes`, `toMinutes`, `bestOrder` (`./itinerary`), `DurationMatrix`, `Point` (`@/lib/google-routes`).
- Produces:
  - `export type ArrangedDay = { start: string; end: string; stops: Stop[] }`
  - `export function arrangeDays(places: Place[], days: number, matrix: DurationMatrix): { days: ArrangedDay[]; warnings: string[] }` — `places` theo thứ tự ưu tiên, đã bỏ trùng; `matrix[i][j]` = giây từ `places[i]` tới `places[j]`.
  - `export function estimateMatrix(points: Point[]): DurationMatrix` — giây = km đường chim bay × 1.3 / 40 km/h × 3600; đường chéo 0.

- [ ] **Step 1: Viết test thất bại** trong `arrange.test.ts` (`import { describe, expect, test } from "bun:test"`). Helper tạo `Place` giả (`kind`, `id`, `name`, `lat`, `lng`, còn lại null/""); ma trận giả `matrix[i][j] = |i - j| * 600`.
  - `1 ngày, 3 điểm + 2 quán`: `days.length === 1`; `stops[0].time === "08:00"`; đúng 1 `lunch`, 1 `dinner`, 0 `hotel`; 3 `visit` mỗi cái `durationMin === 90`.
  - `bữa tối không trước 18:00`: `toMinutes(dinner.time) >= 1080`.
  - `2 ngày, 6 điểm, 4 quán, 1 hotel`: mỗi ngày 3 `visit`; ngày 1 stop cuối `slot === "hotel"`; ngày 2 stop đầu là cùng hotel đó, `time === "08:00"`; 4 bữa dùng 4 quán khác nhau.
  - `giới hạn 4 điểm/ngày`: 1 ngày, 6 điểm → 4 `visit` là 4 điểm đầu danh sách; `warnings` có dòng chứa tên điểm thứ 5 và 6.
  - `không có quán`: không có bữa; `warnings` có dòng chứa `"quán"`.
  - `2 ngày không hotel`: không `hotel`; `warnings` có dòng chứa `"chỗ ở"`.
  - `ít điểm hơn số ngày`: 3 ngày, 2 điểm, 6 quán → `days.length === 3`, không throw, có cảnh báo chứa `"ít điểm"`.
  - `không có điểm tham quan`: chỉ 2 quán, 1 ngày → không throw, có lunch + dinner.
  - `ma trận có Infinity`: mọi `time` khớp `/^\d{2}:\d{2}$/`.
  - `estimateMatrix`: 2 điểm cách ~10 km → giây trong khoảng 1100–1250; `m[0][0] === 0`; đối xứng.

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `bun test src/features/trip-planner/lib/arrange.test.ts`
Expected: FAIL (module `./arrange` chưa có)

- [ ] **Step 3: Implement `arrangeDays` và `estimateMatrix`**

Thời gian di chuyển phút = `matrix[a][b] / 60`; ô thiếu/`Infinity` → `24 * 60`. Thuật toán (spec §4):

```
visits = places kind "destination"; restaurants = "restaurant"; hotels = "hotel" (giữ thứ tự)
cap = 4 * days → visits dư bị bỏ (cuối danh sách), cảnh báo liệt kê tên
visits.length < days → cảnh báo "ít điểm"
order = visits rỗng ? [] : [v0, ...bestOrder(rest, v0, null, travel)]
chia order thành `days` đoạn liền nhau: cost(i) = 90 + travel(prev, i);
  điểm cắt thứ k đặt sao cho tổng cộng dồn gần k * total / days nhất; mỗi đoạn ≥1 điểm khi đủ điểm
mỗi ngày d:
  cursor = 480; pos = hotel đêm trước (có → stop hotel 08:00, 0′) hoặc null
  với từng visit v:
    chưa ăn trưa và |cursor - 690| <= |cursor + travel(pos,v) + 90 - 690| → chèn trưa
    cursor += travel(pos,v) → stop visit; cursor += 90; pos = v
  chưa ăn trưa → chèn trưa
  chèn tối: giờ = max(cursor + travel, 1080)
  chưa phải ngày cuối: hotel gần pos nhất (dùng lại được) → stop hotel 0′; không có → cảnh báo "chỗ ở"
chèn bữa: quán CHƯA dùng gần pos nhất; hết quán → bỏ bữa, cảnh báo "thiếu quán cho bữa trưa/tối"
end = giờ stop cuối; end - start > 720 → cảnh báo
```

Mỗi `Stop` = `{ placeId: place.id, slot, time: fromMinutes(t), durationMin, place }`. Cảnh báo dạng `"Ngày N: ..."`.

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `bun test src/features/trip-planner/lib/arrange.test.ts`
Expected: PASS toàn bộ

- [ ] **Step 5: Commit**

```bash
git add src/features/trip-planner/lib/arrange.ts src/features/trip-planner/lib/arrange.test.ts src/features/trip-planner/lib/itinerary.ts
git commit -m "feat(trip-planner): deterministic itinerary arrangement"
```

---

### Task 2: Server dựng lộ trình (`build.ts`) + dọn `itinerary.ts`

**Files:**
- Modify (viết lại): `src/features/trip-planner/lib/build.ts`
- Modify: `src/features/trip-planner/lib/itinerary.ts` — xóa `validateDay`, `optimizeDay`, `sortStops`, `summarizeItinerary` và hằng chỉ chúng dùng (`MEAL_REQUIRED_OVERLAP_MIN`, `MIN_MEAL_GAP_MIN`, `LATE_TOLERANCE_MIN`). Giữ `MEAL_WINDOWS` + `isMeal` (UI dùng) và các kiểu dữ liệu.

**Interfaces:**
- Consumes: `arrangeDays`, `estimateMatrix` (Task 1); `getPlacesByIds` (`places.ts`); `computeDurationMatrix`, `computeLegs` (`@/lib/google-routes`).
- Produces:
  - `export type BuildResult = { status: "ok"; itinerary: Itinerary; warnings: string[] } | { status: "error"; message: string }`
  - `export async function buildTrip(input: { title: string; days: number; placeIds: string[] }): Promise<BuildResult>`

- [ ] **Step 1: Implement `buildTrip`**
  1. Bỏ trùng `placeIds` (giữ thứ tự), `getPlacesByIds`; id không có → cảnh báo `"Bỏ qua N placeId không tồn tại."`. Không còn place nào → `{ status: "error", message: "Không có địa điểm hợp lệ để xếp lộ trình." }`.
  2. Ma trận: ≤25 place → `computeDurationMatrix(points, "car")`, lỗi → `estimateMatrix` + cảnh báo `"Chưa lấy được thời gian di chuyển thực tế, đang ước lượng theo khoảng cách."`; >25 place → `estimateMatrix`.
  3. `arrangeDays(places, days, matrix)`.
  4. Mỗi ngày `computeLegs(stops → {lat,lng}, "car")`; lỗi → `legs = []` + cảnh báo như code cũ.
  5. Trả `{ status: "ok", itinerary: { title, days: days.map(d => ({ ...d, legs })) }, warnings }`.

- [ ] **Step 2: Kiểm tra**

Run: `bunx tsc --noEmit 2>&1 | grep -E "trip-planner/lib/(build|itinerary|arrange)"`
Expected: không có dòng nào (lỗi ở `tools.ts`, `trip-route`, UI do còn gọi hàm đã xóa là bình thường, sửa ở Task 4–5).

Run: `bun test src/features/trip-planner` → PASS

- [ ] **Step 3: Commit**

```bash
git add src/features/trip-planner/lib/build.ts src/features/trip-planner/lib/itinerary.ts
git commit -m "feat(trip-planner): buildTrip uses code arrangement and real routes"
```

---

### Task 3: Client Tavily + tra địa điểm có trạng thái

**Files:**
- Create: `src/lib/tavily.ts`
- Create: `src/lib/tavily.test.ts`
- Modify: `.env.example` (thêm dòng `TAVILY_API_KEY=`)
- Modify: `src/features/customer/chat/lib/places.ts` (tách `lookupPlace` từ `findPlaceByName`)

**Interfaces:**
- Produces:
  - `export type WebResult = { title: string; url: string; content: string; publishedDate: string | null }`
  - `export type WebSearchResult = { status: "ok"; results: WebResult[] } | { status: "error"; message: string }`
  - `export async function searchTavily(query: string, opts?: { recentOnly?: boolean }): Promise<WebSearchResult>`
  - `export type PlaceLookup = { status: "ok"; place: Place } | { status: "ambiguous"; options: string[] } | { status: "not_found" }`
  - `export async function lookupPlace(kind: ExternalPlaceKind, name: string, location: string, hint?: string): Promise<PlaceLookup>`
  - `findPlaceByName` giữ nguyên chữ ký, thành wrapper: `ok` → `place`, còn lại → `null` (để `web-places.ts` của trang /chat không đổi).

- [ ] **Step 1: Viết test thất bại** `src/lib/tavily.test.ts` — thay `globalThis.fetch` bằng mock ghi lại request (khôi phục trong `afterEach`), đặt `process.env.TAVILY_API_KEY = "test-key"`:
  - `gửi đúng request`: URL `https://api.tavily.com/search`, method POST, header `Authorization: "Bearer test-key"`; body có `query`, `search_depth: "advanced"`, `max_results: 20`; body **không có** key `country`; không truyền `recentOnly` → body không có `time_range`.
  - `recentOnly`: body có `time_range: "month"`.
  - `map kết quả`: mock trả `{ results: [{ title: "A", url: "https://x", content: "c".repeat(1000), published_date: "2026-11-20" }, { title: "B", url: "https://y", content: "ngắn" }] }` → `status === "ok"`, `results[0].content.length === 300`, `results[0].publishedDate === "2026-11-20"`, `results[1].publishedDate === null`.
  - `HTTP lỗi`: mock trả status 429 → `status === "error"`, không throw.
  - `fetch throw` (timeout/mạng): → `status === "error"`.
  - `thiếu key`: xóa `TAVILY_API_KEY` → `status === "error"` và fetch không bị gọi.

- [ ] **Step 2: Chạy test, xác nhận thất bại**

Run: `bun test src/lib/tavily.test.ts`
Expected: FAIL (module chưa có)

- [ ] **Step 3: Implement `searchTavily`** theo Global Constraints; `signal: AbortSignal.timeout(20_000)`; JSON thiếu `results` → `results: []`; lỗi → `console.error("tavily:", ...)` và `{ status: "error", message: "Tìm web thất bại, hãy thử truy vấn khác." }`. Thêm `TAVILY_API_KEY=` vào `.env.example`.

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `bun test src/lib/tavily.test.ts`
Expected: PASS

- [ ] **Step 5: Tách `lookupPlace` trong `places.ts`** — thân của `findPlaceByName` hiện tại: `resolveArea` trả `null` → `not_found`; trả `{ ambiguous }` → `{ status: "ambiguous", options }` (không ghi cache); còn lại như cũ, cache key `name-v1` giữ nguyên.

Run: `bunx tsc --noEmit 2>&1 | grep -E "chat/lib/(places|web-places)|src/lib/tavily"`
Expected: không có dòng nào.

- [ ] **Step 6: Commit**

```bash
git add src/lib/tavily.ts src/lib/tavily.test.ts .env.example src/features/customer/chat/lib/places.ts
git commit -m "feat(trip-planner): Tavily web search client and place lookup with status"
```

---

### Task 4: Tool, prompt, route mới

**Files:**
- Modify (viết lại): `src/features/trip-planner/lib/tools.ts`, `src/features/trip-planner/lib/prompt.ts`, `src/app/api/trip-chat/route.ts`
- Delete: `src/app/api/trip-route/route.ts`, `src/features/trip-planner/lib/schema.ts`

**Interfaces:**
- Consumes: `buildTrip`, `BuildResult` (Task 2); `searchTavily`, `lookupPlace` (Task 3).
- Produces:
  - `export function createTripTools()` (không tham số) với đúng 4 tool; `TripTools`, `TripChatMessage` như cũ.
  - `export function tripInstructions(): string`; `TRIP_MODEL` giữ nguyên.

- [ ] **Step 1: `tools.ts`**
  - `askUser`: giữ nguyên.
  - `searchWeb`: input `{ query: string (min 1), recentOnly?: boolean }`; mô tả: "Tìm web (Tavily). Có thể dùng `site:facebook.com ...` để chỉ lấy Facebook. `recentOnly` = chỉ bài trong 1 tháng (không dùng cùng site:facebook.com vì bài Facebook không có ngày đăng)."; execute `searchTavily(query, { recentOnly })`.
  - `findPlace`: input `{ name, location, kind: enum hotel|restaurant|destination }` (`location` = địa danh như người dùng nói); execute `lookupPlace`; `ok` → `{ status: "ok", placeId: place.id, name, address, lat, lng }`; throw → `{ status: "error", message }`.
  - `arrangeTrip`: input `{ title: string, days: int 1–7, placeIds: string[] (1–40) }`, mô tả placeIds "theo thứ tự ưu tiên, nơi được nhắc nhiều nhất trước"; execute `buildTrip`; `toModelOutput` ok → `{ status, warnings, days: [{ day, stops: ["HH:mm slot tên"], totalKm }] }` (như `setItinerary` cũ).
- [ ] **Step 2: `prompt.ts`** — `tripInstructions()` = `BASE` + `\nHôm nay: YYYY-MM-DD`. `BASE` (copy cố định):

```
Bạn là Roamly AI, lập lộ trình du lịch tại Việt Nam. Trả lời tiếng Việt, ngắn gọn, Markdown, không dùng bảng. Từ chối lịch sự yêu cầu không liên quan du lịch.

Quy trình (bắt buộc theo thứ tự):
1. Cần nơi đến và số ngày. Thiếu → askUser (một câu, 2-4 lựa chọn).
2. searchWeb song song trong MỘT bước:
   - 1 truy vấn mới nhất (recentOnly: true), vd "địa điểm check in {nơi đến} mới".
   - "site:facebook.com địa điểm check in {nơi đến}", "site:facebook.com quán ăn ngon {nơi đến}", và "site:facebook.com homestay {nơi đến}" nếu từ 2 ngày.
   Bỏ qua bài quảng cáo (số điện thoại, "inbox", "liên hệ đặt tour").
3. Từ kết quả, chọn các nơi được nhắc nhiều nhất: khoảng 4 điểm tham quan × số ngày, 2 quán ăn × số ngày, 1-2 chỗ ở nếu từ 2 ngày. Gọi findPlace cho từng nơi, song song trong MỘT bước.
   - "ambiguous" → askUser với đúng các lựa chọn trả về. "not_found" → bỏ nơi đó.
4. Gọi arrangeTrip với placeIds theo thứ tự ưu tiên. Chỉ dùng placeId do findPlace trả, không bịa. KHÔNG tự xếp giờ, thứ tự hay chia ngày — hệ thống làm việc đó.
5. Sau arrangeTrip: tóm tắt 2-4 câu (điểm nổi bật, cảnh báo nếu có) và 1-3 link nguồn. Link chỉ lấy đúng url trong kết quả searchWeb, không tự viết link. Không liệt kê lại từng điểm vì lộ trình đã hiện bên trái.

Mỗi yêu cầu mới của người dùng → làm lại từ bước 1 và tạo lộ trình mới.
```

- [ ] **Step 3: `route.ts`** — body `{ id?: string; messages: UIMessage[] }`; bỏ `mode`, `itinerary`, `travelModeSchema`; `createTripTools()`; `instructions: tripInstructions()`; `stopWhen: isStepCount(20)`; `export const maxDuration = 300`; giữ `withTrace` (bỏ metadata `mode`/`hasItinerary`) và `after(flushTelemetry)`.
- [ ] **Step 4: Xóa** `src/app/api/trip-route/route.ts` và `src/features/trip-planner/lib/schema.ts`.
- [ ] **Step 5: Kiểm tra**

Run: `bunx tsc --noEmit 2>&1 | grep -E "trip-planner/lib|api/trip-"`
Expected: không có dòng nào (lỗi trong `components/` sửa ở Task 5).

- [ ] **Step 6: Commit**

```bash
git add src/features/trip-planner/lib/tools.ts src/features/trip-planner/lib/prompt.ts src/app/api/trip-chat/route.ts
git rm src/app/api/trip-route/route.ts src/features/trip-planner/lib/schema.ts
git commit -m "feat(trip-planner): Tavily search + maps lookup tools, code-arranged itinerary"
```

---

### Task 5: UI — bỏ phương tiện, sửa tay; trạng thái tool mới

**Files:**
- Modify: `src/features/trip-planner/components/trip-planner-page.tsx`, `itinerary-list.tsx`, `trip-message.tsx`
- Modify: `src/features/trip-planner/lib/storage.ts`, `src/features/trip-planner/lib/format.ts`

**Interfaces:**
- Consumes: `TripChatMessage` với part `tool-arrangeTrip` (output `BuildResult`), `tool-searchWeb` (output `WebSearchResult`), `tool-findPlace`, `tool-askUser` (Task 4).

- [ ] **Step 1: `storage.ts`** — bỏ `mode` khỏi `Trip` và trip tạo mới (trip cũ còn `mode` trong JSON thì bị bỏ qua).
- [ ] **Step 2: `format.ts`** — bỏ `MODE_LABEL`, `GOOGLE_TRAVEL_MODE`, tham số `mode` của `googleDirectionsUrl`/`googleDirectionsUrlsForDay` (luôn `travelmode=driving`).
- [ ] **Step 3: `trip-planner-page.tsx`** — `latestItinerary` đọc `tool-arrangeTrip` thay `tool-setItinerary`; xóa `recompute`, `removeStop`, `changeMode`, state `routing`, `context`/`createBox` (transport chỉ `new DefaultChatTransport({ api: "/api/trip-chat" })`); bỏ props `mode`, `onModeChange`, `onRemove` truyền cho `ItineraryList`. Giữ `appliedToolCallId` và lưu trip như cũ.
- [ ] **Step 4: `itinerary-list.tsx`** — xóa select phương tiện, icon theo mode (dùng icon ô tô cố định), nút xóa điểm, props `onRemove`/`mode`/`onModeChange`.
- [ ] **Step 5: `trip-message.tsx`** — `ToolStatus`:
  - `tool-searchWeb`: đang chạy → `Đang tìm trên web: "{query}"...` (icon web); `ok` → `Tìm thấy {results.length} kết quả cho "{query}"`; `error` → không hiện.
  - `tool-findPlace`: đang chạy → `Đang định vị {name}...`; `ok` → `Đã định vị {name}`; khác → không hiện.
  - `tool-arrangeTrip`: đang chạy → `Đang sắp xếp lộ trình và tính quãng đường...`; `ok` → `Đã cập nhật lộ trình {title}`.
  - `tool-askUser`: giữ nguyên.
- [ ] **Step 6: Kiểm tra toàn bộ**

Run: `bunx tsc --noEmit` → không lỗi trong `src/features/trip-planner`, `src/app/api/trip-chat`, `src/features/customer/chat`, `src/lib/tavily.ts`.
Run: `bun run lint` → không lỗi trong các file trên.
Run: `bun test src/features/trip-planner src/lib/tavily.test.ts` → PASS.
Run: `grep -rn "setItinerary\|trip-route\|travelModeSchema\|onModeChange" src` → rỗng.

- [ ] **Step 7: Commit**

```bash
git add src/features/trip-planner/components/trip-planner-page.tsx src/features/trip-planner/components/itinerary-list.tsx src/features/trip-planner/components/trip-message.tsx src/features/trip-planner/lib/storage.ts src/features/trip-planner/lib/format.ts
git commit -m "feat(trip-planner): simplify UI for code-arranged itineraries"
```

---

### Task 6: Đánh giá trên dev server + Langfuse (controller tự làm, không giao subagent)

- [ ] **Step 1:** Baseline: Langfuse MCP, trace `name = "trip-chat"` trước ngày làm — số bước/tool call, độ trễ, token, số lần `setItinerary` trả `invalid`.
- [ ] **Step 2:** `bun run dev` (cổng 2612), Claude in Chrome gửi 5 yêu cầu ở `/trip-planner`: "Hà Giang 3 ngày", "Ninh Bình 2 ngày", "Hải Dương 1 ngày", "Đà Lạt 3 ngày", "Hội An 2 ngày".
- [ ] **Step 3:** Langfuse MCP trên trace mới: số bước, số lần gọi từng tool, độ trễ, token, tỉ lệ `findPlace` `not_found`, cảnh báo `arrangeTrip`, mỗi ngày đủ trưa/tối/chỗ ở, link nguồn trong tóm tắt có đúng là url Tavily trả không.
- [ ] **Step 4:** Báo cáo bảng so sánh cũ/mới cho người dùng, kèm vấn đề thấy được (không tự sửa nếu chưa được đồng ý).
