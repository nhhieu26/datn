// Link Google Maps URLs (không cần API key): mở chỉ đường qua nhiều điểm trên web/app Google Maps.
// https://developers.google.com/maps/documentation/urls/get-started

export type DirectionsStop = { name: string; address: string | null; placeId: string };

// Maps URLs: tối đa 9 waypoint (trình duyệt máy tính, app) → điểm đầu + điểm cuối + 9 = 11
const MAX_DIRECTIONS_STOPS = 11;
// Maps URLs giới hạn 2048 ký tự; tiếng Việt mã hoá %XX nên tên + địa chỉ dễ vượt
const MAX_URL_LENGTH = 2048;

/** Giữ điểm đầu, điểm cuối và lấy đều các điểm giữa nếu vượt giới hạn */
function limitStops<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = (items.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => items[Math.round(i * step)]);
}

// Địa chỉ Google đôi khi đã bắt đầu bằng tên ("Hang Múa, Hang Múa, …").
// place_id chỉ có hiệu lực khi kèm tên/địa chỉ dạng chữ.
const stopQuery = (s: DirectionsStop) =>
  !s.address ? s.name : s.address.startsWith(s.name) ? s.address : `${s.name}, ${s.address}`;

/** Link mở Google Maps (web/app) để xem chỉ đường qua các điểm theo thứ tự */
export function buildDirectionsUrl(stops: DirectionsStop[], province: string): string {
  if (stops.length < 2) {
    const params = new URLSearchParams({
      api: "1",
      query: stops[0] ? stopQuery(stops[0]) : `${province}, Việt Nam`,
    });
    if (stops[0]) params.set("query_place_id", stops[0].placeId);
    return `https://www.google.com/maps/search/?${params}`;
  }
  // Vượt 2048 ký tự: bỏ địa chỉ trước (place_id đã ghim đúng chỗ, chỉ cần kèm tên), vẫn dài thì bớt waypoint
  let url = "";
  for (let max = Math.min(stops.length, MAX_DIRECTIONS_STOPS); max >= 2; max--) {
    const picked = limitStops(stops, max);
    for (const text of [stopQuery, (s: DirectionsStop) => s.name]) {
      url = directionsUrl(picked, text);
      if (url.length <= MAX_URL_LENGTH) return url;
    }
  }
  return url;
}

function directionsUrl(picked: DirectionsStop[], text: (s: DirectionsStop) => string): string {
  const first = picked[0];
  const last = picked.at(-1)!;
  const middle = picked.slice(1, -1);
  const params = new URLSearchParams({
    api: "1",
    origin: text(first),
    origin_place_id: first.placeId,
    destination: text(last),
    destination_place_id: last.placeId,
    travelmode: "driving",
  });
  if (middle.length) {
    params.set("waypoints", middle.map(text).join("|"));
    params.set("waypoint_place_ids", middle.map((s) => s.placeId).join("|"));
  }
  return `https://www.google.com/maps/dir/?${params}`;
}
