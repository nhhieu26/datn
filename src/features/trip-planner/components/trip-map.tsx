"use client";

import { PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "@/lib/google-maps-loader";
import { hasPlace } from "../lib/edit-client";
import { dayColor, decodePolyline } from "../lib/format";
import type { Itinerary } from "../types";

// Advanced Marker cần Map ID; DEMO_MAP_ID dùng được khi chưa tạo Map ID riêng
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
const VIETNAM_CENTER = { lat: 16.2, lng: 106.3 };

/** Địa điểm đang xem chi tiết: từ ô tìm kiếm hoặc từ một điểm dừng của lộ trình. */
type Detail = { placeId: string; fromStop: boolean };

export function TripMap({
  itinerary,
  selectedDay,
  activeKey,
  onSelect,
  onAdd,
  onRemove,
  busy = false,
  canRemoveActive = false,
  focusSearchSignal = 0,
  showPlace = null,
}: {
  itinerary: Itinerary | null;
  /** null = tất cả các ngày */
  selectedDay: number | null;
  activeKey: string | null;
  onSelect: (key: string | null) => void;
  /** Thêm địa điểm (từ ô tìm kiếm) vào lộ trình. */
  onAdd: (placeId: string) => void;
  onRemove: (di: number, si: number) => void;
  /** Đang sửa lộ trình: vô hiệu các nút thêm/xóa. */
  busy?: boolean;
  canRemoveActive?: boolean;
  /** Mỗi lần tăng giá trị này, ô tìm kiếm được focus (vd "Thêm quán" ở chỗ trống bữa ăn). */
  focusSearchSignal?: number;
  /** Mở chi tiết một địa điểm từ ngoài (vd bấm thẻ gợi ý). Mỗi lần bấm là một object mới để bấm lại cùng nơi vẫn mở. */
  showPlace?: { placeId: string } | null;
}) {
  const mapEl = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const markersRef = useRef(new Map<string, google.maps.marker.AdvancedMarkerElement>());
  const searchMarkerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const searchRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const requestRef = useRef<HTMLElement>(null);
  const [placesReady, setPlacesReady] = useState(false);
  const [searchId, setSearchId] = useState<string | null>(null);
  const [prevActiveKey, setPrevActiveKey] = useState<string | null>(null);
  const [prevShowPlace, setPrevShowPlace] = useState(showPlace);
  // Địa điểm tìm kiếm vừa bấm "Thêm": khi đã vào lộ trình thì đóng thẻ chi tiết
  const [pendingAdd, setPendingAdd] = useState<string | null>(null);
  const onSelectRef = useRef(onSelect);

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  // Khởi tạo bản đồ một lần
  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then((m) => {
        if (cancelled || !mapEl.current) return;
        setMap(
          new m.Map(mapEl.current, {
            mapId: MAP_ID,
            center: VIETNAM_CENTER,
            zoom: 5,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
          }),
        );
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  // Vẽ lại ghim + tuyến khi lộ trình hoặc ngày đang xem thay đổi
  useEffect(() => {
    if (!map || !itinerary) return;
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    const markers = markersRef.current;

    (async () => {
      const lib = (await google.maps.importLibrary("marker")) as google.maps.MarkerLibrary;
      if (cancelled) return;
      const bounds = new google.maps.LatLngBounds();
      let count = 0;

      itinerary.days.forEach((day, di) => {
        if (selectedDay !== null && selectedDay !== di) return;
        const color = dayColor(di);

        day.legs.forEach((leg) => {
          if (!leg?.polyline) return;
          const path = decodePolyline(leg.polyline);
          const line = new google.maps.Polyline({ map, path, strokeColor: color, strokeOpacity: 0.85, strokeWeight: 4 });
          cleanups.push(() => line.setMap(null));
          path.forEach((p) => bounds.extend(p));
        });

        day.stops.forEach((stop, si) => {
          const key = `${di}-${si}`;
          const position = { lat: stop.place.lat, lng: stop.place.lng };
          const marker = new lib.AdvancedMarkerElement({
            map,
            position,
            title: `${si + 1}. ${stop.place.name}`,
            content: new lib.PinElement({
              background: color,
              borderColor: "#ffffff",
              glyphText: String(si + 1),
              glyphColor: "#ffffff",
            }),
            gmpClickable: true,
          });
          marker.addEventListener("gmp-click", () => onSelectRef.current(key));
          markers.set(key, marker);
          cleanups.push(() => {
            marker.map = null;
            markers.delete(key);
          });
          bounds.extend(position);
          count++;
        });
      });

      if (count === 1) {
        map.setCenter(bounds.getCenter());
        map.setZoom(14);
      } else if (count > 1) map.fitBounds(bounds, 56);
    })().catch((e: Error) => !cancelled && setError(e.message));

    return () => {
      cancelled = true;
      cleanups.forEach((fn) => fn());
    };
  }, [map, itinerary, selectedDay]);

  // Tải thư viện Places (UI Kit) sau khi bản đồ sẵn sàng
  useEffect(() => {
    if (!map) return;
    let cancelled = false;
    google.maps
      .importLibrary("places")
      .then(() => !cancelled && setPlacesReady(true))
      .catch(() => {}); // lỗi Places không làm mất bản đồ; chỉ ẩn ô tìm kiếm
    return () => {
      cancelled = true;
    };
  }, [map]);

  const clearSearchMarker = () => {
    if (searchMarkerRef.current) searchMarkerRef.current.map = null;
    searchMarkerRef.current = null;
  };

  // Chọn điểm dừng (ghim hoặc timeline) → thẻ chi tiết lấy theo điểm đó, thay cho kết quả tìm kiếm
  if (activeKey !== prevActiveKey) {
    setPrevActiveKey(activeKey);
    if (activeKey) setSearchId(null);
  }
  // Bấm thẻ gợi ý → mở như một kết quả tìm kiếm (thẻ chi tiết, ghim đỏ, nút thêm)
  if (showPlace !== prevShowPlace) {
    setPrevShowPlace(showPlace);
    if (showPlace) setSearchId(showPlace.placeId);
  }
  if (pendingAdd && hasPlace(itinerary, pendingAdd)) {
    setPendingAdd(null);
    if (searchId === pendingAdd) setSearchId(null);
  }
  let detail: Detail | null = searchId ? { placeId: searchId, fromStop: false } : null;
  if (activeKey && itinerary) {
    const [di, si] = activeKey.split("-").map(Number);
    const stop = itinerary.days[di]?.stops[si];
    if (stop) detail = { placeId: stop.place.id, fromStop: true };
  }

  // Chọn kết quả trong ô tìm kiếm → mở thẻ chi tiết
  useEffect(() => {
    const el = searchRef.current;
    if (!el || !placesReady || !map) return;
    const onSelectPlace = (event: Event) => {
      const id = (event as google.maps.places.PlaceSelectEvent).place?.id;
      if (!id) return;
      onSelectRef.current(null);
      setSearchId(id);
    };
    const onFocus = () => {
      (el as google.maps.places.BasicPlaceAutocompleteElement).locationBias = map.getBounds() ?? null;
    };
    el.addEventListener("gmp-select", onSelectPlace);
    el.addEventListener("focusin", onFocus);
    return () => {
      el.removeEventListener("gmp-select", onSelectPlace);
      el.removeEventListener("focusin", onFocus);
    };
  }, [placesReady, map]);

  // Focus ô tìm kiếm theo yêu cầu từ ngoài (component Places có thể không nhận focus() trực tiếp nên thử cả input bên trong)
  useEffect(() => {
    const el = searchRef.current;
    if (!focusSearchSignal || !el || !placesReady) return;
    el.focus();
    el.shadowRoot?.querySelector<HTMLInputElement>("input")?.focus();
  }, [focusSearchSignal, placesReady]);

  // Nạp chi tiết địa điểm; khi tải xong thì di chuyển bản đồ tới đó
  const placeId = detail?.placeId;
  const isSearch = detail !== null && !detail.fromStop;
  useEffect(() => {
    const detailsEl = detailsRef.current as google.maps.places.PlaceDetailsCompactElement | null;
    const requestEl = requestRef.current as google.maps.places.PlaceDetailsPlaceRequestElement | null;
    if (!placeId || !detailsEl || !requestEl || !map) return;
    let cancelled = false;
    const onLoad = async () => {
      const place = detailsEl.place;
      if (!place) return;
      if (!place.location) await place.fetchFields({ fields: ["location"] });
      if (cancelled || !place.location) return;
      map.panTo(place.location);
      if (!isSearch) return;
      map.setZoom(16);
      const lib = (await google.maps.importLibrary("marker")) as google.maps.MarkerLibrary;
      if (cancelled) return;
      clearSearchMarker();
      searchMarkerRef.current = new lib.AdvancedMarkerElement({
        map,
        position: place.location,
        content: new lib.PinElement({ background: "#ea4335", borderColor: "#ffffff", glyphColor: "#ffffff" }),
      });
    };
    const handler = () => void onLoad().catch(() => {});
    detailsEl.addEventListener("gmp-load", handler);
    requestEl.place = placeId;
    return () => {
      cancelled = true;
      clearSearchMarker();
      detailsEl.removeEventListener("gmp-load", handler);
    };
  }, [placeId, isSearch, map]);

  const stopPos = detail?.fromStop && activeKey ? activeKey.split("-").map(Number) : null;
  const searchPlaceId = detail && !detail.fromStop ? detail.placeId : null;
  const inItinerary = searchPlaceId ? hasPlace(itinerary, searchPlaceId) : false;

  function closeDetail() {
    setSearchId(null);
    onSelect(null);
  }

  useEffect(() => clearSearchMarker, []);

  return (
    <div className="relative isolate h-full min-h-0 overflow-hidden bg-white">
      <div className="h-full w-full" ref={mapEl} />

      {map && placesReady && (
        <div className="pointer-events-none absolute top-3 bottom-3 left-3 z-10 flex w-[360px] max-w-[calc(100%-1.5rem)] flex-col gap-2">
          <div className="pointer-events-auto shrink-0 rounded-lg bg-white shadow-lg">
            <gmp-basic-place-autocomplete
              included-region-codes="vn"
              placeholder="Tìm địa điểm trên bản đồ"
              ref={searchRef}
              style={{ colorScheme: "light" }}
            />
          </div>
          {detail && (
            <div className="pointer-events-auto relative min-h-0 overflow-auto rounded-lg bg-white shadow-lg">
              <button
                aria-label="Đóng thông tin địa điểm"
                className="absolute top-2 right-2 z-10 flex size-7 items-center justify-center rounded-full bg-white/90 text-new-title shadow hover:text-new-teal-cta"
                onClick={closeDetail}
                type="button"
              >
                <XIcon className="size-4" />
              </button>
              <gmp-place-details-compact orientation="VERTICAL" ref={detailsRef} style={{ colorScheme: "light" }}>
                <gmp-place-details-place-request ref={requestRef} />
                <gmp-place-all-content />
              </gmp-place-details-compact>
              {itinerary && searchPlaceId && (
                <div className="border-t border-new-chip p-3">
                  <button
                    className="flex w-full items-center justify-center gap-1.5 rounded bg-new-teal-cta px-3 py-2 text-sm font-semibold text-white hover:bg-new-teal-hover disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={busy || inItinerary}
                    onClick={() => {
                      setPendingAdd(searchPlaceId);
                      onAdd(searchPlaceId);
                    }}
                    type="button"
                  >
                    {!inItinerary && <PlusIcon className="size-4" />}
                    {inItinerary ? "Đã có trong lộ trình" : "Thêm vào lộ trình"}
                  </button>
                </div>
              )}
              {stopPos && (
                <div className="border-t border-new-chip p-3">
                  <button
                    className="flex w-full items-center justify-center gap-1.5 rounded border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={busy || !canRemoveActive}
                    onClick={() => onRemove(stopPos[0], stopPos[1])}
                    type="button"
                  >
                    <Trash2Icon className="size-4" />
                    Xóa khỏi lộ trình
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {!itinerary && !error && (
        <div className="pointer-events-none absolute inset-x-3 bottom-6 z-10 flex justify-center">
          <p className="rounded-full bg-white/95 px-4 py-2 text-center text-sm font-medium text-new-title shadow-md">
            Lộ trình sẽ hiển thị trên bản đồ sau khi Roamly AI lập xong.
          </p>
        </div>
      )}
      {error && (
        <p className="absolute inset-0 z-20 flex items-center justify-center bg-white p-4 text-center text-sm text-red-600">{error}</p>
      )}
    </div>
  );
}
