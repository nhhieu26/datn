"use client";

import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "@/lib/google-maps-loader";

export type LatLng = { lat: number; lng: number };

// Advanced Marker cần Map ID; DEMO_MAP_ID dùng được khi chưa tạo Map ID riêng
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
const DEFAULT_CENTER: LatLng = { lat: 16.047079, lng: 108.20623 };
const DEFAULT_ZOOM = 12;
const PICKED_ZOOM = 16;
const PIN_COLOR = "#e11d48";

// Bộ class theo giao diện: "default" cho các form cũ, "preline" cho form dùng token Preline
const variants = {
  default: {
    label: "block text-xs font-bold text-slate-700 mb-1.5",
    required: "text-brand-500",
    preview:
      "relative isolate h-48 w-full overflow-hidden rounded-xl border border-slate-200",
    hint: "mb-3 rounded-full bg-white/95 px-4 py-1.5 text-xs font-semibold text-slate-700 shadow-sm",
    coords: "mt-1.5 text-[11px] font-semibold text-slate-400",
    overlay: "fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4",
    dialog: "flex w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl",
    divider: "border-slate-100",
    title: "text-base font-bold text-slate-900",
    close: "text-slate-400 transition hover:text-slate-600",
    search: "rounded-xl border border-slate-200",
    error: "text-xs font-semibold text-red-600",
    footerText: "text-xs font-semibold text-slate-500",
    cancel:
      "rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50",
    confirm:
      "rounded-xl bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50",
  },
  preline: {
    label: "mb-2 block text-sm font-medium text-foreground",
    required: "text-red-500",
    preview: "relative isolate h-48 w-full overflow-hidden rounded-lg border border-layer-line",
    hint: "mb-3 rounded-full border border-layer-line bg-layer px-3 py-1.5 text-xs font-medium text-layer-foreground shadow-2xs",
    coords: "mt-2 text-xs text-muted-foreground-1",
    overlay: "fixed inset-0 z-80 flex items-center justify-center bg-gray-900/50 p-4",
    dialog:
      "flex w-full max-w-2xl flex-col rounded-xl border border-overlay-line bg-overlay shadow-2xs",
    divider: "border-overlay-line",
    title: "font-semibold text-foreground",
    close:
      "inline-flex size-8 items-center justify-center rounded-full bg-surface text-surface-foreground hover:bg-surface-hover focus:outline-hidden",
    search: "rounded-lg border border-layer-line",
    error: "text-sm text-red-600",
    footerText: "text-sm text-muted-foreground-1",
    cancel:
      "inline-flex items-center gap-x-2 rounded-lg border border-layer-line bg-layer px-3 py-2 text-sm font-medium text-layer-foreground shadow-2xs hover:bg-layer-hover focus:outline-hidden",
    confirm:
      "inline-flex items-center gap-x-2 rounded-lg border border-primary-line bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover focus:outline-hidden disabled:pointer-events-none disabled:opacity-50",
  },
};

/** Bản đồ Google một ghim; `interactive` = cho kéo/zoom, bấm hoặc kéo ghim để chọn vị trí. */
function MapCanvas({
  center,
  marker,
  focusSignal,
  interactive,
  onPick,
}: {
  center: LatLng;
  marker: LatLng | null;
  /** Mỗi lần tăng giá trị này, bản đồ zoom gần vào ghim (vd sau khi chọn kết quả tìm kiếm) */
  focusSignal?: number;
  interactive: boolean;
  onPick?: (value: LatLng) => void;
}) {
  const mapEl = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [markerLib, setMarkerLib] = useState<google.maps.MarkerLibrary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const markerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const onPickRef = useRef(onPick);
  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  // Khởi tạo bản đồ một lần (giá trị ban đầu lấy từ props lúc mount)
  const initRef = useRef({ center, interactive });
  useEffect(() => {
    let cancelled = false;
    const listeners: google.maps.MapsEventListener[] = [];
    const { center: initCenter, interactive: canInteract } = initRef.current;

    loadGoogleMaps()
      .then(async (m) => {
        const lib = (await m.importLibrary("marker")) as google.maps.MarkerLibrary;
        if (cancelled || !mapEl.current) return;
        const instance = new m.Map(mapEl.current, {
          mapId: MAP_ID,
          center: initCenter,
          zoom: DEFAULT_ZOOM,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          clickableIcons: false,
          ...(canInteract
            ? { gestureHandling: "greedy" }
            : { gestureHandling: "none", disableDefaultUI: true, keyboardShortcuts: false }),
        });
        if (canInteract) {
          listeners.push(
            instance.addListener("click", (e: google.maps.MapMouseEvent) => {
              if (e.latLng) onPickRef.current?.(e.latLng.toJSON());
            }),
          );
        }
        setMarkerLib(lib);
        setMap(instance);
      })
      .catch((e: Error) => !cancelled && setError(e.message));

    return () => {
      cancelled = true;
      listeners.forEach((l) => l.remove());
      if (markerRef.current) markerRef.current.map = null;
      markerRef.current = null;
    };
  }, []);

  // Đồng bộ tâm bản đồ + ghim theo props
  useEffect(() => {
    if (!map || !markerLib) return;
    map.panTo(center);

    if (!marker) {
      if (markerRef.current) markerRef.current.map = null;
      markerRef.current = null;
      return;
    }
    if (markerRef.current) {
      markerRef.current.position = marker;
      return;
    }
    const pin = new markerLib.AdvancedMarkerElement({
      map,
      position: marker,
      gmpDraggable: interactive,
      content: new markerLib.PinElement({
        background: PIN_COLOR,
        borderColor: "#ffffff",
        glyphColor: "#ffffff",
      }),
    });
    if (interactive) {
      pin.addListener("dragend", (e: google.maps.MapMouseEvent) => {
        if (e.latLng) onPickRef.current?.(e.latLng.toJSON());
      });
    }
    markerRef.current = pin;
  }, [map, markerLib, center.lat, center.lng, marker?.lat, marker?.lng, interactive]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (map && focusSignal) map.setZoom(PICKED_ZOOM);
  }, [map, focusSignal]);

  return (
    <div className="relative h-full w-full bg-slate-100">
      <div className="h-full w-full" ref={mapEl} />
      {error ? (
        <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function LocationPicker({
  value,
  onChange,
  variant = "default",
}: {
  value: LatLng | null;
  onChange: (value: LatLng) => void;
  variant?: keyof typeof variants;
}) {
  const cls = variants[variant];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<LatLng | null>(value);
  // Tăng mỗi lần chọn kết quả tìm kiếm để bản đồ zoom tới địa điểm đó
  const [focusSignal, setFocusSignal] = useState(0);
  const [placesReady, setPlacesReady] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRef = useRef<HTMLElement>(null);
  const didAutoLocateRef = useRef(false);
  // Giá trị mới nhất: vị trí GPS về trễ không được ghi đè vị trí đã chọn (VD: tự điền từ Google Maps)
  const valueRef = useRef(value);
  useEffect(() => {
    valueRef.current = value;
  });

  useEffect(() => {
    if (value || didAutoLocateRef.current) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    didAutoLocateRef.current = true;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (valueRef.current) return;
        onChange({ lat: position.coords.latitude, lng: position.coords.longitude });
      },
      () => {
        // không có quyền hoặc không lấy được vị trí — giữ tâm mặc định
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const openModal = () => {
    setDraft(value);
    setOpen(true);
  };

  const confirm = () => {
    if (!draft) return;
    onChange(draft);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Tải thư viện Places (ô tìm kiếm UI Kit) khi mở hộp thoại
  useEffect(() => {
    if (!open || placesReady) return;
    let cancelled = false;
    loadGoogleMaps()
      .then((m) => m.importLibrary("places"))
      .then(() => !cancelled && setPlacesReady(true))
      .catch(() => !cancelled && setSearchError("Không tải được ô tìm kiếm Google Maps"));
    return () => {
      cancelled = true;
    };
  }, [open, placesReady]);

  // Chọn một gợi ý → lấy tọa độ và đặt ghim
  useEffect(() => {
    const el = searchRef.current;
    if (!open || !placesReady || !el) return;
    let cancelled = false;
    const onSelect = async (event: Event) => {
      const place = (event as google.maps.places.PlaceSelectEvent).place;
      if (!place) return;
      try {
        await place.fetchFields({ fields: ["location"] });
        if (cancelled || !place.location) return;
        setSearchError(null);
        setDraft(place.location.toJSON());
        setFocusSignal((n) => n + 1);
      } catch {
        if (!cancelled) setSearchError("Không lấy được vị trí của địa điểm này");
      }
    };
    const handler = (event: Event) => void onSelect(event);
    el.addEventListener("gmp-select", handler);
    return () => {
      cancelled = true;
      el.removeEventListener("gmp-select", handler);
    };
  }, [open, placesReady]);

  return (
    <div>
      <label className={cls.label}>
        Vị trí trên bản đồ <span className={cls.required}>*</span>
      </label>

      <div className={cls.preview}>
        <MapCanvas center={value ?? DEFAULT_CENTER} interactive={false} marker={value} />
        <button
          aria-label={value ? "Thay đổi vị trí trên bản đồ" : "Chọn vị trí trên bản đồ"}
          className="absolute inset-0 z-10 flex cursor-pointer items-end justify-center"
          onClick={openModal}
          type="button"
        >
          <span className={cls.hint}>
            {value ? "Nhấn để thay đổi vị trí" : "Nhấn để chọn vị trí trên bản đồ"}
          </span>
        </button>
      </div>

      {value ? (
        <p className={cls.coords}>
          {value.lat.toFixed(6)}, {value.lng.toFixed(6)}
        </p>
      ) : null}

      {open ? (
        <div className={cls.overlay}>
          <div
            aria-label="Chọn vị trí trên bản đồ"
            aria-modal="true"
            className={cls.dialog}
            role="dialog"
          >
            <div className={`flex items-center justify-between border-b px-5 py-4 ${cls.divider}`}>
              <h3 className={cls.title}>Chọn vị trí trên bản đồ</h3>
              <button
                aria-label="Đóng"
                className={cls.close}
                onClick={() => setOpen(false)}
                type="button"
              >
                ✕
              </button>
            </div>

            <div className={`border-b px-5 py-3 ${cls.divider}`}>
              {placesReady ? (
                <div className={cls.search}>
                  <gmp-basic-place-autocomplete
                    included-region-codes="vn"
                    placeholder="Tìm địa chỉ, địa điểm..."
                    ref={searchRef}
                    style={{ colorScheme: "light" }}
                  />
                </div>
              ) : null}
              {searchError ? <p className={`mt-1.5 ${cls.error}`}>{searchError}</p> : null}
            </div>

            <div className="relative isolate h-80 w-full">
              <MapCanvas
                center={draft ?? value ?? DEFAULT_CENTER}
                interactive
                marker={draft}
                onPick={setDraft}
                focusSignal={focusSignal}
              />
            </div>

            <div className={`flex items-center justify-between gap-4 border-t px-5 py-4 ${cls.divider}`}>
              <span className={cls.footerText}>
                {draft
                  ? `${draft.lat.toFixed(6)}, ${draft.lng.toFixed(6)}`
                  : "Nhấn vào bản đồ hoặc kéo ghim để chọn vị trí"}
              </span>
              <div className="flex gap-2">
                <button className={cls.cancel} onClick={() => setOpen(false)} type="button">
                  Hủy
                </button>
                <button className={cls.confirm} disabled={!draft} onClick={confirm} type="button">
                  Xác nhận
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
