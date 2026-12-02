"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVerticalIcon,
  ListIcon,
  LoaderIcon,
  LockIcon,
  LockOpenIcon,
  NavigationIcon,
  XIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { dayDirectionsUrl } from "../lib/directions";
import { canRemove } from "../lib/edit-client";
import {
  dayColor,
  formatKm,
  formatMinutes,
  totalDistanceM,
} from "../lib/format";
import type { useItineraryEditor } from "../lib/use-itinerary-editor";
import type { Itinerary, Stop } from "../types";

type Editor = ReturnType<typeof useItineraryEditor>;

const GAP_LABEL = {
  lunch: "Chưa có bữa trưa",
  dinner: "Chưa có bữa tối",
  hotel: "Chưa có chỗ nghỉ",
} as const;

const isSight = (slot: Stop["slot"]) => slot === "visit" || slot === "extra";

function StopRow({
  stop,
  number,
  active,
  onActivate,
  color,
  id,
  isLast,
  leg,
  draggable,
  lockable,
  removable,
  removeVisible,
  busy,
  onToggleLock,
  onRemove,
}: {
  stop: Stop;
  number: number;
  active: boolean;
  onActivate: () => void;
  color: string;
  id: string;
  isLast: boolean;
  leg: Itinerary["days"][number]["legs"][number] | undefined;
  draggable: boolean;
  lockable: boolean;
  removable: boolean;
  removeVisible: boolean;
  busy: boolean;
  onToggleLock: () => void;
  onRemove: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id,
    // Hàng không kéo được vẫn là đích thả để tính vị trí
    disabled: { draggable: !draggable || busy, droppable: false },
  });
  const btn =
    "flex size-7 shrink-0 items-center justify-center rounded text-new-paragraph hover:bg-new-section-bg hover:text-new-teal-cta disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-new-paragraph";

  return (
    <li
      className={`flex gap-3 ${isDragging ? "relative z-10 opacity-70" : ""}`}
      data-stop={id}
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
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
        <div className="-mx-2 -mt-1 flex items-start gap-1">
          {draggable && (
            <button
              aria-label={`Kéo để đổi thứ tự ${stop.place.name}`}
              className="mt-0.5 flex h-7 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-new-placeholder hover:text-new-teal-cta active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"
              disabled={busy}
              ref={setActivatorNodeRef}
              type="button"
              {...attributes}
              {...listeners}
            >
              <GripVerticalIcon className="size-4" />
            </button>
          )}
          <button
            className={`block min-w-0 flex-1 rounded px-2 py-1 text-left transition-colors ${
              active ? "bg-new-section-bg" : "hover:bg-new-section-bg"
            }`}
            onClick={onActivate}
            type="button"
          >
            <p
              className={`text-sm font-semibold ${active ? "text-new-teal-cta" : "text-new-title"}`}
            >
              {stop.place.name}
            </p>
            <p className="mt-0.5 text-xs">{stop.place.address}</p>
          </button>
          {lockable && (
            <button
              aria-label={stop.locked ? "Mở khóa điểm" : "Khóa điểm"}
              aria-pressed={Boolean(stop.locked)}
              className={`${btn} ${stop.locked ? "text-new-teal-cta" : ""}`}
              disabled={busy}
              onClick={onToggleLock}
              title={stop.locked ? "Mở khóa điểm" : "Khóa điểm"}
              type="button"
            >
              {stop.locked ? (
                <LockIcon className="size-3.5" />
              ) : (
                <LockOpenIcon className="size-3.5" />
              )}
            </button>
          )}
          {removeVisible && (
            <button
              aria-label="Xóa khỏi lộ trình"
              className={btn}
              disabled={busy || !removable}
              onClick={onRemove}
              title={
                removable
                  ? "Xóa khỏi lộ trình"
                  : "Không thể xóa điểm tham quan cuối cùng"
              }
              type="button"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>
        {!isLast && leg && (
          <p className="mt-2 text-xs text-new-placeholder">
            {formatKm(leg.distanceM)} · {formatMinutes(leg.durationS)}
          </p>
        )}
      </div>
    </li>
  );
}

function GapRow({
  slot,
  onClick,
  disabled,
}: {
  slot: keyof typeof GAP_LABEL;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <li className="pb-4 pl-9">
      <button
        className="w-full rounded border border-dashed border-new-chip px-3 py-2 text-left text-xs text-new-placeholder transition-colors hover:border-new-teal-cta hover:text-new-teal-cta disabled:cursor-not-allowed disabled:opacity-40"
        disabled={disabled}
        onClick={onClick}
        type="button"
      >
        {GAP_LABEL[slot]}
      </button>
    </li>
  );
}

/** Vùng thả của một ngày (để thả vào ngày trống hoặc xuống cuối ngày) */
function DayList({ di, children }: { di: number; children: React.ReactNode }) {
  const { setNodeRef } = useDroppable({ id: `day-${di}` });
  return <ol ref={setNodeRef}>{children}</ol>;
}

export function ItineraryTimeline({
  itinerary,
  warnings,
  selectedDay,
  onSelectDay,
  activeKey,
  onActivate,
  editor,
  onFillGap,
}: {
  itinerary: Itinerary | null;
  warnings: string[];
  /** null = tất cả các ngày */
  selectedDay: number | null;
  onSelectDay: (day: number | null) => void;
  activeKey: string | null;
  onActivate: (key: string | null) => void;
  editor: Editor;
  /** Bấm ô trống: chuyển sang bản đồ để tìm quán/chỗ nghỉ */
  onFillGap: () => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const listRef = useRef<HTMLDivElement>(null);
  const days = itinerary?.days ?? [];

  // Chọn pin trên bản đồ → cuộn tới điểm tương ứng
  useEffect(() => {
    if (!activeKey) return;
    listRef.current
      ?.querySelector(`[data-stop="${activeKey}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeKey]);

  const parse = (id: string) => {
    const [di, si] = id.split("-").map(Number);
    return { di, si };
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || !itinerary || editor.busy) return;
    const from = parse(String(active.id));
    const overId = String(over.id);
    let to: { di: number; si: number };
    if (overId.startsWith("day-")) {
      const di = Number(overId.slice(4));
      to = {
        di,
        si: itinerary.days[di].stops.length - (di === from.di ? 1 : 0),
      };
    } else {
      const o = parse(overId);
      const activeRect = active.rect.current.translated;
      const below = activeRect
        ? activeRect.top > over.rect.top + over.rect.height / 2
        : false;
      // Cùng ngày: vị trí cuối = vị trí hàng bị đè (arrayMove). Khác ngày: chèn trước/sau hàng bị đè
      to = { di: o.di, si: o.di === from.di ? o.si : o.si + (below ? 1 : 0) };
    }
    if (to.di === from.di && to.si === from.si) return;
    editor.move(from, to);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-2">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-new-title">
          {itinerary?.title ?? "Lộ trình của bạn"}
        </h2>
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
        <p className="px-4 py-2 text-sm">
          Chưa có lộ trình. Hãy mô tả chuyến đi ở khung chat bên phải.
        </p>
      ) : (
        <>
          {days.length > 1 && (
            <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 py-2">
              <button
                className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium transition-colors ${
                  selectedDay === null
                    ? "bg-new-teal-cta text-white"
                    : "text-new-title hover:bg-new-section-bg"
                }`}
                onClick={() => onSelectDay(null)}
                type="button"
              >
                Tất cả
              </button>
              {days.map((_, i) => (
                <button
                  className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium transition-colors ${
                    selectedDay === i
                      ? "bg-new-teal-cta text-white"
                      : "text-new-title hover:bg-new-section-bg"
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

          <div className="relative min-h-0 flex-1">
            <div
              className="h-full space-y-6 overflow-y-auto px-4 pt-2 pb-4"
              ref={listRef}
            >
              <button
                className="rounded border border-new-chip px-3 py-1.5 text-xs font-medium text-new-title transition-colors hover:border-new-teal-cta hover:text-new-teal-cta disabled:cursor-not-allowed disabled:opacity-40"
                disabled={editor.busy}
                onClick={editor.reoptimize}
                type="button"
              >
                Tối ưu lại
              </button>

              {editor.error && (
                <p
                  className="rounded bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                  role="alert"
                >
                  {editor.error}
                </p>
              )}

              {warnings.length > 0 && (
                <ul
                  className="space-y-0.5 text-xs text-amber-700"
                  role="status"
                >
                  {warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}

              <DndContext
                collisionDetection={closestCenter}
                onDragEnd={onDragEnd}
                sensors={sensors}
              >
                {days.map((day, di) => {
                  if (selectedDay !== null && selectedDay !== di) return null;
                  const directionsUrl = dayDirectionsUrl(day);
                  const gapsAfter = (after: number) =>
                    (day.gaps ?? []).filter((g) => g.after === after);
                  return (
                    <section key={di}>
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-new-title">
                        <span className="flex-1">
                          Ngày {di + 1}
                          <span className="ml-2 text-xs font-normal text-new-placeholder">
                            {formatKm(totalDistanceM(day.legs))}
                          </span>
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
                      {!day.stops.some((s) => isSight(s.slot)) && (
                        <p className="mb-3 text-xs">
                          Ngày này chưa có điểm tham quan
                        </p>
                      )}
                      <SortableContext
                        items={day.stops.map((_, si) => `${di}-${si}`)}
                        strategy={verticalListSortingStrategy}
                      >
                        <DayList di={di}>
                          {gapsAfter(-1).map((g) => (
                            <GapRow
                              disabled={editor.busy}
                              key={`gap-${g.slot}-1`}
                              onClick={onFillGap}
                              slot={g.slot}
                            />
                          ))}
                          {day.stops.map((stop, si) => {
                            const key = `${di}-${si}`;
                            const sight = isSight(stop.slot);
                            const leadingHotel =
                              si === 0 && stop.slot === "hotel" && di > 0;
                            return [
                              <StopRow
                                active={activeKey === key}
                                busy={editor.busy}
                                color={dayColor(di)}
                                draggable={sight}
                                id={key}
                                isLast={
                                  si === day.stops.length - 1 &&
                                  gapsAfter(si).length === 0
                                }
                                key={key}
                                leg={day.legs[si]}
                                lockable={sight}
                                number={si + 1}
                                onActivate={() => onActivate(key)}
                                onRemove={() => editor.remove(di, si)}
                                onToggleLock={() => editor.toggleLock(di, si)}
                                removable={canRemove(itinerary, di, si)}
                                removeVisible={!leadingHotel}
                                stop={stop}
                              />,
                              ...gapsAfter(si).map((g) => (
                                <GapRow
                                  disabled={editor.busy}
                                  key={`gap-${g.slot}${si}`}
                                  onClick={onFillGap}
                                  slot={g.slot}
                                />
                              )),
                            ];
                          })}
                        </DayList>
                      </SortableContext>
                    </section>
                  );
                })}
              </DndContext>
            </div>
            {editor.busy && (
              <div
                aria-live="polite"
                className="absolute inset-0 flex items-center justify-center bg-white/60"
                role="status"
              >
                <LoaderIcon
                  aria-label="Đang tính lại lộ trình"
                  className="size-6 animate-spin text-new-teal-cta"
                />
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
