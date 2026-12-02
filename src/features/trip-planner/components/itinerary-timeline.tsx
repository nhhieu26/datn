"use client";

import { ListIcon, NavigationIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { dayDirectionsUrl } from "../lib/directions";
import { dayColor, formatKm, formatMinutes, totalDistanceM } from "../lib/format";
import type { Itinerary, Stop } from "../types";

function StopRow({
  stop,
  number,
  active,
  onActivate,
  color,
  id,
  isLast,
  leg,
}: {
  stop: Stop;
  number: number;
  active: boolean;
  onActivate: () => void;
  color: string;
  id: string;
  isLast: boolean;
  leg: Itinerary["days"][number]["legs"][number] | undefined;
}) {
  return (
    <li className="flex gap-3" data-stop={id}>
      {/* Cột mốc: số thứ tự + đường nối dọc */}
      <div className="flex w-6 shrink-0 flex-col items-center">
        <span
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
          style={{ background: color }}
        >
          {number}
        </span>
        {!isLast && <span className="w-px flex-1 bg-new-chip" />}
      </div>

      <div className="min-w-0 flex-1 pb-4">
        <button
          className={`-mx-2 -mt-1 block w-[calc(100%+1rem)] rounded px-2 py-1 text-left transition-colors ${
            active ? "bg-new-section-bg" : "hover:bg-new-section-bg"
          }`}
          onClick={onActivate}
          type="button"
        >
          <p className={`text-sm font-semibold ${active ? "text-new-teal-cta" : "text-new-title"}`}>{stop.place.name}</p>
          <p className="mt-0.5 text-xs">{stop.place.address}</p>
        </button>
        {!isLast && leg && (
          <p className="mt-2 text-xs text-new-placeholder">
            {formatKm(leg.distanceM)} · {formatMinutes(leg.durationS)}
          </p>
        )}
      </div>
    </li>
  );
}

export function ItineraryTimeline({
  itinerary,
  warnings,
  selectedDay,
  onSelectDay,
  activeKey,
  onActivate,
}: {
  itinerary: Itinerary | null;
  warnings: string[];
  /** null = tất cả các ngày */
  selectedDay: number | null;
  onSelectDay: (day: number | null) => void;
  activeKey: string | null;
  onActivate: (key: string | null) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const days = itinerary?.days ?? [];

  // Chọn pin trên bản đồ → cuộn tới điểm tương ứng
  useEffect(() => {
    if (!activeKey) return;
    listRef.current?.querySelector(`[data-stop="${activeKey}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeKey]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-2">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-new-title">{itinerary?.title ?? "Lộ trình của bạn"}</h2>
        <Link
          aria-label="Lộ trình đã lưu"
          className="flex size-8 shrink-0 items-center justify-center rounded text-new-paragraph hover:bg-new-section-bg hover:text-new-teal-cta"
          href="/trip-planner"
          title="Lộ trình đã lưu"
        >
          <ListIcon className="size-4" />
        </Link>
      </div>

      {!itinerary ? (
        <p className="px-4 py-2 text-sm">Chưa có lộ trình. Hãy mô tả chuyến đi ở khung chat bên phải.</p>
      ) : (
        <>
          {days.length > 1 && (
            <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 py-2">
              <button
                className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium transition-colors ${
                  selectedDay === null ? "bg-new-teal-cta text-white" : "text-new-title hover:bg-new-section-bg"
                }`}
                onClick={() => onSelectDay(null)}
                type="button"
              >
                Tất cả
              </button>
              {days.map((_, i) => (
                <button
                  className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium transition-colors ${
                    selectedDay === i ? "bg-new-teal-cta text-white" : "text-new-title hover:bg-new-section-bg"
                  }`}
                  key={i}
                  onClick={() => onSelectDay(i)}
                  type="button"
                >
                  Ngày {i + 1}
                </button>
              ))}
            </div>
          )}

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 pt-2 pb-4" ref={listRef}>
            {warnings.length > 0 && (
              <ul className="space-y-0.5 text-xs text-amber-700" role="status">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}

            {days.map((day, di) => {
              if (selectedDay !== null && selectedDay !== di) return null;
              const directionsUrl = dayDirectionsUrl(day);
              return (
                <section key={di}>
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-new-title">
                    <span className="flex-1">
                      Ngày {di + 1}
                      <span className="ml-2 text-xs font-normal text-new-placeholder">{formatKm(totalDistanceM(day.legs))}</span>
                    </span>
                    {directionsUrl && (
                      <a
                        aria-label={`Mở chỉ đường ngày ${di + 1} trên Google Maps`}
                        className="flex size-7 items-center justify-center rounded text-new-paragraph hover:bg-new-section-bg hover:text-new-teal-cta"
                        href={directionsUrl}
                        rel="noopener noreferrer"
                        target="_blank"
                        title="Mở chỉ đường trên Google Maps"
                      >
                        <NavigationIcon className="size-3.5" />
                      </a>
                    )}
                  </h3>
                  {day.stops.length === 0 ? (
                    <p className="text-xs">Ngày này chưa có điểm dừng.</p>
                  ) : (
                    <ol>
                      {day.stops.map((stop, si) => {
                        const key = `${di}-${si}`;
                        return (
                          <StopRow
                            active={activeKey === key}
                            color={dayColor(di)}
                            id={key}
                            isLast={si === day.stops.length - 1}
                            key={key}
                            leg={day.legs[si]}
                            number={si + 1}
                            onActivate={() => onActivate(key)}
                            stop={stop}
                          />
                        );
                      })}
                    </ol>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
