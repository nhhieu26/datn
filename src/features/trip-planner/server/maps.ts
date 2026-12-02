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
  "primaryTypeDisplayName",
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
  primaryTypeDisplayName?: { text: string };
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
  const places = ((await res.json()) as { places?: GPlace[] }).places ?? [];
  for (const g of places) {
    if (g.id && g.location) setCache(`d|${g.id}`, g);
  }
  return places;
}

// Cache TTL trong bộ nhớ: lượt 2 của arrangeTrip (và showPlaces sau findPlace) trúng cache ngay.
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;
const cache = new Map<string, { at: number; value: unknown }>();

export const clearMapsCache = () => cache.clear();

function setCache(key: string, value: unknown) {
  cache.delete(key);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
}

/** Chỉ cache kết quả thành công (lỗi throw và null không được cache). */
async function cached<T>(key: string, load: () => Promise<T | null>): Promise<T | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value as T;
  cache.delete(key);
  const value = await load();
  if (value != null) setCache(key, value);
  return value;
}

export const textSearch = (query: string, pageSize = 5): Promise<GPlace[]> =>
  listPlaces("places:searchText", { textQuery: query, regionCode: "VN", languageCode: "vi", pageSize });

export const placeDetails = (id: string): Promise<GPlace | null> =>
  cached(`d|${id}`, () => fetchPlaceDetails(id));

async function fetchPlaceDetails(id: string): Promise<GPlace | null> {
  const res = await call(`places/${encodeURIComponent(id)}?languageCode=vi`, FIELDS.join(","));
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) throw new Error(`Google Places ${res.status}`);
  return (await res.json()) as GPlace;
}

export const searchNearby = async (
  center: { lat: number; lng: number },
  kind: "restaurant" | "lodging",
  radiusM: number,
): Promise<GPlace[]> =>
  (await cached(`n|${center.lat.toFixed(5)}|${center.lng.toFixed(5)}|${kind}|${radiusM}`, () =>
    fetchNearby(center, kind, radiusM),
  )) ?? [];

const fetchNearby = (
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

/** Text Search thiên về một vùng tròn quanh `center` (dùng khi Nearby không ra quán/chỗ ở). */
export const textSearchNear = async (
  center: { lat: number; lng: number },
  query: string,
  radiusM: number,
): Promise<GPlace[]> =>
  (await cached(`t|${center.lat.toFixed(5)}|${center.lng.toFixed(5)}|${query}|${radiusM}`, () =>
    listPlaces("places:searchText", {
      textQuery: query,
      regionCode: "VN",
      languageCode: "vi",
      pageSize: 10,
      locationBias: {
        circle: { center: { latitude: center.lat, longitude: center.lng }, radius: radiusM },
      },
    }),
  )) ?? [];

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
