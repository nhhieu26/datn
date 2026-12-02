import type { Leg, Slot } from "../types";

export const SLOT_LABEL: Record<Slot, string> = {
  visit: "Tham quan",
  extra: "Điểm phụ",
  lunch: "Ăn trưa",
  dinner: "Ăn tối",
  hotel: "Nghỉ đêm",
};

// Màu ghim và tuyến theo ngày
export const DAY_COLORS = ["#017b6e", "#e8710a", "#1a73e8", "#a142f4", "#d93025", "#188038", "#b06000"];
export const dayColor = (dayIndex: number) => DAY_COLORS[dayIndex % DAY_COLORS.length];

/** Giải mã Encoded Polyline của Google thành danh sách điểm. */
export function decodePolyline(encoded: string): { lat: number; lng: number }[] {
  const points: { lat: number; lng: number }[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    lat += next();
    lng += next();
    points.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return points;
}

export const formatKm = (meters: number) =>
  meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} km`;

export function formatMinutes(seconds: number) {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} phút`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} giờ ${m % 60} phút` : `${h} giờ`;
}

export const totalDistanceM = (legs: Leg[]) => legs.reduce((s, l) => s + (l?.distanceM ?? 0), 0);

/** URL ảnh (qua proxy, không lộ API key) từ tên resource `places/{placeId}/photos/{photoId}`. */
export function photoUrl(photo: string | null): string | null {
  const m = photo?.match(/^places\/([^/]+)\/photos\/([^/]+)$/);
  return m ? `/api/place-photo/${m[1]}/${m[2]}` : null;
}
