"use client";

import { BedDoubleIcon, ExternalLinkIcon, LandmarkIcon, NavigationIcon, StarIcon, TriangleAlertIcon, UtensilsIcon } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";
import type { Itinerary, Slot, Stop } from "../types";
import { dayDirectionsUrl } from "../lib/directions";
import { dayColor, formatKm, formatMinutes, photoUrl, SLOT_LABEL, totalDistanceM } from "../lib/format";

const SLOT_ICON: Record<Slot, typeof LandmarkIcon> = {
  visit: LandmarkIcon,
  lunch: UtensilsIcon,
  dinner: UtensilsIcon,
  hotel: BedDoubleIcon,
};

function StopRow({ stop, number, active, onActivate, color, id }: {
  stop: Stop;
  number: number;
  active: boolean;
  onActivate: () => void;
  color: string;
  id: string;
}) {
  const p = stop.place;
  const Icon = SLOT_ICON[stop.slot];
  const photo = photoUrl(p.photo);
  return (
    <li
      className={`flex gap-3 rounded bg-white p-3 transition-shadow ${active ? "shadow-md ring-1 ring-new-teal-cta" : ""}`}
      data-stop={id}
      onClick={onActivate}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          if (e.key === " ") e.preventDefault();
          onActivate();
        }
      }}
      role="button"
      tabIndex={0}
    >
      <span
        className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
        style={{ background: color }}
      >
        {number}
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="flex items-center gap-1.5 text-xs font-medium">
          <span className="font-bold text-new-title">{stop.time}</span>
          <Icon className="size-3.5 text-new-teal-cta" />
          <span>{SLOT_LABEL[stop.slot]}</span>
        </p>
        <p className="mt-0.5 font-semibold text-new-title">{p.name}</p>
        <p className="text-xs">{p.address}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {p.rating != null && (
            <span className="flex items-center gap-1">
              <StarIcon className="size-3.5 fill-amber-400 text-amber-400" />
              {p.rating.toFixed(1)}
              {p.reviews != null && ` (${p.reviews.toLocaleString("vi-VN")})`}
            </span>
          )}
          {p.mapsUrl && (
            <a
              className="flex items-center gap-1 font-semibold text-new-teal-cta hover:underline"
              href={p.mapsUrl}
              onClick={(e) => e.stopPropagation()}
              rel="noopener noreferrer"
              target="_blank"
            >
              Google Maps <ExternalLinkIcon className="size-3" />
            </a>
          )}
        </p>
      </div>
      {photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt={p.name} className="size-16 shrink-0 rounded object-cover" height={64} loading="lazy" src={photo} width={64} />
      )}
    </li>
  );
}

export function ItineraryList({
  itinerary,
  warnings,
  selectedDay,
  onSelectDay,
  activeKey,
  onActivate,
}: {
  itinerary: Itinerary;
  warnings: string[];
  /** null = tất cả các ngày */
  selectedDay: number | null;
  onSelectDay: (day: number | null) => void;
  activeKey: string | null;
  onActivate: (key: string | null) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const { days } = itinerary;

  // Chọn pin trên bản đồ → cuộn tới điểm tương ứng
  useEffect(() => {
    if (!activeKey) return;
    listRef.current?.querySelector(`[data-stop="${activeKey}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeKey]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 gap-1.5 overflow-x-auto">
        {days.length > 1 && (
          <button
            className={`shrink-0 rounded px-3 py-1.5 text-sm font-semibold transition-colors ${
              selectedDay === null ? "bg-new-teal-cta text-white" : "bg-white text-new-title hover:text-new-teal-cta"
            }`}
            onClick={() => onSelectDay(null)}
            type="button"
          >
            Tất cả
          </button>
        )}
        {days.map((_, i) => (
          <button
            className={`shrink-0 rounded px-3 py-1.5 text-sm font-semibold transition-colors ${
              selectedDay === i ? "bg-new-teal-cta text-white" : "bg-white text-new-title hover:text-new-teal-cta"
            }`}
            key={i}
            onClick={() => onSelectDay(i)}
            type="button"
          >
            Ngày {i + 1}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1" ref={listRef}>
        {warnings.length > 0 && (
          <div className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800" role="status">
            <p className="mb-1 flex items-center gap-1.5 font-semibold">
              <TriangleAlertIcon className="size-3.5" /> Lưu ý
            </p>
            <ul className="list-disc space-y-0.5 pl-5">
              {warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {days.map((day, di) => {
          if (selectedDay !== null && selectedDay !== di) return null;
          const directionsUrl = dayDirectionsUrl(day);
          return (
            <section key={di}>
              <h3 className="mb-2 flex items-center justify-between gap-2 text-sm font-bold text-new-title">
                <span>
                  <span className="mr-2 inline-block size-2.5 rounded-full" style={{ background: dayColor(di) }} />
                  Ngày {di + 1}
                </span>
                <span className="flex items-center gap-3 text-xs font-medium">
                  <span>Tổng {formatKm(totalDistanceM(day.legs))}</span>
                  {directionsUrl && (
                    <a
                      aria-label={`Mở chỉ đường ngày ${di + 1} trên Google Maps`}
                      className="flex items-center gap-1 font-semibold text-new-teal-cta hover:underline"
                      href={directionsUrl}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <NavigationIcon className="size-3.5" /> Mở trên Google Maps
                    </a>
                  )}
                </span>
              </h3>
              {day.stops.length === 0 ? (
                <p className="rounded bg-white p-3 text-xs">Ngày này chưa có điểm dừng.</p>
              ) : (
                <ol className="space-y-1.5">
                  {day.stops.map((stop, si) => {
                    const leg = day.legs[si];
                    const key = `${di}-${si}`;
                    return (
                      <Fragment key={key}>
                        <StopRow
                          active={activeKey === key}
                          color={dayColor(di)}
                          id={key}
                          number={si + 1}
                          onActivate={() => onActivate(key)}
                          stop={stop}
                        />
                        {si < day.stops.length - 1 && (
                          <li aria-hidden className="pl-1 text-center text-xs text-new-placeholder">
                            {leg ? `↓ ${formatKm(leg.distanceM)} · ${formatMinutes(leg.durationS)}` : "↓ —"}
                          </li>
                        )}
                      </Fragment>
                    );
                  })}
                </ol>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
