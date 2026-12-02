# Tự điền nhanh form nhà hàng/khách sạn từ Google Maps + AI

## Ý định
Nhà cung cấp muốn tạo nhà hàng/khách sạn **nhanh**, gõ tay ít nhất. Ô "Tìm trên Google Maps để tự điền"
(`src/shared/components/google-place-autofill.tsx`) đã điền tên, địa chỉ, tỉnh, vị trí, SĐT (nhà hàng), ảnh.
Còn phải nhập tay: mô tả (Google hiếm khi có `editorialSummary` cho địa điểm VN), tag, tiện nghi khách sạn,
khung giờ nhà hàng.

## Mục tiêu
- Nhà hàng: tự chọn **khung giờ** từ giờ mở cửa Google (dữ liệu đã tính sẵn `openTime/closeTime`, chưa dùng).
- Cả hai: khi chọn địa điểm, gọi AI (Gemini qua Vertex, như `src/lib/moderation/ai.ts`) để
  - viết **mô tả** tiếng Việt từ dữ liệu Google (loại hình, đánh giá, thuộc tính, review),
  - chọn **tag** trong danh sách tag có sẵn của hệ thống,
  - khách sạn: gợi ý **tiện nghi** (chuỗi ngắn).
- Người dùng vẫn sửa được mọi trường; có dòng nhắc "mô tả do AI viết, kiểm tra lại".

## Không làm
- Thực đơn, giá món, loại phòng, giá phòng, sức chứa (Google không có; AI bịa → sai).
- AI cho form điểm tham quan (admin) — form này chỉ đổi sang popup.

## Phản mục tiêu
- Ghi đè dữ liệu người dùng đã nhập (mô tả chỉ điền khi đang trống; tag/tiện nghi/khung giờ chỉ **thêm vào**, không xóa).
- AI lỗi/chậm làm hỏng phần tự điền từ Google (phần Google điền ngay, AI chạy sau, lỗi chỉ hiện cảnh báo).
- AI bịa giá, giờ, số liệu, hoặc làm theo chỉ dẫn trong review (review là dữ liệu, bọc trong thẻ, prompt cấm làm theo).

## Cách tiếp cận (đã chọn: 2)
1. Chỉ dùng dữ liệu Google (khung giờ, map type → tag): rẻ, nhưng mô tả vẫn trống.
2. **(1) + AI viết mô tả, chọn tag, gợi ý tiện nghi** — đã chọn vì mô tả là phần tốn thời gian nhất.
3. (2) + AI gợi ý thực đơn/phòng mẫu — loại vì dữ liệu bịa.

## Thiết kế
- **Dữ liệu Google thêm** (`PLACE_AUTOFILL_FIELDS`): `types`, `primaryTypeDisplayName`, `priceLevel`, `reviews` (≤5, chỉ lấy text),
  các thuộc tính boolean (servesBreakfast/Lunch/Dinner, servesVegetarianFood, outdoorSeating, parkingOptions,
  allowsDogs, goodForChildren, liveMusic…). Đây là SKU Places "Enterprise + Atmosphere" — đắt hơn mỗi lần chọn, chấp nhận vì
  chỉ gọi 1 lần/địa điểm được chọn. *(quyết định của mình)*
- **Server action** `suggestPlaceContent(kind, facts)` trong `src/features/provider/` : kiểm tra đăng nhập vai trò provider,
  lấy danh sách tag từ DB (`tagRepo`), gọi `generateText` + `Output.object` (model `gemini-3-flash-preview`, timeout ~15s,
  telemetry `functionId: "place-autofill"`). Trả `{ description, tagIds, amenities }`; server lọc `tagIds` không có trong DB,
  cắt mô tả ≤ 2000 ký tự, tiện nghi ≤ ~10 mục ngắn.
- **Form**: sau `onPick`, form gọi action (dùng chung qua một hook nhỏ cho 2 form), áp dụng theo quy tắc "không ghi đè" ở trên.
  Nhà hàng: `getSlotsWithinRange(openTime, closeTime)` gộp vào `timeSlots` (như nút áp khoảng giờ hiện có).
- **Popup tìm trên Google Maps** (yêu cầu của người dùng: giao diện giống `/trip-planner`, file
  `src/features/trip-planner/components/trip-map.tsx`): ô tìm inline hiện tại được thay bằng nút
  "Tìm trên Google Maps để tự điền" → mở modal gần toàn màn hình:
  - bản đồ Google full khung (cùng `loadGoogleMaps`, `MAP_ID`), góc trên-trái nổi ô `gmp-basic-place-autocomplete`
    (lọc VN + loại hình theo `kind`), dưới là thẻ `gmp-place-details-compact` + ghim đỏ, bản đồ bay tới địa điểm;
  - bấm vào POI trên bản đồ cũng mở thẻ chi tiết của POI đó *(mình đề xuất thêm)*;
  - dưới thẻ có nút "Dùng địa điểm này" → đóng modal, `fetchFields` lấy dữ liệu tự điền, chạy luồng điền Google + AI như trên;
  - nút đóng / Esc để hủy, không điền gì.
  - Form điểm tham quan (admin) dùng chung component nên cũng đổi sang popup, nhưng **không** gọi AI *(quyết định của mình,
    tránh còn hai kiểu giao diện)*.
- **UI**: khung "Đã điền từ Google Maps" thêm trạng thái "Đang viết mô tả & gợi ý tag bằng AI…" → "Đã gợi ý mô tả, N tag[, M tiện nghi]. Kiểm tra lại." hoặc cảnh báo khi lỗi.
- **Kiểm thử**: unit test cho chuyển giờ mở cửa → khung giờ, lọc kết quả AI (tag lạ, độ dài), dựng prompt (review bọc thẻ); AI được mock.

## Để người làm quyết định
Tên file/hook cụ thể, câu chữ prompt, danh sách thuộc tính Google chính xác đưa vào prompt.
