// Lưu lộ trình trong localStorage của trình duyệt (không cần đăng nhập).
import type { TripChatMessage } from "../server/tools";
import type { Itinerary } from "../types";

export type Trip = {
  id: string;
  title: string;
  itinerary: Itinerary | null;
  warnings: string[];
  /** toolCallId của arrangeTrip đã áp vào `itinerary`; lộ trình AI mới (callId khác) mới được ghi đè. */
  appliedCallId: string | null;
  messages: TripChatMessage[];
  createdAt: number;
  updatedAt: number;
};

// Key mới: lộ trình của phiên bản cũ ("roamly:trips") bị bỏ qua
const TRIPS_KEY = "roamly-trips-v2";
const PENDING_KEY = "roamly:trip-pending-prompt";
const CHANGE_EVENT = "roamly:trips-change";

/** Chuỗi JSON thô (so sánh được bằng ===, dùng làm snapshot cho useSyncExternalStore). */
export function readTripsRaw(): string {
  try {
    return localStorage.getItem(TRIPS_KEY) ?? "";
  } catch {
    return "";
  }
}

export function parseTrips(raw: string): Record<string, Trip> {
  try {
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, Trip>) : {};
  } catch {
    return {};
  }
}

/** Theo dõi thay đổi ở tab này (sự kiện tự phát) và ở tab khác (sự kiện storage). */
export function subscribeTrips(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function writeAll(trips: Record<string, Trip>) {
  try {
    localStorage.setItem(TRIPS_KEY, JSON.stringify(trips));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // Hết dung lượng hoặc bị chặn: bỏ qua, lộ trình vẫn còn trong phiên hiện tại
  }
}

export function saveTrip(trip: Trip) {
  const trips = parseTrips(readTripsRaw());
  trips[trip.id] = { ...trip, updatedAt: Date.now() };
  writeAll(trips);
}

/** Cập nhật lộ trình đã có; bỏ qua nếu id đã bị xóa (vd tab khác xóa). */
export function updateTrip(trip: Trip) {
  if (!(trip.id in parseTrips(readTripsRaw()))) return;
  saveTrip(trip);
}

export function deleteTrip(id: string) {
  const trips = parseTrips(readTripsRaw());
  delete trips[id];
  writeAll(trips);
}

export function createTrip(): Trip {
  const now = Date.now();
  const trip: Trip = {
    id: crypto.randomUUID().slice(0, 8),
    title: "Lộ trình mới",
    itinerary: null,
    warnings: [],
    appliedCallId: null,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
  saveTrip(trip);
  return trip;
}

/** Câu hỏi chuyển từ trang khác sang, trang lộ trình sẽ tự gửi khi mở. */
export function setPendingPrompt(tripId: string, prompt: string) {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify({ tripId, prompt }));
  } catch {
    // Bỏ qua: người dùng sẽ tự nhập lại
  }
}

export function takePendingPrompt(tripId: string): string | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { tripId?: string; prompt?: string };
    if (data.tripId !== tripId || !data.prompt) return null;
    sessionStorage.removeItem(PENDING_KEY);
    return data.prompt;
  } catch {
    return null;
  }
}
