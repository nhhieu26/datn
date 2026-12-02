# Viết lại AI tạo lộ trình (trip planner) — thiết kế

Ngày: 2026-12-02 · Trạng thái: chờ duyệt

## 1. Mục đích

Lộ trình hiện tại cho kết quả kém: LLM phải tự điền mọi tham số (`placeId`, `slot`, `time`,
`durationMin`, `start`, `end`, `note`) trong khi không biết tọa độ, chỉ chọn được từ 8 kết quả
Places theo keyword, rồi bị server bắt sửa lặp lại vì sai quy tắc bữa ăn.

Thiết kế mới theo nguyên tắc của người dùng:

1. **Dữ liệu lấy từ web, mới nhất.**
2. **Code tự sắp xếp lộ trình.**
3. **AI chỉ tìm, hỏi lại và viết text** — không quyết định giờ giấc, thứ tự, chia ngày.
4. **Tối giản** — bỏ mọi thứ không phục vụ luồng trên.

## 2. Luồng

```
Người dùng chat: "Hà Giang 3 ngày"
  │  thiếu nơi đến / số ngày → askUser
  ▼
AI gọi searchWeb (vài lần: điểm tham quan, quán ăn, chỗ ở)  → text bài viết + link nguồn
  ▼
AI đọc, lấy tên địa điểm → gọi findPlace cho từng tên       → placeId + tọa độ (Google Maps)
  ▼
AI gọi arrangeTrip(days, placeIds)                          → CODE xếp lộ trình (hiện bên trái)
  ▼
AI viết đoạn tóm tắt ngắn trong chat
```

## 3. Tool của AI (đúng 4 tool)

| Tool | Input | Làm gì | Output cho model |
|---|---|---|---|
| `askUser` | `question`, `options` (2–4) | Giữ nguyên như hiện tại (client trả lời qua `addToolOutput`) | câu trả lời |
| `searchWeb` | `query`, `recentOnly?` | Gọi **Tavily Search API** (kết quả thô, giữ đúng cú pháp `site:`). `recentOnly` → `time_range: "month"` | `{ results: {title,url,content,publishedDate}[] }` |
| `findPlace` | `name`, `location`, `kind` (hotel/restaurant/destination) | Dùng lại `findPlaceByName` trong `places.ts` | `{ placeId, name, address, lat, lng }` hoặc `not_found` |
| `arrangeTrip` | `title`, `days` (1–7), `placeIds[]` | Code xếp lộ trình (mục 4) | tóm tắt từng ngày (giờ + tên), tổng km, cảnh báo |

Bỏ: `searchPlaces`, `searchWeb` cũ (dạng trả danh sách place), `setItinerary`.

Chi tiết (mình chọn):
- `findPlace` trả `placeId` = **id trong DB** (`ExternalPlace.id`), không phải Google place id.
  `location` = địa danh như người dùng nói. Cần tách trạng thái: khu vực trùng tên →
  `{ status: "ambiguous", options }` để AI gọi `askUser`; không tìm thấy → `not_found` (AI bỏ qua
  tên đó). Việc cùng một nơi bị lưu đè `kind` khi tìm với kind khác: chấp nhận.
- `searchWeb` (Tavily, đã test 2026-12-02): `search_depth: "advanced"`, `max_results: 20`,
  **không** gửi `country` (có nó → 0 kết quả). Bài Facebook không có ngày đăng nên truy vấn
  `site:facebook.com` không dùng `recentOnly`. Mỗi kết quả cắt `content` 300 ký tự. Timeout 20s;
  lỗi/timeout → `{ status: "error" }` để AI thử truy vấn khác hoặc dùng kết quả đã có.
- Chiến lược truy vấn (ghi trong prompt), chạy song song: 1 truy vấn mở `recentOnly` (bắt nội dung
  mới: blog, TikTok, YouTube) + các truy vấn `site:facebook.com` cho điểm check-in, quán ăn, chỗ ở.
  Bỏ qua bài quảng cáo (số điện thoại, "inbox", "liên hệ đặt tour").
- Link nguồn hiển thị chỉ lấy từ `url` Tavily trả về, model không tự viết link (grounding Gemini
  từng bịa link Facebook).
- Số lượng AI cần gom (ghi trong prompt): khoảng 4 điểm tham quan × số ngày, 2 quán × số ngày,
  1–2 chỗ ở nếu từ 2 ngày. AI gọi `findPlace` song song trong một bước.
- Route: `stopWhen` 20 bước, `maxDuration` 300s.

## 4. Thuật toán xếp lộ trình (code, tất định)

Đầu vào: danh sách place (đã có `kind`, tọa độ) + số ngày. Phương tiện cố định ô tô (`DRIVE`).

1. **Tách theo loại** đọc từ `kind` của `ExternalPlace` (`getPlacesByIds`): điểm tham quan,
   quán ăn, chỗ ở. Thứ tự `placeIds` AI gửi = mức ưu tiên (nơi nhắc nhiều nhất lên trước).
2. **Giới hạn (mình chọn):** tối đa 4 điểm tham quan/ngày. Dư thì bỏ các điểm cuối danh sách
   (ưu tiên thấp) và trả cảnh báo. Thiếu (< 1 điểm/ngày) thì vẫn xếp, cảnh báo "ít điểm".
3. **Thứ tự tham quan:** ma trận thời gian Routes (≤25 điểm) → láng giềng gần nhất + 2-opt
   (dùng lại `bestOrder` trong `itinerary.ts`) thành một chuỗi đi liên tục, xuất phát từ điểm
   tham quan ưu tiên cao nhất.
4. **Chia ngày:** cắt chuỗi thành `days` đoạn liền nhau, cân bằng theo tổng thời gian (tham quan
   + di chuyển). Ngày quá 12 tiếng chỉ cảnh báo, không bỏ thêm điểm.
5. **Trình tự một ngày:** xuất phát 08:00 (ngày 1 từ điểm tham quan đầu; ngày sau từ hotel đêm
   trước) → tham quan buổi sáng → **bữa trưa** sau điểm kết thúc gần 11:30 nhất → tham quan buổi
   chiều → **bữa tối** → **hotel** (trừ ngày cuối).
   - Quán: chọn quán chưa dùng, gần điểm đứng ngay trước bữa nhất. Hết quán thì bỏ bữa, cảnh báo.
   - Hotel: gần quán ăn tối (hoặc điểm cuối ngày nếu không có bữa tối) nhất; một hotel dùng được
     nhiều đêm. Không có hotel nào thì bỏ, cảnh báo.
6. **Giờ giấc:** cộng dồn thời lượng mặc định (mình chọn: tham quan 90′, bữa ăn 60′) và thời
   gian di chuyển thật từ ma trận. `end` của ngày = giờ tới điểm cuối.
7. **Chặng đường:** `computeLegs` như hiện tại để có polyline + km cho bản đồ.
8. Lỗi Routes (ma trận) → dùng khoảng cách đường chim bay để xếp, cảnh báo.

Đầu ra vẫn là kiểu `Itinerary` hiện có (`days[].stops[]` với `slot`, `time`, `durationMin`,
`legs`), để bản đồ và danh sách bên trái dùng lại được.

## 5. Prompt

Ngắn: vai trò, luồng 5 bước ở mục 2, quy tắc "chỉ dùng placeId do findPlace trả", "không tự
xếp giờ", "sau arrangeTrip chỉ tóm tắt 2–4 câu, kèm 1–3 link nguồn web". Không còn quy tắc bữa
ăn/thời lượng trong prompt.

## 6. Giao diện

Giữ: khung chat, câu hỏi `askUser`, bản đồ, danh sách lộ trình, lưu trip ở localStorage.

Bỏ (mình chọn, theo yêu cầu "tối giản"):
- Chọn phương tiện (`mode`) và mọi chỗ truyền `mode`.
- Sửa tay lộ trình (xóa điểm) và API `/api/trip-route`.
- Gửi "lộ trình hiện tại" vào prompt để chat chỉnh sửa — mỗi yêu cầu tạo lộ trình mới.
- Code chết sau khi bỏ: `validateDay`, `optimizeDay`, `buildItinerary`, `tripRouteSchema`,
  `travelModeSchema` → xóa. Trip cũ trong localStorage còn trường `mode`: bỏ qua khi đọc, không
  làm hỏng. `date` và `note` của stop: không điền.

`trip-message.tsx`: dòng trạng thái cho `searchWeb` ("Đang tìm trên web…", "Đã đọc N nguồn"),
`findPlace` (gộp: "Đã định vị N địa điểm"), `arrangeTrip` ("Đang sắp xếp lộ trình…").

## 7. Đánh giá qua Langfuse

Trace đã có (`withTrace`, name `trip-chat`). Sau khi xong, chạy 5 yêu cầu mẫu trên dev server:
"Hà Giang 3 ngày", "Ninh Bình 2 ngày", "Hải Dương 1 ngày", "Đà Lạt 3 ngày", "Hội An 2 ngày".
Dùng Langfuse MCP so sánh với trace `trip-chat` cũ:

- số bước / số lần gọi tool, có vòng sửa lỗi hay không
- độ trễ toàn lượt, token
- tỉ lệ `findPlace` trả `not_found`
- `arrangeTrip` có lỗi/cảnh báo không, số điểm mỗi ngày, có đủ bữa và chỗ ở không

## 8. Không làm

Trend score, chấm điểm Bayes, cá nhân hóa, mùa vụ, chọn phương tiện, chỉnh sửa lộ trình qua chat,
cache web search.

## 9. Ràng buộc

- Next.js bản mới (đọc `node_modules/next/dist/docs/` trước khi đụng route/API).
- Model `gemini-3-flash-preview` qua `vertex` như hiện tại; AI SDK đang dùng (`streamText`, `tool`).
- Không đổi schema Prisma (`ExternalPlace*` dùng chung DB với app khác).
- `searchWeb` gọi Tavily qua `fetch` (không thêm SDK), key `TAVILY_API_KEY` trong `.env.local`.
  Gói miễn phí 1.000 credit/tháng.
