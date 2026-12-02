// Gộp gợi ý AI vào form mà không ghi đè nội dung người dùng tự nhập (thuần, test được).
import type { PlaceContentSuggestion } from "./prompt";

export type ContentFields = { description: string; tagIds: string[]; amenities: string[] };
/** Những gì autofill đã ghi vào form ở lần trước */
export type LastAutofill = { description: string | null; tagIds: string[]; amenities: string[] };
export type AppliedSummary = { description: boolean; tagIds: string[]; amenities: string[] };

export function mergeSuggestion(
  prev: ContentFields,
  suggestion: PlaceContentSuggestion,
  lastAuto: LastAutofill,
): { next: ContentFields; applied: AppliedSummary } {
  // Chỉ ghi mô tả khi đang trống hoặc vẫn là bản autofill trước đó (người dùng chưa sửa)
  const untouched = !prev.description.trim() || prev.description === lastAuto.description;
  const writeDescription = untouched && suggestion.description.trim() !== "";

  // Gỡ tag/tiện nghi do autofill thêm trước đó, không đụng tới cái người dùng tự thêm
  const autoTags = new Set(lastAuto.tagIds);
  const keptTags = prev.tagIds.filter((id) => !autoTags.has(id));
  const addedTags = [...new Set(suggestion.tagIds)].filter((id) => !keptTags.includes(id));

  const autoAmenities = new Set(lastAuto.amenities.map((a) => a.toLowerCase()));
  const keptAmenities = prev.amenities.filter((a) => !autoAmenities.has(a.toLowerCase()));
  const seen = new Set(keptAmenities.map((a) => a.toLowerCase()));
  const addedAmenities = suggestion.amenities.filter((a) => {
    const key = a.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return {
    next: {
      description: writeDescription ? suggestion.description : prev.description,
      tagIds: [...keptTags, ...addedTags],
      amenities: [...keptAmenities, ...addedAmenities],
    },
    applied: { description: writeDescription, tagIds: addedTags, amenities: addedAmenities },
  };
}
