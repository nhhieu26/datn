# Sửa lộ trình: thêm / xóa / kéo thả / khóa + tự tối ưu lại

Ngày: 2026-12-03 · Bổ sung cho `2026-12-03-trip-planner-v2-design.md` (bỏ mục "sửa tay lộ trình" khỏi "Không làm")

## Mục đích

Lộ trình AI lập ra hiện chỉ để xem. Người dùng muốn tự chỉnh: thêm/xóa địa điểm, nhà hàng, khách sạn; kéo thả
tự sắp xếp; khóa điểm để tối ưu không xếp lại. Thêm/xóa thì hệ thống tự tối ưu lại cả chuyến.

## Quyết định của người dùng

1. **Thêm** từ (a) thẻ chi tiết địa điểm trên bản đồ (ô tìm kiếm Google Places), (b) thẻ gợi ý trong khung chat AI.
2. **Thêm/xóa → tối ưu lại cả chuyến:** số ngày GIỮ NGUYÊN, chia lại điểm tham quan cho các ngày (như lúc AI lập).
   Không tạo ngày mới.
3. **Quán ăn/khách sạn không bao giờ tự chọn khi sửa** (phương án C): bữa/đêm trống hiện ô "Chưa có bữa trưa /
   bữa tối / chỗ nghỉ", người dùng tự thêm.
4. **Kéo thả** để tự sắp xếp.
5. **Khóa** điểm: tối ưu không di chuyển điểm đó.
6. **Kiến trúc:** API tối ưu riêng ở server (`POST /api/trip-optimize`), lộ trình thành dữ liệu riêng của trip;
   chat thêm tool gợi ý. (Đã loại: tối ưu ở trình duyệt — giờ đi lại kém chính xác, vẫn cần server cho tuyến;
   mọi sửa qua AI — chậm 10–20 s/lần, tốn token, trái quyết định 3.)

## Quyết định của Claude (người dùng xem lại)

- Kéo thả **không** tự tối ưu; điểm vừa kéo **tự khóa** (nếu không, lần thêm/xóa sau sẽ xếp lại mất). Có nút
  "Tối ưu lại" cho cả chuyến.
- **Khóa = giữ nguyên ngày và vị trí** (thứ tự trong ngày). Giờ đến vẫn tính lại.
- **Quán/khách sạn không bao giờ bị tối ưu di chuyển** (hệ quả của quyết định 3): giữ đúng ngày + bữa/đêm của nó
  dù ngày bị chia lại. Vì vậy chúng luôn "đứng yên", không cần nút khóa; xa điểm trước bữa > 45′ thì cảnh báo
  (như hiện nay). Hàng quán/khách sạn **không kéo thả được**, chỉ xóa được; muốn đổi thì xóa rồi thêm.
  Kéo thả + khóa áp dụng cho điểm tham quan (và "điểm phụ", dưới).
- **Thêm nhà hàng:** vào bữa trống (trưa/tối, mọi ngày) có điểm đứng trước bữa gần nó nhất. Không còn bữa trống →
  thành "điểm phụ" (dừng 60′, như quán cà phê), tham gia chia ngày như điểm tham quan.
- **Thêm khách sạn:** điền mọi đêm trống. Không còn đêm trống → thay khách sạn của đêm có điểm cuối ngày gần nó nhất.
  Chuyến 1 ngày (không có đêm) → báo "Chuyến 1 ngày không cần chỗ nghỉ", không thêm.
- **Thêm điểm tham quan** khi mọi ngày đã đủ 5 điểm: bỏ điểm *chưa khóa, ít ưu tiên nhất* (điểm cuối danh sách ưu
  tiên), kèm cảnh báo như hiện nay. Điểm vừa thêm không bao giờ bị bỏ.
- **Xóa:** số ngày giữ nguyên. Không cho xóa điểm tham quan cuối cùng của chuyến (nút bị vô hiệu, có tooltip).
  Chia xong mà một ngày không còn điểm tham quan → ngày đó vẫn giữ (có thể còn quán/khách sạn), hiện "Ngày này
  chưa có điểm tham quan".
- Điểm đã có trong lộ trình → nút thêm hiện "Đã có trong lộ trình" (vô hiệu).
- Chat lập lộ trình MỚI (arrangeTrip ok) vẫn thay toàn bộ lộ trình, kể cả bản đã sửa tay.

## Thay đổi dữ liệu

```ts
// types.ts
export type Slot = "visit" | "extra" | "lunch" | "dinner" | "hotel";   // + "extra" = điểm phụ 60′
export type Stop = { time: string; slot: Slot; durationMin: number; place: TripPlace; locked?: boolean };
export type Gap = { slot: "lunch" | "dinner" | "hotel"; after: number }; // hiển thị sau stops[after] (-1 = đầu ngày)
export type TripDay = { start: string; end: string; stops: Stop[]; legs: Leg[]; gaps?: Gap[] };
```

`storage.ts` — `Trip` thêm `appliedCallId: string | null`: toolCallId của arrangeTrip ok đã áp vào `trip.itinerary`.

**Nguồn sự thật đổi:** `trip.itinerary` (localStorage) là lộ trình hiển thị. Khi chat có arrangeTrip ok với
toolCallId ≠ `appliedCallId` → ghi đè `trip.itinerary`, cập nhật `appliedCallId`. Bỏ việc suy lộ trình từ tin nhắn
mỗi lần render (`latestItinerary` chỉ còn dùng để phát hiện kết quả mới). Trip cũ (chưa có `appliedCallId`) → coi
arrangeTrip ok cuối cùng là đã áp.

Lộ trình AI lập: ngày nào không tìm được quán/khách sạn cũng sinh `gaps` tương ứng.

## API `POST /api/trip-optimize`

```ts
// request
{ mode: "optimize" | "schedule";
  title: string;
  days: { stops: { place: TripPlace; slot: Slot; locked?: boolean }[] }[];   // trạng thái hiện tại SAU khi xóa/kéo
  add?: string;            // placeId cần thêm (chỉ mode optimize)
}
// response = BuildResult dạng ok | error (không có needs_picks)
```

- `add`: server lấy Place Details (đã có cache), phân loại bằng `classify()` sẵn có (visit / food / hotel), áp quy
  tắc thêm ở trên. Không có vị trí → error "Không lấy được thông tin địa điểm".
- **`optimize`** (sau thêm/xóa, nút "Tối ưu lại"):
  - Quán/khách sạn giữ nguyên ngày + bữa/đêm. Điểm tham quan + điểm phụ: điểm khóa giữ (ngày, chỉ số trong các điểm
    tham quan/phụ của ngày); điểm chưa khóa được chia lại theo ngày và sắp thứ tự.
  - Không có điểm khóa → kết quả phải trùng `planDays` hiện nay (cùng đầu vào → cùng chia ngày như AI).
  - Thứ tự ưu tiên cho `planDays` = thứ tự hiện tại trong lộ trình (ngày 1 → N), điểm vừa thêm đặt đầu
    (không bị bỏ).
  - Sau chia: `scheduleDay` (dùng `durationMin` của từng stop: 90′ tham quan, 60′ điểm phụ), ma trận Routes,
    `computeLegs`, sinh `gaps` cho bữa/đêm trống. Không gọi Nearby/Text Search (không tự tìm quán).
- **`schedule`** (chỉ sau kéo thả): giữ nguyên ngày + thứ tự, chỉ tính lại giờ, legs, gaps. Mọi thao tác xóa
  (kể cả xóa quán/khách sạn) dùng `optimize`.
- Lỗi Routes → dùng ước lượng như `buildTrip` (kèm cảnh báo), không fail cả request.
- Không cần đăng nhập (lộ trình chỉ ở localStorage), giống `/api/trip-chat`. Giới hạn đầu vào bằng zod:
  ≤ 7 ngày, ≤ 40 stop.

Logic thuần (chia ngày có điểm khóa, gán quán/khách sạn mới, sinh gaps) đặt trong `server/edit.ts`, test bằng
`bun:test` như `arrange.test.ts`; I/O (details, matrix, legs) qua deps giống `BuildDeps`.

## Giao diện

**Timeline** (`itinerary-timeline.tsx`):

```
Ngày 1                     12,4 km      [Tối ưu lại]
 ⋮⋮ 1  Tràng An          🔒  ✕
    2  Nhà hàng Dê núi        ✕        (không có tay kéo, không khóa)
 ⋮⋮ 3  Hang Múa          🔓  ✕
    ┄  Chưa có bữa tối
    4  Khách sạn Tam Cốc      ✕
```

- Tay kéo `⋮⋮` (dnd-kit: `@dnd-kit/core` + `@dnd-kit/sortable`, cảm biến chuột + chạm + bàn phím) trên điểm tham
  quan/phụ; kéo trong ngày và sang ngày khác. Thả → stop đó `locked: true` → gọi `schedule`.
- Icon khóa bấm để bật/tắt (chỉ đổi dữ liệu, không gọi API). Nút ✕ → xóa → gọi `optimize`.
- Ô trống `┄ Chưa có …` nằm theo `gaps`; bấm → chuyển sang bản đồ, focus ô tìm kiếm (mobile: tab Bản đồ).
- Nút "Tối ưu lại" một nút ở đầu danh sách (không theo ngày).
- Đang gọi API: phủ mờ + spinner trên timeline, khóa mọi thao tác sửa; một request một lúc. Lỗi → giữ lộ trình
  cũ, hiện thông báo đỏ ngắn như khung chat.
- Chế độ xem "Tất cả" và từng ngày đều kéo thả được (xem một ngày thì chỉ kéo trong ngày đó).

**Bản đồ** (`trip-map.tsx`): thẻ chi tiết của kết quả tìm kiếm thêm nút "Thêm vào lộ trình" (hoặc "Đã có trong
lộ trình"). Thẻ của một điểm dừng thêm nút "Xóa khỏi lộ trình". Chưa có lộ trình → không hiện nút thêm.

**Chat:** tool mới `suggestPlaces` (server, `tools.ts`):

```ts
inputSchema: { placeIds: string[] (1–8, từ findPlace), note?: string }
execute: Place Details từng id → { places: (TripPlace & { kind: "visit" | "food" | "hotel" })[] }
```

`trip-message.tsx` hiển thị mỗi địa điểm thành thẻ (ảnh, tên, địa chỉ, rating) + nút "Thêm vào lộ trình" (gọi
cùng luồng thêm như bản đồ). Prompt (`prompt.ts`): khi đã có lộ trình và người dùng hỏi gợi ý/thêm/đổi điểm, quán,
khách sạn → searchWeb + findPlace rồi `suggestPlaces`, KHÔNG gọi arrangeTrip; chỉ lập lộ trình mới khi người dùng
yêu cầu chuyến mới (thay câu "Mỗi yêu cầu mới → làm lại từ bước 1"). Route `/api/trip-chat` nhận thêm
`itinerary` tóm tắt (tên điểm theo ngày) trong body và nối vào instructions để AI biết lộ trình hiện tại (đã sửa).

## Không làm

Hoàn tác/làm lại; đổi số ngày; tự chọn quán/khách sạn khi sửa; sửa giờ bằng tay; kéo thả quán/khách sạn;
đồng bộ nhiều thiết bị / DB; AI tự sửa lộ trình qua chat.

## Thất bại dù chạy được (anti-goals)

- Kéo thả xong, lần thêm sau xếp lại mất thứ tự đã kéo.
- Sửa tay xong, gửi một tin nhắn chat bình thường thì lộ trình bị thay bằng bản AI cũ.
- Tối ưu làm biến mất quán/khách sạn người dùng đã có, hoặc tự chèn quán người dùng không chọn.

## Kiểm thử

- `bun test`: `edit.ts` — chia ngày có/không có điểm khóa (không khóa = `planDays`), gán nhà hàng vào bữa trống
  gần nhất / thành điểm phụ, khách sạn điền đêm trống / thay đêm gần nhất, gaps đúng vị trí, điểm vừa thêm không
  bị bỏ khi đủ 5 điểm/ngày.
- Chạy app: thêm từ bản đồ, thêm từ thẻ gợi ý chat, xóa, kéo sang ngày khác, khóa rồi thêm điểm, gửi chat thường
  sau khi sửa (lộ trình giữ nguyên).
