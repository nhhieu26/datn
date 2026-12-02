// Kiểu dùng chung giữa server và client của trip planner.

export type Slot = "visit" | "extra" | "lunch" | "dinner" | "hotel";

export type TripPlace = {
  id: string; // Google place id
  name: string;
  address: string;
  lat: number;
  lng: number;
  rating: number | null;
  reviews: number | null;
  /** Tên resource ảnh Places (`places/{placeId}/photos/{photoId}`); hiển thị qua /api/place-photo/{placeId}/{photoId}. */
  photo: string | null;
  mapsUrl: string | null;
};

/** `extra` = điểm phụ người dùng thêm (60 phút); `locked` = điểm khóa, giữ nguyên khi tối ưu lại. */
export type Stop = { time: string; slot: Slot; durationMin: number; place: TripPlace; locked?: boolean };
export type Leg = { distanceM: number; durationS: number; polyline: string } | null;
/** Chỗ trống bữa/đêm chưa có quán/khách sạn; hiển thị sau stops[after] (-1 = đầu ngày). */
export type Gap = { slot: "lunch" | "dinner" | "hotel"; after: number };
/** legs[i] nối stops[i] → stops[i + 1]. */
export type TripDay = { start: string; end: string; stops: Stop[]; legs: Leg[]; gaps?: Gap[] };
export type Itinerary = { title: string; days: TripDay[] };

export type PickSlot = { slot: string; label: string; candidates: PlaceCandidate[] };
export type Pick = { slot: string; placeId: string };

export type BuildResult =
  | { status: "ok"; itinerary: Itinerary; warnings: string[] }
  | { status: "needs_picks"; slots: PickSlot[]; warnings: string[]; picked?: number }
  | { status: "error"; message: string };

export type PlaceCandidate = {
  placeId: string;
  name: string;
  address: string;
  types: string[];
  rating: number | null;
  reviews: number | null;
  /** Chỉ có ở ứng viên quán/chỗ ở của slot: khoảng cách chim bay (km, 1 chữ số thập phân) và phút lái xe ước lượng từ anchor. */
  distanceKm?: number;
  minutes?: number;
};

export type FindPlaceResult =
  | { status: "ok"; candidates: PlaceCandidate[] } // 1–8 ứng viên, đúng thứ tự Google trả
  | { status: "not_found" } // Google không trả ứng viên nào
  | { status: "error"; message: string } // gọi API lỗi cả sau khi thử lại
  | { status: "limit"; message: string };
