"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { EditDay } from "../server/edit";
import type { OptimizeInput } from "../server/optimize";
import type { Itinerary } from "../types";
import { canRemove, isStaleResponse, moveStop, removeStop, requestOptimize, toEditDays, toggleLock as toggleLockDays } from "./edit-client";

type Pos = { di: number; si: number };

/** Sửa lộ trình bằng tay: mọi thao tác đổi thứ tự/thêm/xóa đều gọi /api/trip-optimize; lỗi thì giữ lộ trình cũ. */
export function useItineraryEditor({
  itinerary,
  warnings,
  onChange,
}: {
  itinerary: Itinerary | null;
  /** Cảnh báo hiện tại, giữ nguyên khi chỉ đổi cờ khóa. */
  warnings?: string[];
  onChange: (it: Itinerary, warnings: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cờ đồng bộ: state `busy` chỉ cập nhật sau render nên không chặn được hai lần bấm liên tiếp
  const busyRef = useRef(false);
  // Lộ trình hiện tại, để bỏ phản hồi muộn khi lộ trình đã bị thay (vd AI vừa lập bản mới)
  const currentRef = useRef(itinerary);
  useEffect(() => {
    currentRef.current = itinerary;
  }, [itinerary]);

  const run = useCallback(
    async (input: Omit<OptimizeInput, "title">) => {
      if (!itinerary || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const res = await requestOptimize({ ...input, title: itinerary.title });
        if (isStaleResponse(itinerary, currentRef.current)) return;
        if (res.status === "ok") onChange(res.itinerary, res.warnings);
        else setError(res.status === "error" ? res.message : "Không sắp xếp lại được lộ trình.");
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [itinerary, onChange],
  );

  const act = (fn: (it: Itinerary, days: EditDay[]) => void) => {
    if (!itinerary || busyRef.current) return;
    fn(itinerary, toEditDays(itinerary));
  };

  return {
    busy,
    error,
    add: (placeId: string) => {
      if (!itinerary) return;
      void run({ mode: "optimize", days: toEditDays(itinerary), add: placeId });
    },
    remove: (di: number, si: number) =>
      act((it, days) => {
        if (canRemove(it, di, si)) void run({ mode: "optimize", days: removeStop(days, di, si, it) });
      }),
    move: (from: Pos, to: Pos) =>
      act((it, days) => void run({ mode: "schedule", days: moveStop(days, from, to, it) })),
    toggleLock: (di: number, si: number) =>
      act((it, days) => {
        const next = toggleLockDays(days, di, si, it);
        if (next === days) return;
        // Chỉ đổi cờ khóa trên chính lộ trình hiện có, không cần tính lại
        const target = it.days[di].stops[si];
        onChange(
          {
            ...it,
            days: it.days.map((d, i) =>
              i === di ? { ...d, stops: d.stops.map((s, j) => (j === si ? { ...s, locked: !target.locked } : s)) } : d,
            ),
          },
          warnings ?? [],
        );
      }),
    reoptimize: () => act((_, days) => void run({ mode: "optimize", days })),
  };
}
