// Kiểu dùng chung giữa server và client của trip planner.

export type Slot = "visit" | "lunch" | "dinner" | "hotel";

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

export type Stop = { time: string; slot: Slot; durationMin: number; place: TripPlace };
export type Leg = { distanceM: number; durationS: number; polyline: string } | null;
/** legs[i] nối stops[i] → stops[i + 1]. */
export type TripDay = { start: string; end: string; stops: Stop[]; legs: Leg[] };
export type Itinerary = { title: string; days: TripDay[] };

export type PickSlot = { slot: string; label: string; candidates: PlaceCandidate[] };
export type Pick = { slot: string; placeId: string };

export type BuildResult =
  | { status: "ok"; itinerary: Itinerary; warnings: string[] }
  | { status: "needs_picks"; slots: PickSlot[]; warnings: string[] }
  | { status: "error"; message: string };

export type PlaceCandidate = {
  placeId: string;
  name: string;
  address: string;
  types: string[];
  rating: number | null;
  reviews: number | null;
};

export type FindPlaceResult =
  | { status: "ok"; candidates: PlaceCandidate[] } // 1–8 ứng viên, đúng thứ tự Google trả
  | { status: "not_found" } // Google không trả gì (hoặc lỗi)
  | { status: "limit"; message: string };
