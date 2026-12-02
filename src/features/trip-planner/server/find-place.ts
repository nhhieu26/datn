// findPlace: một lần Text Search trên Google Maps, trả MỌI ứng viên cho AI chọn.
// Code không so tên và không chọn hộ.
import type { FindPlaceResult } from "../types";
import { textSearch, toCandidate } from "./maps";

const LIMIT_MESSAGE = "Đã tra đủ địa điểm. Gọi arrangeTrip ngay với các placeId đã chọn.";
const MAX_CANDIDATES = 8;

/** Mỗi request tạo một finder riêng để đếm số lần gọi. */
export function createPlaceFinder(limit = 30) {
  let used = 0;
  return async function findPlace(name: string, destination: string): Promise<FindPlaceResult> {
    if (used >= limit) return { status: "limit", message: LIMIT_MESSAGE };
    used++;
    try {
      const places = await textSearch(`${name}, ${destination}`, MAX_CANDIDATES);
      const candidates = places
        .filter((p) => p.businessStatus !== "CLOSED_PERMANENTLY")
        .map(toCandidate);
      return candidates.length ? { status: "ok", candidates } : { status: "not_found" };
    } catch (e) {
      console.error("findPlace:", e);
      return { status: "not_found" };
    }
  };
}
