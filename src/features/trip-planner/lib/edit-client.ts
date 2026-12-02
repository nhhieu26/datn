// Logic thuần phía client để sửa lộ trình (trừ requestOptimize). Chỉ số `si` luôn là chỉ số trong itinerary.days[di].stops.
import type { EditDay } from "../server/edit";
import type { OptimizeInput } from "../server/optimize";
import type { TripChatMessage } from "../server/tools";
import type { BuildResult, Itinerary } from "../types";
import type { Trip } from "./storage";

/** Hotel của chính ngày `di`: stop cuối nếu là hotel và không phải hotel đầu ngày (ngày chỉ có hotel đầu ngày thì không có hotel riêng). */
function ownHotelId(it: Itinerary, di: number): string | null {
  const stops = it.days[di]?.stops ?? [];
  const last = stops.at(-1);
  if (!last || last.slot !== "hotel") return null;
  if (stops.length === 1 && isLeadingHotel(it, di)) return null;
  return last.place.id;
}

/** stops[0] của ngày `di` là khách sạn đêm trước (do server tự thêm), không phải điểm của ngày đó. */
export function isLeadingHotel(it: Itinerary, di: number): boolean {
  if (di <= 0) return false;
  const first = it.days[di]?.stops[0];
  return first?.slot === "hotel" && first.place.id === ownHotelId(it, di - 1);
}

/** Số stop đầu ngày bị bỏ khi đổi sang EditDay (khách sạn đêm trước: 1 hoặc 0). */
const leading = (it: Itinerary, di: number) => (isLeadingHotel(it, di) ? 1 : 0);

export function toEditDays(it: Itinerary): EditDay[] {
  return it.days.map((d, di) => ({
    stops: d.stops.slice(leading(it, di)).map((s) => ({ place: s.place, slot: s.slot, ...(s.locked ? { locked: true } : {}) })),
  }));
}

/** Chỉ số trong itinerary → chỉ số trong EditDay (có thể âm nếu trỏ vào hotel đầu ngày). */
function editIndex(it: Itinerary, di: number, si: number): number {
  return si - leading(it, di);
}

type Pos = { di: number; si: number };

/** `it` cho biết ngày nào có hotel đầu ngày để quy đổi chỉ số hiển thị sang chỉ số EditDay. */
export function removeStop(days: EditDay[], di: number, si: number, it: Itinerary): EditDay[] {
  const ei = editIndex(it, di, si);
  if (!days[di] || ei < 0 || ei >= days[di].stops.length) return days;
  return days.map((d, i) => (i === di ? { stops: d.stops.filter((_, j) => j !== ei) } : d));
}

/** `to.si` = vị trí cuối cùng của stop trong ngày đích (theo chỉ số hiển thị). Stop được kéo luôn bị khóa. */
export function moveStop(days: EditDay[], from: Pos, to: Pos, it: Itinerary): EditDay[] {
  const fi = editIndex(it, from.di, from.si);
  const src = days[from.di];
  if (!src || !days[to.di] || fi < 0 || fi >= src.stops.length) return days;
  const moved = { ...src.stops[fi], locked: true };
  const next = days.map((d, i) => (i === from.di ? { stops: d.stops.filter((_, j) => j !== fi) } : d));
  const target = next[to.di].stops;
  const ti = Math.min(Math.max(editIndex(it, to.di, to.si), 0), target.length);
  next[to.di] = { stops: [...target.slice(0, ti), moved, ...target.slice(ti)] };
  return next;
}

export function toggleLock(days: EditDay[], di: number, si: number, it: Itinerary): EditDay[] {
  const ei = editIndex(it, di, si);
  if (!days[di] || ei < 0 || ei >= days[di].stops.length) return days;
  return days.map((d, i) =>
    i === di ? { stops: d.stops.map((s, j) => (j === ei ? { ...s, locked: !s.locked } : s)) } : d,
  );
}

export function hasPlace(it: Itinerary | null, placeId: string): boolean {
  return Boolean(it?.days.some((d) => d.stops.some((s) => s.place.id === placeId)));
}

const isSight = (slot: string) => slot === "visit" || slot === "extra";

/** Không cho xóa điểm tham quan/phụ cuối cùng của chuyến (và hotel đầu ngày, vốn do server tự thêm). */
export function canRemove(it: Itinerary, di: number, si: number): boolean {
  const stop = it.days[di]?.stops[si];
  if (!stop || editIndex(it, di, si) < 0) return false;
  if (!isSight(stop.slot)) return true;
  return it.days.reduce((n, d) => n + d.stops.filter((s) => isSight(s.slot)).length, 0) > 1;
}

type Pending = { callId: string; itinerary: Itinerary; warnings: string[] };

function lastArrange(messages: TripChatMessage[]): Pending | null {
  for (const m of messages.toReversed()) {
    for (const p of m.parts.toReversed()) {
      if (p.type === "tool-arrangeTrip" && p.state === "output-available" && p.output.status === "ok")
        return { callId: p.toolCallId, itinerary: p.output.itinerary, warnings: p.output.warnings };
    }
  }
  return null;
}

/** arrangeTrip ok gần nhất chưa được áp (callId khác appliedCallId); null nếu không có gì mới. */
export function pendingItinerary(messages: TripChatMessage[], appliedCallId: string | null): Pending | null {
  const last = lastArrange(messages);
  return last && last.callId !== appliedCallId ? last : null;
}

/** Trip cũ chưa có appliedCallId: coi arrangeTrip ok cuối là đã áp (lộ trình đã lưu chính là nó). */
export function migrateTrip(t: Trip): Trip {
  if (t.appliedCallId !== undefined) return t;
  return { ...t, appliedCallId: lastArrange(t.messages ?? [])?.callId ?? null };
}

export async function requestOptimize(input: OptimizeInput): Promise<BuildResult> {
  try {
    const res = await fetch("/api/trip-optimize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return (await res.json()) as BuildResult;
  } catch {
    return { status: "error", message: "Không kết nối được máy chủ." };
  }
}

/** Phản hồi tối ưu đã cũ nếu lộ trình hiện tại không còn là bản đã gửi đi. */
export function isStaleResponse(sent: Itinerary | null, current: Itinerary | null): boolean {
  return sent !== current;
}
