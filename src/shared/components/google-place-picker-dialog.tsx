"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { loadGoogleMaps } from "@/lib/google-maps-loader";
import type { PlaceAutofillKind } from "@/shared/lib/google-place-autofill";

// Advanced Marker cần Map ID; DEMO_MAP_ID dùng được khi chưa tạo Map ID riêng
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
const DA_NANG = { lat: 16.047079, lng: 108.20623 };

const PRIMARY_TYPES: Record<PlaceAutofillKind, string[] | undefined> = {
  hotel: ["lodging"],
  restaurant: ["restaurant", "cafe", "bar", "bakery", "meal_takeaway"],
  // Điểm tham quan rất đa dạng (bảo tàng, chùa, bãi biển, công viên…) → không lọc
  destination: undefined,
};

const PLACEHOLDERS: Record<PlaceAutofillKind, string> = {
  hotel: "VD: Vinpearl Resort Nha Trang",
  restaurant: "VD: Nhà hàng Madame Lân Đà Nẵng",
  destination: "VD: Bà Nà Hills",
};

/**
 * Hộp thoại bản đồ Google: tìm hoặc bấm một địa điểm, xem thẻ chi tiết rồi bấm
 * "Dùng địa điểm này" để trả về placeId cho form tự điền.
 */
type PickerProps = {
  kind: PlaceAutofillKind;
  onClose: () => void;
  onConfirm: (placeId: string) => void;
  /** Đang điền form từ địa điểm đã chọn (chi tiết, ảnh, AI) → khóa nút xác nhận */
  busy?: boolean;
  /** Lỗi khi lấy thông tin địa điểm đã chọn */
  error?: string | null;
  /** Dòng tiến trình hiển thị dưới nút khi đang điền */
  progress?: ReactNode;
};

export function GooglePlacePickerDialog({ open, ...props }: PickerProps & { open: boolean }) {
  if (!open) return null;
  return <PickerBody {...props} />;
}

function PickerBody({ kind, onClose, onConfirm, busy = false, error: pickError, progress }: PickerProps) {
  const mapEl = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const requestRef = useRef<HTMLElement>(null);
  const markerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [placesReady, setPlacesReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placeId, setPlaceId] = useState<string | null>(null);

  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
  });

  // Esc đóng hộp thoại, trừ khi đang đóng danh sách gợi ý của ô tìm kiếm
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const search = searchRef.current;
      if (search && event.composedPath().includes(search)) return;
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Khóa cuộn trang phía sau khi hộp thoại mở
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Khởi tạo bản đồ + thư viện Places một lần
  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps()
      .then(async (m) => {
        await m.importLibrary("places");
        if (cancelled || !mapEl.current) return;
        const instance = new m.Map(mapEl.current, {
          mapId: MAP_ID,
          center: DA_NANG,
          zoom: 12,
          clickableIcons: true,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
        });
        setMap(instance);
        setPlacesReady(true);
      })
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  // Bấm một địa điểm (POI) trên bản đồ → mở thẻ chi tiết thay vì cửa sổ mặc định
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("click", (e: google.maps.MapMouseEvent) => {
      const id = (e as google.maps.IconMouseEvent).placeId;
      if (!id) return;
      e.stop();
      if (busyRef.current) return;
      setPlaceId(id);
    });
    return () => listener.remove();
  }, [map]);

  // Chọn kết quả trong ô tìm kiếm
  useEffect(() => {
    const el = searchRef.current as google.maps.places.BasicPlaceAutocompleteElement | null;
    if (!el || !placesReady || !map) return;
    el.includedPrimaryTypes = PRIMARY_TYPES[kind] ?? null;
    const onSelectPlace = (event: Event) => {
      const id = (event as google.maps.places.PlaceSelectEvent).place?.id;
      if (id && !busyRef.current) setPlaceId(id);
    };
    const onFocus = () => {
      el.locationBias = map.getBounds() ?? null;
    };
    el.addEventListener("gmp-select", onSelectPlace);
    el.addEventListener("focusin", onFocus);
    return () => {
      el.removeEventListener("gmp-select", onSelectPlace);
      el.removeEventListener("focusin", onFocus);
    };
  }, [placesReady, map, kind]);

  const clearMarker = () => {
    if (markerRef.current) markerRef.current.map = null;
    markerRef.current = null;
  };

  // Nạp chi tiết địa điểm; khi tải xong thì bay tới đó và đặt ghim đỏ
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
      map.setZoom(16);
      const lib = (await google.maps.importLibrary("marker")) as google.maps.MarkerLibrary;
      if (cancelled) return;
      clearMarker();
      markerRef.current = new lib.AdvancedMarkerElement({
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
      clearMarker();
      detailsEl.removeEventListener("gmp-load", handler);
    };
  }, [placeId, map]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-80 flex items-center justify-center bg-gray-900/50 p-4">
      <div
        aria-label="Tìm trên Google Maps"
        aria-modal="true"
        className="flex h-[85vh] w-full max-w-6xl flex-col rounded-xl border border-overlay-line bg-overlay shadow-2xs"
        role="dialog"
      >
        <div className="flex items-center justify-between border-b border-overlay-line px-5 py-4">
          <h3 className="font-semibold text-foreground">Tìm trên Google Maps</h3>
          <button
            aria-label="Đóng"
            className="inline-flex size-8 items-center justify-center rounded-full bg-surface text-surface-foreground hover:bg-surface-hover focus:outline-hidden"
            onClick={onClose}
            type="button"
          >
            ✕
          </button>
        </div>

        <div className="relative isolate min-h-0 flex-1 overflow-hidden rounded-b-xl bg-white">
          <div className="h-full w-full" ref={mapEl} />

          {map && placesReady && (
            <div className="pointer-events-none absolute top-3 bottom-3 left-3 z-10 flex w-[360px] max-w-[calc(100%-1.5rem)] flex-col gap-2">
              <div className="pointer-events-auto shrink-0 rounded-lg bg-white shadow-lg">
                <gmp-basic-place-autocomplete
                  included-region-codes="vn"
                  placeholder={PLACEHOLDERS[kind]}
                  ref={searchRef}
                  style={{ colorScheme: "light" }}
                />
              </div>
              {placeId && (
                <div className="pointer-events-auto relative flex min-h-0 flex-col overflow-hidden rounded-lg bg-white shadow-lg">
                  <button
                    aria-label="Đóng thông tin địa điểm"
                    className="absolute top-2 right-2 z-10 flex size-7 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow hover:text-primary disabled:opacity-50"
                    disabled={busy}
                    onClick={() => setPlaceId(null)}
                    type="button"
                  >
                    ✕
                  </button>
                  <div className="min-h-0 flex-1 overflow-auto">
                    <gmp-place-details-compact orientation="VERTICAL" ref={detailsRef} style={{ colorScheme: "light" }}>
                      <gmp-place-details-place-request ref={requestRef} />
                      <gmp-place-all-content />
                    </gmp-place-details-compact>
                  </div>
                  <div className="shrink-0 border-t border-gray-200 p-3">
                    <button
                      className="inline-flex w-full items-center justify-center gap-x-2 rounded-lg border border-primary-line bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover focus:outline-hidden disabled:pointer-events-none disabled:opacity-70"
                      disabled={busy}
                      onClick={() => onConfirm(placeId)}
                      type="button"
                    >
                      {busy ? (
                        <>
                          <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          Đang điền thông tin…
                        </>
                      ) : (
                        "Dùng địa điểm này"
                      )}
                    </button>
                    {busy && progress ? (
                      <p className="mt-2 text-xs text-gray-600" role="status">
                        {progress}
                      </p>
                    ) : null}
                    {!busy && pickError ? <p className="mt-2 text-xs text-red-600">{pickError}</p> : null}
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <p className="absolute inset-0 z-20 flex items-center justify-center bg-white p-4 text-center text-sm text-red-600">
              Không tải được Google Maps ({error}). Bạn có thể đóng và nhập tay.
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
