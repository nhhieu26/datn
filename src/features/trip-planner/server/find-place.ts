// findPlace: một lần Text Search trên Google Maps, trả MỌI ứng viên cho AI chọn.
// Code không so tên và không chọn hộ.
import type { FindPlaceResult } from "../types";
import { type GPlace, textSearch, toCandidate } from "./maps";

const LIMIT_MESSAGE = "Đã tra đủ địa điểm. Dừng gọi findPlace, dùng các placeId đã chọn cho bước tiếp theo.";
const MAX_CANDIDATES = 8;

/** Gọi Text Search, lỗi (mạng/timeout/HTTP) thì thử lại đúng 1 lần. */
async function searchWithRetry(query: string): Promise<GPlace[]> {
  try {
    return await textSearch(query, MAX_CANDIDATES);
  } catch (e) {
    console.error("findPlace (thử lại):", e);
    return textSearch(query, MAX_CANDIDATES);
  }
}

/** Mỗi request tạo một finder riêng để đếm số lần gọi (lần thử lại không tính). */
export function createPlaceFinder(limit = 30, limitMessage = LIMIT_MESSAGE) {
  let used = 0;
  return async function findPlace(name: string, destination: string): Promise<FindPlaceResult> {
    if (used >= limit) return { status: "limit", message: limitMessage };
    used++;
    try {
      const places = await searchWithRetry(`${name}, ${destination}`);
      const candidates = places
        .filter((p) => p.businessStatus !== "CLOSED_PERMANENTLY")
        .map(toCandidate);
      return candidates.length ? { status: "ok", candidates } : { status: "not_found" };
    } catch (e) {
      console.error("findPlace:", e);
      // Tách khỏi not_found để model và Langfuse phân biệt "Google không có" với "gọi API lỗi"
      return { status: "error", message: e instanceof Error ? e.message : String(e) };
    }
  };
}
