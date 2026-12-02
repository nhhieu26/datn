import { getPlacesByIds } from "@/features/customer/chat/lib/places";
import { computeDurationMatrix, computeLegs } from "@/lib/google-routes";
import { arrangeDays, estimateMatrix } from "./arrange";
import type { Day, Itinerary } from "./itinerary";

// Giới hạn của Routes API computeRouteMatrix
const MAX_MATRIX_PLACES = 25;

export type BuildResult =
  | { status: "ok"; itinerary: Itinerary; warnings: string[] }
  | { status: "error"; message: string };

/**
 * Dựng lộ trình từ danh sách placeId: đọc tọa độ trong DB, để code xếp ngày/giờ
 * (arrangeDays) rồi tính các chặng theo đường đi thực tế.
 */
export async function buildTrip(input: { title: string; days: number; placeIds: string[] }): Promise<BuildResult> {
  const warnings: string[] = [];

  const ids = [...new Set(input.placeIds)];
  const found = await getPlacesByIds(ids);
  const places = ids.flatMap((id) => {
    const place = found.get(id);
    return place ? [place] : [];
  });
  const missing = ids.length - places.length;
  if (missing > 0) warnings.push(`Bỏ qua ${missing} placeId không tồn tại.`);
  if (places.length === 0) return { status: "error", message: "Không có địa điểm hợp lệ để xếp lộ trình." };

  const points = places.map((p) => ({ lat: p.lat, lng: p.lng }));
  let matrix = estimateMatrix(points);
  if (places.length > MAX_MATRIX_PLACES) {
    warnings.push("Chưa lấy được thời gian di chuyển thực tế, đang ước lượng theo khoảng cách.");
  } else {
    try {
      matrix = await computeDurationMatrix(points, "car");
    } catch (error) {
      console.error("computeDurationMatrix:", error);
      warnings.push("Chưa lấy được thời gian di chuyển thực tế, đang ước lượng theo khoảng cách.");
    }
  }

  const arranged = arrangeDays(places, input.days, matrix);
  warnings.push(...arranged.warnings);

  const days = await Promise.all(
    arranged.days.map(async (day, i): Promise<Day> => {
      let legs: Day["legs"] = [];
      try {
        legs = await computeLegs(
          day.stops.map((s) => ({ lat: s.place.lat, lng: s.place.lng })),
          "car",
        );
      } catch (error) {
        console.error("computeLegs:", error);
        warnings.push(`Ngày ${i + 1}: chưa tính được quãng đường (${error instanceof Error ? error.message : "lỗi"}).`);
      }
      return { ...day, legs };
    }),
  );

  return { status: "ok", itinerary: { title: input.title, days }, warnings };
}
