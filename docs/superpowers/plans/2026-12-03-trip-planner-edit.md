# Sửa lộ trình (thêm / xóa / kéo thả / khóa) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người dùng tự sửa lộ trình AI đã lập: thêm (từ bản đồ / thẻ gợi ý chat), xóa, kéo thả, khóa; thêm/xóa thì server tối ưu lại cả chuyến.

**Architecture:** Logic thuần mới ở `server/edit.ts` (chia ngày có điểm khóa, gán quán/khách sạn mới, sinh ô trống), I/O ở `server/optimize.ts`, lộ ra qua `POST /api/trip-optimize`. Client giữ lộ trình làm dữ liệu riêng trong `Trip` (localStorage), không còn suy từ tin nhắn chat. Chat thêm tool `suggestPlaces` hiển thị thẻ có nút "Thêm vào lộ trình".

**Tech Stack:** Next.js 16 (App Router — đọc `node_modules/next/dist/docs/` trước khi viết route), React 19, AI SDK v7 (`ai`, `@ai-sdk/react`), zod, `@dnd-kit/core` + `@dnd-kit/sortable` (đã có trong package.json, xem cách dùng ở `src/features/provider/tours/components/tour-stop-picker.tsx`), `bun:test`.

**Spec:** `docs/superpowers/specs/2026-12-03-trip-planner-edit-design.md` — đọc trước khi làm bất kỳ task nào.

## Global Constraints

- Mọi chữ hiển thị và comment bằng tiếng Việt, theo giọng code hiện có.
- Số ngày không bao giờ đổi khi sửa. Không tạo ngày mới.
- Khi sửa KHÔNG gọi `searchNearby` / `textSearchNear`; không tự chọn quán/khách sạn.
- Quán (lunch/dinner) và khách sạn giữ nguyên ngày + bữa/đêm khi tối ưu; không kéo thả, không có nút khóa.
- Khóa = giữ ngày + chỉ số trong các điểm tham quan/phụ của ngày. Kéo thả → tự khóa điểm vừa kéo.
- Điểm tham quan 90′, điểm phụ (`slot: "extra"`) 60′, ≤ 5 điểm tham quan/phụ mỗi ngày (hằng số sẵn có trong `arrange.ts`).
- Cảnh báo quán xa > 45′ (`FAR_PICK_MIN`), giống `buildTrip`.
- API: ≤ 7 ngày, ≤ 40 stop (zod); không cần đăng nhập.
- Không đổi hành vi `buildTrip` ngoài việc thêm `gaps`. Toàn bộ test cũ phải vẫn xanh.
- Kiểm tra: `bun test src/features/trip-planner`, `bunx tsc --noEmit`, `bun run lint`.

## Review Focus

1. Gửi một tin nhắn chat bình thường sau khi sửa tay → lộ trình đã sửa giữ nguyên (Task 5: test `pendingItinerary`).
2. Trip cũ trong localStorage không có `appliedCallId` / `gaps` / `locked` → mở được, không ghi đè bằng bản AI cũ (Task 5: test migration).
3. Thêm địa điểm đã có trong lộ trình (bấm 2 lần, hoặc thêm từ chat một nơi đã có) → không bị nhân đôi (Task 2: test `addPlace` trùng).
4. Xóa làm ngày ngắn đi, điểm khóa có chỉ số vượt độ dài ngày → bị kẹp về cuối, không mất điểm (Task 2: test `redistribute` kẹp chỉ số).
5. Bấm thao tác thứ hai khi request trước chưa xong → bị chặn, không ghi đè lẫn nhau (Task 6: mọi nút sửa `disabled` khi `busy`).

---

### Task 1: Kiểu dữ liệu mới + `scheduleDay` hỗ trợ điểm phụ

**Files:**
- Modify: `src/features/trip-planner/types.ts`
- Modify: `src/features/trip-planner/server/arrange.ts` (`ScheduleInput`, `scheduleDay`, `scheduleDayFilled`)
- Test: `src/features/trip-planner/server/arrange.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Slot = "visit" | "extra" | "lunch" | "dinner" | "hotel";
  export type Stop = { time: string; slot: Slot; durationMin: number; place: TripPlace; locked?: boolean };
  export type Gap = { slot: "lunch" | "dinner" | "hotel"; after: number }; // sau stops[after]; -1 = đầu ngày
  export type TripDay = { start: string; end: string; stops: Stop[]; legs: Leg[]; gaps?: Gap[] };
  // arrange.ts
  ScheduleInput.extra?: Set<string>   // place id xếp như điểm phụ: slot "extra", 60′
  export const EXTRA_MIN = 60;
  export const MAX_VISITS_PER_DAY; export const FAR_PICK_MIN = 45 (chuyển từ build.ts sang arrange.ts, build.ts import lại)
  ```

- [ ] **Step 1: Viết test** `scheduleDay xếp điểm phụ 60 phút với slot extra`: sights `[A, B]`, `extra: new Set(["B"])`, duration 0 → stop B có `slot: "extra"`, `durationMin: 60`, A vẫn `visit`/90; `visitEnd` = 08:00 + 90 + 60 (+ bữa trưa nếu xen giữa — dùng `lunch: null` cho gọn) = 630.
- [ ] **Step 2:** `bun test src/features/trip-planner/server/arrange.test.ts` → FAIL.
- [ ] **Step 3:** Sửa types + `scheduleDay` dùng `EXTRA_MIN` và slot `"extra"` cho id trong `extra`; `lunchIndex`/`visitsEnd` nhận thời lượng theo từng điểm (truyền `extra` xuống) để giờ bữa trưa đúng. Export các hằng nêu trên.
- [ ] **Step 4:** `bun test src/features/trip-planner` → PASS toàn bộ (test cũ không đổi). `bunx tsc --noEmit` sạch (sửa chỗ nào `Record<Slot, …>` thiếu `extra`, vd `format.ts` / `trip-message.tsx` nếu có).
- [ ] **Step 5: Commit** `feat(trip-planner): kiểu Gap, slot extra và khóa cho điểm dừng`

---

### Task 2: Logic thuần sửa lộ trình — `server/edit.ts`

**Files:**
- Create: `src/features/trip-planner/server/edit.ts`
- Modify: `src/features/trip-planner/server/build.ts` (export `classify`, kiểu `Kind`)
- Test: `src/features/trip-planner/server/edit.test.ts`

**Interfaces:**
- Consumes: Task 1 types; `planDays`, `lunchAnchor`, `dinnerAnchor`, `estimateMinutes`, `type Duration`, `MAX_VISITS_PER_DAY` từ `arrange.ts`; `classify`, `type Kind = "visit" | "food" | "hotel"` từ `build.ts`.
- Produces:
  ```ts
  export type EditStop = { place: TripPlace; slot: Slot; locked?: boolean };
  export type EditDay = { stops: EditStop[] };
  export type DayParts = {
    sights: { place: TripPlace; extra: boolean; locked: boolean }[]; // thứ tự hiện tại
    lunch: TripPlace | null; dinner: TripPlace | null; hotel: TripPlace | null;
  };
  export function toParts(days: EditDay[]): DayParts[];
  export function addPlace(parts: DayParts[], place: TripPlace, kind: Kind, duration: Duration):
    { parts: DayParts[]; error?: string; pinned?: string /* id điểm tham quan/phụ mới, không được bỏ */ };
  export function redistribute(parts: DayParts[], duration: Duration, pinned?: string):
    { parts: DayParts[]; dropped: TripPlace[]; warnings: string[] };
  export function computeGaps(stops: Stop[], day: DayParts, isLastDay: boolean): Gap[];
  ```

Quy tắc (từ spec):
- `toParts`: slot `visit`/`extra` → `sights`; `lunch`/`dinner`/`hotel` → trường tương ứng (stop hotel ĐẦU ngày là khách sạn đêm trước — bỏ qua, chỉ lấy hotel cuối ngày).
- `addPlace`: id đã có ở bất kỳ đâu → `error: "Địa điểm đã có trong lộ trình."`. `visit` → thêm vào cuối `sights` ngày 1, `pinned = id`. `food` → bữa trống (mọi ngày, trưa và tối) có anchor (`lunchAnchor`/`dinnerAnchor` với `startFrom` = hotel ngày trước) gần nhất theo `duration`; không có bữa trống → thêm như điểm phụ (`extra: true`), `pinned = id`. `hotel` → chuyến 1 ngày: `error: "Chuyến 1 ngày không cần chỗ nghỉ."`; điền mọi đêm trống (mọi ngày trừ ngày cuối); không còn đêm trống → thay hotel của đêm có điểm tham quan cuối ngày gần nhất.
- `redistribute`:
  - Không có điểm khóa: danh sách ưu tiên = `pinned` trước, rồi thứ tự ngày 1 → N; gọi `planDays(list, n, duration)`; giữ cờ `extra`. Kết quả phải bằng đúng `planDays`.
  - Có điểm khóa (thuật toán, không suy ra được từ chữ ký):
    ```
    1. base = planDays(tất cả điểm, như trên).days   // phân ngày tự nhiên
    2. điểm khóa → về đúng ngày của nó; điểm chưa khóa giữ ngày theo base
    3. ngày quá MAX_VISITS_PER_DAY: chuyển điểm chưa khóa xa tâm ngày nhất sang ngày còn chỗ gần nhất;
       không còn chỗ → bỏ (điểm chưa khóa, ít ưu tiên nhất, không bao giờ là pinned), vào dropped
    4. trong ngày dài L: điểm khóa vào chỉ số cũ, kẹp min(i, L-1), trùng → vị trí trống kế tiếp;
       vị trí trống lấp tham lam: chọn điểm chưa khóa còn lại có duration(prev, p) nhỏ nhất
       (vị trí 0: so với điểm khóa kế tiếp nếu có, nếu không thì giữ thứ tự ưu tiên);
       rồi 2-opt chỉ hoán đổi giữa các vị trí trống khi tổng di chuyển giảm
    ```
  - `dropped` không rỗng → warnings gồm `droppedWarning(dropped)`.
  - Quán / hotel không đổi.
- `computeGaps`: thiếu `lunch` → `{slot:"lunch", after}` với `after` = chỉ số trong `stops` của điểm `lunchAnchor` trả (−1 nếu không có); thiếu `dinner` → sau stop cuối không phải hotel; thiếu `hotel` và `!isLastDay` → sau stop cuối. Có đủ thì `[]`.

- [ ] **Step 1: Viết test** (fixture `mk(id, lat, lng)` như `arrange.test.ts`, `duration = estimateMinutes`):
  - `toParts tách sights, quán, khách sạn và bỏ hotel đầu ngày`
  - `addPlace từ chối địa điểm đã có` → `error` = `"Địa điểm đã có trong lộ trình."`, parts không đổi
  - `addPlace nhà hàng vào bữa trống gần nhất` (2 ngày, ngày 2 thiếu tối, quán gần điểm cuối ngày 2 → `parts[1].dinner.id === quán`)
  - `addPlace nhà hàng thành điểm phụ khi hết bữa trống` → sights có `extra: true`, `pinned` = id
  - `addPlace khách sạn điền mọi đêm trống`; `addPlace khách sạn thay đêm gần nhất khi đủ`; `addPlace khách sạn chuyến 1 ngày báo lỗi`
  - `redistribute không khóa bằng planDays` (so id theo ngày với `planDays`)
  - `redistribute giữ điểm khóa đúng ngày và vị trí`
  - `redistribute kẹp chỉ số điểm khóa khi ngày ngắn đi` (khóa ở chỉ số 4, ngày còn 2 điểm → ở cuối ngày, không mất)
  - `redistribute không bỏ điểm pinned khi mọi ngày đủ 5 điểm` → dropped không chứa pinned, warnings có `droppedWarning`
  - `redistribute giữ nguyên quán và khách sạn`
  - `computeGaps sinh ô trống đúng vị trí` (thiếu trưa/tối/hotel; ngày cuối không có gap hotel)
- [ ] **Step 2:** `bun test src/features/trip-planner/server/edit.test.ts` → FAIL.
- [ ] **Step 3:** Cài đặt `edit.ts` theo chữ ký và quy tắc trên.
- [ ] **Step 4:** `bun test src/features/trip-planner` → PASS.
- [ ] **Step 5: Commit** `feat(trip-planner): logic chia lại ngày có điểm khóa và thêm địa điểm`

---

### Task 3: `optimizeTrip` + `POST /api/trip-optimize` + gaps cho lộ trình AI

**Files:**
- Create: `src/features/trip-planner/server/optimize.ts`
- Create: `src/app/api/trip-optimize/route.ts`
- Modify: `src/features/trip-planner/server/build.ts` (mỗi `TripDay` có `gaps` qua `computeGaps`)
- Test: `src/features/trip-planner/server/optimize.test.ts`, thêm 1 case vào `build.test.ts`

**Interfaces:**
- Consumes: Task 2 (`toParts`, `addPlace`, `redistribute`, `computeGaps`), `scheduleDay` (Task 1), `toTripPlace`, `placeDetails` (`maps.ts`), `computeDurationMatrix`, `computeLegs` (`@/lib/google-routes`).
- Produces:
  ```ts
  export type OptimizeInput = { mode: "optimize" | "schedule"; title: string; days: EditDay[]; add?: string };
  export type OptimizeDeps = Pick<BuildDeps, "placeDetails" | "computeDurationMatrix" | "computeLegs">;
  export const optimizeInputSchema: z.ZodType<OptimizeInput>; // ≤ 7 ngày, ≤ 40 stop tổng, add chỉ khi mode optimize
  export async function optimizeTrip(input: OptimizeInput, deps?: OptimizeDeps):
    Promise<Extract<BuildResult, { status: "ok" | "error" }>>;
  ```
  Route: body JSON → `optimizeInputSchema.safeParse` (sai → 400 `{status:"error", message:"Dữ liệu không hợp lệ"}`) → `optimizeTrip` → `Response.json`. Ngoại lệ không lường → `{status:"error", message:"Không tối ưu được lộ trình, hãy thử lại."}`.

Luồng `optimizeTrip`: `toParts` → (nếu `add`) `placeDetails` (null/không vị trí → error `"Không lấy được thông tin địa điểm."`) → `classify` → `addPlace` (error → trả error) → mode `optimize`: `redistribute` (dùng ma trận Routes của mọi điểm tham quan/phụ nếu ≤ 25, lỗi → `estimateMinutes` + cảnh báo như `buildTrip`); mode `schedule`: giữ nguyên → mỗi ngày ma trận (điểm của ngày + quán + hotel + hotel đêm trước) → `scheduleDay` (`extra` từ cờ, `startFrom` = hotel ngày trước) → gắn `locked` vào stop theo id → `computeLegs` (lỗi → legs null + cảnh báo) → `computeGaps` → cảnh báo quán > `FAR_PICK_MIN` từ anchor. Trả `{status:"ok", itinerary:{title, days}, warnings}`.

- [ ] **Step 1: Viết test** với deps giả (theo mẫu `mkDeps` của `build.test.ts`):
  - `optimizeTrip thêm điểm tham quan và giữ số ngày` (2 ngày → vẫn 2 ngày, điểm mới có mặt)
  - `optimizeTrip không gọi tìm quán khi thiếu bữa` → deps không có `searchNearby`; ngày thiếu bữa có `gaps`
  - `optimizeTrip schedule giữ nguyên thứ tự` (đầu vào đảo thứ tự → đầu ra đúng thứ tự đó, giờ tính lại)
  - `optimizeTrip giữ cờ locked trên stop`
  - `optimizeTrip báo lỗi khi không lấy được chi tiết địa điểm thêm`
  - `optimizeTrip vẫn trả ok khi Routes lỗi` (warnings có cảnh báo ước lượng)
  - `optimizeInputSchema từ chối 8 ngày và 41 stop`
  - build.test.ts: `buildTrip sinh gaps cho bữa không có ứng viên`
- [ ] **Step 2:** `bun test src/features/trip-planner` → FAIL các test mới.
- [ ] **Step 3:** Cài đặt `optimize.ts`, route (đọc hướng dẫn Route Handler trong `node_modules/next/dist/docs/` trước), gaps trong `buildTrip`.
- [ ] **Step 4:** `bun test src/features/trip-planner` → PASS; `bunx tsc --noEmit` sạch.
- [ ] **Step 5: Commit** `feat(trip-planner): API tối ưu lại lộ trình khi sửa`

---

### Task 4: Chat — tool `suggestPlaces`, prompt, ngữ cảnh lộ trình hiện tại

**Files:**
- Modify: `src/features/trip-planner/server/tools.ts`
- Modify: `src/features/trip-planner/server/prompt.ts`
- Modify: `src/app/api/trip-chat/route.ts`
- Test: `src/features/trip-planner/server/prompt.test.ts` (mới)

**Interfaces:**
- Consumes: `placeDetails`, `toTripPlace`, `classify`, `Kind`.
- Produces:
  ```ts
  export type SuggestedPlace = TripPlace & { kind: Kind };
  // tool suggestPlaces: input { placeIds: string[] (1–8), note?: string }
  //   output { places: SuggestedPlace[] }  (id không lấy được chi tiết → bỏ)
  //   toModelOutput: text "Đã hiện N thẻ gợi ý: tên1, tên2…"
  export function tripInstructions(itinerarySummary?: string): string;
  export function summarizeItinerary(it: Itinerary): string; // "Ngày 1: A, B (trưa: X), …" — dùng ở client, đặt trong lib/format.ts
  ```
  Route nhận body `{ id, messages, itinerary?: string }` (cắt ≤ 4000 ký tự), truyền vào `tripInstructions`.

Prompt (sửa `BASE`): thêm đoạn — khi đã có lộ trình và người dùng hỏi gợi ý / muốn thêm, đổi điểm, quán, khách sạn → `searchWeb` (nếu cần) + `findPlace` rồi gọi `suggestPlaces` với placeId đã chọn, trả lời 1–2 câu, KHÔNG gọi `arrangeTrip`. Thay câu "Mỗi yêu cầu mới của người dùng → làm lại từ bước 1 và tạo lộ trình mới." bằng: "Chỉ lập lộ trình mới (từ bước 1) khi người dùng muốn một chuyến khác (nơi đến hoặc số ngày khác) hoặc nói rõ lập lại." Khi có `itinerarySummary`, nối `\nLộ trình hiện tại (người dùng có thể đã sửa tay):\n{summary}`.

- [ ] **Step 1: Viết test** `tripInstructions nối lộ trình hiện tại` (có chuỗi summary) và `tripInstructions không có lộ trình thì không nối`; `summarizeItinerary` cho lộ trình 2 ngày ra đúng chuỗi.
- [ ] **Step 2:** chạy → FAIL.
- [ ] **Step 3:** Cài đặt tool, prompt, route.
- [ ] **Step 4:** `bun test src/features/trip-planner` PASS; `bunx tsc --noEmit` sạch.
- [ ] **Step 5: Commit** `feat(trip-planner): AI gợi ý địa điểm để thêm vào lộ trình`

---

### Task 5: Client — lộ trình là dữ liệu riêng + hook sửa

**Files:**
- Modify: `src/features/trip-planner/lib/storage.ts` (`Trip.appliedCallId: string | null`, `createTrip` đặt null)
- Create: `src/features/trip-planner/lib/edit-client.ts`
- Create: `src/features/trip-planner/lib/edit-client.test.ts`
- Create: `src/features/trip-planner/lib/use-itinerary-editor.ts`
- Modify: `src/features/trip-planner/components/trip-planner-page.tsx`

**Interfaces:**
- Consumes: `EditDay` (Task 2, import type), `OptimizeInput` (Task 3, import type), `summarizeItinerary` (Task 4).
- Produces:
  ```ts
  // edit-client.ts (thuần, trừ requestOptimize)
  export function toEditDays(it: Itinerary): EditDay[];      // bỏ stop hotel đầu ngày
  export function removeStop(days: EditDay[], di: number, si: number): EditDay[];  // si = chỉ số trong itinerary stops
  export function moveStop(days: EditDay[], from: {di:number; si:number}, to: {di:number; si:number}): EditDay[]; // stop kéo → locked: true
  export function toggleLock(days: EditDay[], di: number, si: number): EditDay[];
  export function hasPlace(it: Itinerary | null, placeId: string): boolean;
  export function canRemove(it: Itinerary, di: number, si: number): boolean; // false nếu là điểm tham quan/phụ cuối cùng
  export function pendingItinerary(messages: TripChatMessage[], appliedCallId: string | null):
    { callId: string; itinerary: Itinerary; warnings: string[] } | null; // arrangeTrip ok cuối, chỉ khi callId ≠ appliedCallId
  export function migrateTrip(t: Trip): Trip; // thiếu appliedCallId → = callId của arrangeTrip ok cuối (hoặc null)
  export async function requestOptimize(input: OptimizeInput): Promise<BuildResult>; // fetch /api/trip-optimize; lỗi mạng → {status:"error", message:"Không kết nối được máy chủ."}
  // use-itinerary-editor.ts
  export function useItineraryEditor(args: { itinerary: Itinerary | null; onChange: (it: Itinerary, warnings: string[]) => void }):
    { busy: boolean; error: string | null; add(placeId: string): void; remove(di: number, si: number): void;
      move(from: {di:number; si:number}, to: {di:number; si:number}): void; toggleLock(di: number, si: number): void; reoptimize(): void };
  ```
  Chỉ số `si` dùng ở mọi nơi = chỉ số trong `itinerary.days[di].stops` (giống key `${di}-${si}` hiện tại); `edit-client` tự quy đổi khi bỏ hotel đầu ngày. `toggleLock` chỉ đổi dữ liệu (gọi `onChange` với itinerary đã đổi cờ), không gọi API. `busy` = true → mọi hàm khác no-op. Lỗi → `error` hiển thị, giữ lộ trình cũ.

`TripWorkspace`: `itinerary`, `warnings`, `appliedCallId` thành state khởi tạo từ `migrateTrip(initialTrip)`. Effect: `pendingItinerary(messages, appliedCallId)` khác null → set cả ba. Effect lưu giữ như cũ nhưng ghi `appliedCallId`. Bỏ dùng `latestItinerary` để hiển thị. Transport gửi `itinerary: summarizeItinerary(itinerary)` kèm mỗi request (xem `node_modules/ai` cho `DefaultChatTransport` `body` / `prepareSendMessagesRequest`; dùng ref để luôn lấy bản mới nhất). Truyền editor xuống timeline / map / chat ở Task 6–7.

- [ ] **Step 1: Viết test** (`edit-client.test.ts`):
  - `pendingItinerary bỏ qua kết quả đã áp` (cùng callId → null) và `pendingItinerary trả kết quả arrangeTrip mới`
  - `pendingItinerary không coi tin nhắn không có arrangeTrip là lộ trình mới` (tin cuối chỉ có text → null khi đã áp bản trước)
  - `migrateTrip đặt appliedCallId cho trip cũ` (trip không có trường → callId arrangeTrip ok cuối)
  - `toEditDays bỏ hotel đầu ngày`; `removeStop xóa đúng stop theo chỉ số hiển thị`
  - `moveStop sang ngày khác và tự khóa`; `toggleLock bật tắt`
  - `canRemove false với điểm tham quan cuối cùng`, `true với quán`
  - `hasPlace`
- [ ] **Step 2:** `bun test src/features/trip-planner/lib` → FAIL.
- [ ] **Step 3:** Cài đặt `storage.ts`, `edit-client.ts`, hook, sửa `TripWorkspace`.
- [ ] **Step 4:** `bun test src/features/trip-planner` PASS; `bunx tsc --noEmit` sạch.
- [ ] **Step 5: Commit** `feat(trip-planner): lưu lộ trình riêng khỏi chat và hook sửa lộ trình`

---

### Task 6: Timeline — kéo thả, khóa, xóa, ô trống, "Tối ưu lại"

**Files:**
- Modify: `src/features/trip-planner/components/itinerary-timeline.tsx`
- Modify: `src/features/trip-planner/components/trip-planner-page.tsx` (truyền props)

**Interfaces:**
- Consumes: `useItineraryEditor` return (Task 5), `canRemove`, `Gap`.
- Produces: props mới của `ItineraryTimeline`: `editor: ReturnType<typeof useItineraryEditor>`, `onFillGap: () => void` (page: chuyển tab "map" và focus ô tìm kiếm qua ref/callback của TripMap).

Hành vi (spec mục Giao diện): tay kéo `GripVerticalIcon` chỉ trên stop `visit`/`extra`, kéo trong ngày và sang ngày khác (dnd-kit multi-container, cảm biến Pointer + Touch + Keyboard, theo mẫu `tour-stop-picker.tsx`); thả → `editor.move`. Stop hotel đầu ngày và quán/khách sạn không kéo được. Nút `LockIcon`/`LockOpenIcon` (chỉ visit/extra, `aria-label` "Khóa điểm"/"Mở khóa điểm") → `editor.toggleLock`. Nút `XIcon` (`aria-label` "Xóa khỏi lộ trình", `disabled` khi `!canRemove`, `title` "Không thể xóa điểm tham quan cuối cùng") → `editor.remove`; không hiện trên hotel đầu ngày. Ô trống theo `day.gaps`: dòng nét đứt "Chưa có bữa trưa" / "Chưa có bữa tối" / "Chưa có chỗ nghỉ", bấm → `onFillGap`. Ngày không có điểm tham quan → "Ngày này chưa có điểm tham quan". Nút "Tối ưu lại" ở đầu danh sách → `editor.reoptimize`. `editor.busy` → lớp phủ mờ + `LoaderIcon` quay, MỌI nút sửa và kéo `disabled`. `editor.error` → khối đỏ như khung chat. Xem một ngày → chỉ kéo trong ngày đó.

- [ ] **Step 1:** Cài đặt.
- [ ] **Step 2:** `bunx tsc --noEmit` và `bun run lint` sạch.
- [ ] **Step 3:** Chạy app (`bun run dev`, cổng 2612), mở một lộ trình có sẵn: kéo sang ngày khác (điểm hiện khóa, giờ tính lại), bật/tắt khóa, xóa một điểm (tối ưu lại, số ngày giữ nguyên), xóa quán (hiện ô trống), bấm "Tối ưu lại". Chụp màn hình làm bằng chứng.
- [ ] **Step 4: Commit** `feat(trip-planner): kéo thả, khóa và xóa điểm trên timeline`

---

### Task 7: Nút thêm trên bản đồ và thẻ gợi ý trong chat

**Files:**
- Modify: `src/features/trip-planner/components/trip-map.tsx`
- Modify: `src/features/trip-planner/components/trip-message.tsx`
- Modify: `src/features/trip-planner/components/trip-planner-page.tsx`

**Interfaces:**
- Consumes: editor (Task 5), `hasPlace`, `canRemove`, `SuggestedPlace` (Task 4, import type).
- Produces: `TripMap` props mới `onAdd(placeId)`, `onRemove(di, si)`, `busy`, `canRemoveActive: boolean`, và hàm focus ô tìm kiếm (ref imperative hoặc prop `focusSearchSignal: number`) cho Task 6 `onFillGap`. `TripMessage` props mới `onAdd(placeId)`, `isAdded(placeId) => boolean`, `busy`.

Bản đồ: thẻ chi tiết từ tìm kiếm có nút "Thêm vào lộ trình" (đã có → "Đã có trong lộ trình", vô hiệu; chưa có lộ trình → ẩn); thẻ của điểm dừng có nút "Xóa khỏi lộ trình" (vô hiệu khi `!canRemoveActive`). Thêm xong → đóng thẻ tìm kiếm. Chat: phần `tool-suggestPlaces` có output → lưới thẻ (ảnh qua `/api/place-photo/...` như chỗ khác dùng `photo`, tên, địa chỉ, rating, nhãn loại "Tham quan"/"Ăn uống"/"Chỗ nghỉ") + nút "Thêm vào lộ trình"/"Đã thêm"; đang chạy → `Status` "Đang tìm gợi ý...". Không có lộ trình → nút ẩn.

- [ ] **Step 1:** Cài đặt.
- [ ] **Step 2:** `bunx tsc --noEmit`, `bun run lint`, `bun test src/features/trip-planner` sạch.
- [ ] **Step 3:** Chạy app: tìm "Hang Múa" trên bản đồ → Thêm (lộ trình tối ưu lại, số ngày giữ nguyên); thêm lại → "Đã có trong lộ trình"; chat "gợi ý thêm quán ăn tối" → thẻ gợi ý → Thêm → vào bữa trống; gửi chat thường "cảm ơn" → lộ trình không đổi; tải lại trang → các sửa còn nguyên.
- [ ] **Step 4: Commit** `feat(trip-planner): thêm địa điểm từ bản đồ và thẻ gợi ý AI`
