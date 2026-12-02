import { type GPlace, placeDetails } from "@/features/trip-planner/server/maps";

export type ChatPlaceKind = "hotel" | "restaurant" | "destination";

export type ChatPlace = {
  id: string;
  kind: ChatPlaceKind;
  name: string;
  address: string;
  type: string;
  lat: number;
  lng: number;
  rating: number | null;
  reviewCount: number | null;
  photo: string | null;
  url: string;
};

export type ShowPlacesResult =
  | { status: "ok"; places: ChatPlace[] }
  | { status: "error"; message: string };

export type ShowPlacesDeps = {
  placeDetails: (id: string) => Promise<GPlace | null>;
};

const MAX_PLACES = 5;
const ERROR_MESSAGE = "Không lấy được thông tin địa điểm hợp lệ.";
const KIND_TYPE_FALLBACK: Record<ChatPlaceKind, string> = {
  hotel: "Khách sạn",
  restaurant: "Nhà hàng",
  destination: "Điểm tham quan",
};

const defaultDeps: ShowPlacesDeps = { placeDetails };

function toChatPlace(g: GPlace, kind: ChatPlaceKind): ChatPlace {
  const name = g.displayName?.text ?? "";
  return {
    id: g.id,
    kind,
    name,
    address: g.formattedAddress ?? "",
    type: g.primaryTypeDisplayName?.text || KIND_TYPE_FALLBACK[kind],
    lat: g.location!.latitude,
    lng: g.location!.longitude,
    rating: g.rating ?? null,
    reviewCount: g.userRatingCount ?? null,
    photo: g.photos?.[0]?.name ?? null,
    url:
      g.googleMapsUri ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(g.id)}`,
  };
}

/** Lấy chi tiết tối đa 5 địa điểm đã chọn để hiển thị thẻ gợi ý và bản đồ. */
export async function showPlaces(
  items: { placeId: string; kind: ChatPlaceKind }[],
  deps: ShowPlacesDeps = defaultDeps,
): Promise<ShowPlacesResult> {
  const unique: { placeId: string; kind: ChatPlaceKind }[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.placeId)) continue;
    seen.add(item.placeId);
    unique.push(item);
    if (unique.length >= MAX_PLACES) break;
  }

  const fetched = await Promise.all(
    unique.map((item) => deps.placeDetails(item.placeId).catch(() => null)),
  );

  const places: ChatPlace[] = [];
  unique.forEach((item, i) => {
    const g = fetched[i];
    if (!g?.location || g.businessStatus === "CLOSED_PERMANENTLY") return;
    places.push(toChatPlace(g, item.kind));
  });

  return places.length > 0 ? { status: "ok", places } : { status: "error", message: ERROR_MESSAGE };
}
