import { buildDirectionsUrl, type DirectionsStop } from "@/lib/google-maps-url";
import type { TripDay } from "../types";

/** Link mở chỉ đường của một ngày trên Google Maps; null nếu ngày có dưới 2 điểm khác nhau. */
export function dayDirectionsUrl(day: TripDay): string | null {
  const stops: DirectionsStop[] = [];
  for (const { place } of day.stops) {
    // Bỏ điểm trùng liền kề (vd: nghỉ đêm rồi xuất phát từ cùng khách sạn)
    if (stops.at(-1)?.placeId === place.id) continue;
    stops.push({ name: place.name, address: place.address || null, placeId: place.id });
  }
  return stops.length >= 2 ? buildDirectionsUrl(stops, "") : null;
}
