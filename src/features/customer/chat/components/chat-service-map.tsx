"use client";

import { MapPinIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CardKind, MapCard } from "@/features/customer/chat/lib/cards";
import { loadGoogleMaps } from "@/lib/google-maps-loader";

// Advanced Marker cần Map ID; DEMO_MAP_ID dùng được khi chưa tạo Map ID riêng
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";
const VIETNAM_CENTER = { lat: 16.2, lng: 106.3 };

const KIND_COLOR: Record<CardKind, string> = {
  Tour: "#017b6e",
  "Khách sạn": "#017b6e",
  "Nhà hàng": "#f06449",
  "Điểm đến": "#0d9488",
};

type MarkerEntry = {
  marker: google.maps.marker.AdvancedMarkerElement;
  pin: google.maps.marker.PinElement;
  card: MapCard;
  index: number;
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function infoHtml(card: MapCard) {
  const color = KIND_COLOR[card.kind];
  const rating =
    card.rating != null && card.reviewCount
      ? `★ ${card.rating.toFixed(1)} (${card.reviewCount})`
      : card.rating != null && card.kind !== "Tour" && card.rating > 0
        ? `★ ${card.rating.toFixed(1)}`
        : "";
  return `<div style="max-width:240px;font:13px/1.4 system-ui,sans-serif;color:#202124">
    <img src="${escapeHtml(card.image)}" alt="" style="width:100%;height:108px;object-fit:cover;border-radius:6px;margin-bottom:8px;display:block" />
    <div style="font-size:11px;font-weight:600;color:${color}">${escapeHtml(card.kind)} · ${escapeHtml(card.subtitle)}</div>
    <div style="font-weight:600;margin-top:2px">${escapeHtml(card.title)}</div>
    ${card.highlight ? `<div style="color:#5f6368;font-size:12px;margin-top:2px">${escapeHtml(card.highlight)}</div>` : ""}
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;font-size:12px">
      ${rating ? `<span style="font-weight:600;color:#202124">${escapeHtml(rating)}</span>` : "<span></span>"}
      <a href="${escapeHtml(card.url)}" target="_blank" rel="noopener noreferrer" style="color:#017b6e;font-weight:600;text-decoration:none">${escapeHtml(card.label)} ↗</a>
    </div>
  </div>`;
}

function openInfo(
  map: google.maps.Map,
  info: google.maps.InfoWindow | null,
  marker: google.maps.marker.AdvancedMarkerElement,
  card: MapCard,
) {
  if (!info) return;
  info.setContent(infoHtml(card));
  info.open({ map, anchor: marker });
}

function applyActiveMarker(
  map: google.maps.Map,
  info: google.maps.InfoWindow | null,
  markers: Map<string, MarkerEntry>,
  activeUrl: string | null,
) {
  let matched = false;
  for (const [url, { marker, pin, card, index }] of markers) {
    const active = url === activeUrl;
    pin.scale = active ? 1.2 : 1;
    marker.zIndex = active ? 1000 : index;
    if (active) {
      matched = true;
      map.panTo({ lat: card.lat, lng: card.lng });
      openInfo(map, info, marker, card);
    }
  }
  if (!matched) info?.close();
}

export function ChatServiceMap({
  items,
  activeUrl,
  onSelectUrl,
}: {
  items: MapCard[];
  activeUrl: string | null;
  onSelectUrl: (url: string) => void;
}) {
  const mapEl = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const markersRef = useRef(new Map<string, MarkerEntry>());
  const infoRef = useRef<google.maps.InfoWindow | null>(null);
  const onSelectUrlRef = useRef(onSelectUrl);
  const activeUrlRef = useRef(activeUrl);

  useEffect(() => {
    onSelectUrlRef.current = onSelectUrl;
  }, [onSelectUrl]);

  useEffect(() => {
    activeUrlRef.current = activeUrl;
  }, [activeUrl]);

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
      infoRef.current?.close();
    };
  }, []);

  // Serialize để tránh vẽ lại marker khi streaming các tin nhắn tiếp theo
  const itemsKey = JSON.stringify(items);

  useEffect(() => {
    if (!map) return;
    const cards = JSON.parse(itemsKey) as MapCard[];
    let cancelled = false;
    const cleanups: (() => void)[] = [];
    const markers = markersRef.current;

    (async () => {
      const lib = (await google.maps.importLibrary("marker")) as google.maps.MarkerLibrary;
      if (cancelled) return;
      const bounds = new google.maps.LatLngBounds();

      cards.forEach((card, index) => {
        const position = { lat: card.lat, lng: card.lng };
        const pin = new lib.PinElement({
          background: KIND_COLOR[card.kind],
          borderColor: "#ffffff",
          glyphText: String(index + 1),
          glyphColor: "#ffffff",
          scale: 1,
        });
        const marker = new lib.AdvancedMarkerElement({
          map,
          position,
          title: `${index + 1}. ${card.title}`,
          content: pin,
          zIndex: index,
          gmpClickable: true,
        });
        marker.addEventListener("gmp-click", () => {
          onSelectUrlRef.current(card.url);
          openInfo(map, infoRef.current, marker, card);
        });
        markers.set(card.url, { marker, pin, card, index });
        cleanups.push(() => {
          marker.map = null;
          markers.delete(card.url);
        });
        bounds.extend(position);
      });

      if (cards.length === 1) {
        map.setCenter(bounds.getCenter());
        map.setZoom(14);
      } else if (cards.length > 1) {
        map.fitBounds(bounds, 56);
      }

      applyActiveMarker(map, infoRef.current, markers, activeUrlRef.current);
    })().catch((e: Error) => !cancelled && setError(e.message));

    return () => {
      cancelled = true;
      infoRef.current?.close();
      cleanups.forEach((fn) => fn());
    };
  }, [map, itemsKey]);

  // Làm nổi marker đang được hover/chọn
  useEffect(() => {
    if (!map) return;
    applyActiveMarker(map, infoRef.current, markersRef.current, activeUrl);
  }, [map, activeUrl]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-3 flex items-center gap-2">
        <MapPinIcon className="size-5 text-new-teal-cta" />
        <h2 className="text-lg font-semibold text-new-title">Bản đồ địa điểm gợi ý ({items.length})</h2>
      </div>
      <div className="relative isolate min-h-0 flex-1 overflow-hidden rounded border border-new-chip bg-white">
        <div className="h-full w-full" ref={mapEl} />
        {error && (
          <p className="absolute inset-0 flex items-center justify-center bg-white p-4 text-center text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
