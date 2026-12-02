"use client";

import { useEffect, useRef, useState } from "react";
import { loadGoogleMaps } from "@/lib/google-maps-loader";
import { dayColor, decodePolyline, SLOT_LABEL } from "../lib/format";
import type { Itinerary } from "../types";

// Advanced Marker cần Map ID; DEMO_MAP_ID dùng được khi chưa tạo Map ID riêng
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
const VIETNAM_CENTER = { lat: 16.2, lng: 106.3 };

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function TripMap({
  itinerary,
  selectedDay,
  activeKey,
  onSelect,
}: {
  itinerary: Itinerary | null;
  /** null = tất cả các ngày */
  selectedDay: number | null;
  activeKey: string | null;
  onSelect: (key: string) => void;
}) {
  const mapEl = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const markersRef = useRef(new Map<string, google.maps.marker.AdvancedMarkerElement>());
  const infoRef = useRef<google.maps.InfoWindow | null>(null);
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
            fullscreenControl: true,
          }),
        );
        infoRef.current = new m.InfoWindow();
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
      infoRef.current?.close();
      cleanups.forEach((fn) => fn());
    };
  }, [map, itinerary, selectedDay]);

  // Chọn điểm → mở thông tin
  useEffect(() => {
    if (!activeKey || !itinerary) return;
    const [di, si] = activeKey.split("-").map(Number);
    const stop = itinerary.days[di]?.stops[si];
    const marker = markersRef.current.get(activeKey);
    const info = infoRef.current;
    if (!stop || !marker || !info || !map) return;
    info.setContent(
      `<div style="max-width:240px;font:13px/1.4 system-ui,sans-serif;color:#202124">
        <div style="font-size:12px;font-weight:600;color:${dayColor(di)}">Ngày ${di + 1} · ${stop.time} · ${SLOT_LABEL[stop.slot]}</div>
        <div style="font-weight:600;margin-top:2px">${escapeHtml(stop.place.name)}</div>
        <div style="color:#5f6368;margin-top:2px">${escapeHtml(stop.place.address)}</div>
      </div>`,
    );
    info.open({ map, anchor: marker });
  }, [map, itinerary, activeKey]);

  return (
    <div className="relative isolate h-full min-h-0 overflow-hidden rounded border border-new-chip bg-white">
      <div className="h-full w-full" ref={mapEl} />
      {!itinerary && !error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/60 p-6 text-center text-sm font-medium text-new-title">
          Lộ trình sẽ hiển thị trên bản đồ sau khi Roamly AI lập xong.
        </div>
      )}
      {error && (
        <p className="absolute inset-0 flex items-center justify-center bg-white p-4 text-center text-sm text-red-600">{error}</p>
      )}
    </div>
  );
}
