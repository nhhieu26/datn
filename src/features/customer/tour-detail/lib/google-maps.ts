import type { TourStop } from "@/entities/tour/schema";

// Dùng chung với trip planner
export { buildDirectionsUrl } from "@/lib/google-maps-url";

export type RouteStop = {
  /** Thứ tự trên toàn lộ trình, bắt đầu từ 1 */
  order: number;
  day: number;
  name: string;
  address: string | null;
  placeId: string;
  latitude: number;
  longitude: number;
};

/**
 * Các điểm provider đã chọn từ Google Maps (có tọa độ), theo thứ tự ngày, bỏ điểm trùng liền kề.
 * Không đoán vị trí từ chữ `location` cũ — Google dễ ghim nhầm chỗ.
 */
export function getRouteStops(itinerary: { stops?: TourStop[] }[]): {
  stops: RouteStop[];
  /** Các ngày (bắt đầu từ 1) chưa có điểm trên bản đồ */
  missingDays: number[];
} {
  const stops: RouteStop[] = [];
  const missingDays: number[] = [];
  itinerary.forEach((day, i) => {
    if (!day.stops?.length) {
      missingDays.push(i + 1);
      return;
    }
    for (const s of day.stops) {
      if (stops.at(-1)?.placeId === s.placeId) continue;
      stops.push({
        order: stops.length + 1,
        day: i + 1,
        name: s.name,
        address: s.address,
        placeId: s.placeId,
        latitude: s.latitude,
        longitude: s.longitude,
      });
    }
  });
  return { stops, missingDays };
}

/** Một ngày có thể ghi nhiều điểm, cách nhau bằng " - " (VD "Tràng An - Hang Múa") */
export function splitDayLocation(location: string | undefined): string[] {
  return (location ?? "")
    .split(/\s+[-–→]\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Tên các điểm của một ngày để hiển thị */
export function dayStopLabels(day: {
  location?: string;
  stops?: TourStop[];
}): string[] {
  return day.stops?.length
    ? day.stops.map((s) => s.name)
    : splitDayLocation(day.location);
}
