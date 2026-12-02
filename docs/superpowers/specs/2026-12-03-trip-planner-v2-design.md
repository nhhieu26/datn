# AI tạo lộ trình v2 — viết lại từ đầu

Ngày: 2026-12-03 · Thay thế `2026-12-02-trip-planner-rewrite-design.md` · Trạng thái: người dùng yêu cầu "viết lại, xóa hết file cũ"

## Vì sao viết lại

Bản trước còn dựa vào `places.ts` cũ (xác định khu vực + bán kính + cache miss). Kết quả đo qua Langfuse (5 yêu cầu mẫu):
`findPlace` chỉ tìm thấy 44%, Hội An 16/75 do Google không còn đơn vị hành chính "Hội An" sau sáp nhập
(và miss bị cache 24h); quán ăn tên từ Facebook gần như không tra được (Hải Dương 1/5) nên thiếu bữa;
AI thử lại vô hạn (75 lần findPlace, 188k token).

## Nguyên tắc (giữ của người dùng)

1. Dữ liệu từ web, mới nhất (Tavily). 2. Code tự sắp xếp. 3. AI chỉ tìm, hỏi lại, viết text. 4. Tối giản.

## Thay đổi so với bản trước

- **Xóa toàn bộ** `src/features/trip-planner/**` và `src/app/api/trip-chat/route.ts`, viết mới. Không import gì từ
  `src/features/customer/chat/lib/places.ts`; trả `places.ts` về đúng bản trước nhánh (commit `0d9183e`).
- **Không dùng DB.** `placeId` = Google place id. `arrangeTrip` lấy chi tiết bằng Place Details.
- **findPlace** = 1 lần Google Maps Text Search `"{tên}, {nơi đến}"` (regionCode VN, languageCode vi, tối đa 8 kết quả),
  trả **cả danh sách ứng viên** (placeId, tên, địa chỉ, loại, rating, số review) cho AI. **AI tự chọn** ứng viên đúng
  (hoặc không chọn cái nào). Code không so tên, không chọn hộ. Không xác định khu vực, không cache.
- **Lọc lạc chỗ:** trong `arrangeTrip`, điểm cách trung vị tọa độ các điểm tham quan > 150 km → bỏ, cảnh báo.
- **Quán ăn / chỗ ở do code tự lấp:** ưu tiên quán/chỗ ở AI đưa (từ web) nếu đủ gần; thiếu thì Places Nearby
  Search quanh vị trí đứng trước bữa / quán ăn tối (lọc rating ≥ 4.0, đủ review, xếp theo rating × log(review)).
  Mỗi ngày có bữa trưa (≥ 11:00), bữa tối (≥ 18:00), hotel mọi đêm trừ đêm cuối; quán không lặp trong chuyến.
- **Chặn thử lại trong code:** tối đa 30 lần `findPlace` mỗi lượt; quá → tool trả `limit` bảo AI gọi `arrangeTrip`.

## Giữ nguyên

4 tool (`askUser`, `searchWeb` Tavily, `findPlace`, `arrangeTrip`); `src/lib/tavily.ts`, `src/lib/google-routes.ts`;
thuật toán ngày (08:00, ≤ 4 điểm/ngày, tham quan 90′, bữa 60′, NN + 2-opt, chia ngày cân bằng, > 12h chỉ cảnh báo);
Langfuse trace `trip-chat`; giao diện chat + bản đồ + danh sách, lưu localStorage; đường dẫn `/trip-planner`,
`/trip-planner/[id]`; `/chat` vẫn gọi `createTrip`, `setPendingPrompt` từ `@/features/trip-planner/lib/storage`.

## Không làm

Trend score, cá nhân hóa, chọn phương tiện, sửa tay lộ trình, chỉnh lộ trình qua chat, cache web search, DB.
