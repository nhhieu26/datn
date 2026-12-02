// Client tối giản cho Google Places API (New): Text Search, Place Details, Nearby Search.
// https://developers.google.com/maps/documentation/places/web-service
import type { PlaceCandidate, TripPlace } from "../types";

const BASE = "https://places.googleapis.com/v1";
const TIMEOUT_MS = 10_000;
const FIELDS = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "rating",
  "userRatingCount",
  "businessStatus",
  "photos",
  "googleMapsUri",
  "types",
];

export type GPlace = {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  businessStatus?: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY";
  photos?: { name: string }[];
  googleMapsUri?: string;
  types?: string[];
};

function apiKey() {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) throw new Error("Thiếu biến môi trường GOOGLE_MAPS_API_KEY.");
  return key;
}

async function call(path: string, fieldMask: string, body?: object): Promise<Response> {
  return fetch(`${BASE}/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      "X-Goog-Api-Key": apiKey(),
      "X-Goog-FieldMask": fieldMask,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function listPlaces(path: string, body: object): Promise<GPlace[]> {
  const res = await call(path, FIELDS.map((f) => `places.${f}`).join(","), body);
  if (!res.ok) throw new Error(`Google Places ${res.status}`);
  return ((await res.json()) as { places?: GPlace[] }).places ?? [];
}

export const textSearch = (query: string, pageSize = 5): Promise<GPlace[]> =>
  listPlaces("places:searchText", { textQuery: query, regionCode: "VN", languageCode: "vi", pageSize });

export async function placeDetails(id: string): Promise<GPlace | null> {
  const res = await call(`places/${encodeURIComponent(id)}?languageCode=vi`, FIELDS.join(","));
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Google Places ${res.status}`);
  return (await res.json()) as GPlace;
}

export const searchNearby = (
  center: { lat: number; lng: number },
  kind: "restaurant" | "lodging",
  radiusM: number,
): Promise<GPlace[]> =>
  listPlaces("places:searchNearby", {
    includedTypes: [kind],
    maxResultCount: 20,
    rankPreference: "POPULARITY",
    languageCode: "vi",
    locationRestriction: {
      circle: { center: { latitude: center.lat, longitude: center.lng }, radius: radiusM },
    },
  });

/** Chỉ gọi với place có `location`. */
export function toTripPlace(g: GPlace): TripPlace {
  return {
    id: g.id,
    name: g.displayName?.text ?? "",
    address: g.formattedAddress ?? "",
    lat: g.location!.latitude,
    lng: g.location!.longitude,
    rating: g.rating ?? null,
    reviews: g.userRatingCount ?? null,
    photo: g.photos?.[0]?.name ?? null,
    mapsUrl: g.googleMapsUri ?? null,
  };
}

export const toCandidate = (g: GPlace): PlaceCandidate => ({
  placeId: g.id,
  name: g.displayName?.text ?? "",
  address: g.formattedAddress ?? "",
  types: g.types ?? [],
  rating: g.rating ?? null,
  reviews: g.userRatingCount ?? null,
});
