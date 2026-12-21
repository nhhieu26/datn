"use client";

import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import type { PlaceAutofill } from "@/shared/lib/google-place-autofill";
import { suggestPlaceContent } from "./actions";
import { createLatestGuard } from "./latest-guard";
import type { AppliedSummary, LastAutofill } from "./merge";
import type { PlaceContentKind, PlaceContentSuggestion } from "./prompt";

type State =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "done"; applied: AppliedSummary }
  | { phase: "error"; message: string };

// Gọi AI gợi ý mô tả/tag/tiện nghi sau khi chọn địa điểm; chỉ áp dụng kết quả của lần gọi mới nhất.
// `apply` gộp gợi ý vào form (xem mergeSuggestion) và trả về những gì thực sự đã áp dụng.
export function usePlaceContent(
  kind: PlaceContentKind,
  apply: (suggestion: PlaceContentSuggestion, lastAuto: LastAutofill) => AppliedSummary
): {
  /** Resolve khi AI xong (thành công hoặc lỗi); không bao giờ reject */
  request: (place: PlaceAutofill) => Promise<void>;
  /** Hủy kết quả AI đang chờ (gọi ngay khi bắt đầu chọn địa điểm mới) */
  cancel: () => void;
  /** Những gì autofill đã ghi vào form lần gần nhất (form cập nhật phần mô tả của Google) */
  lastAutoRef: { current: LastAutofill };
  status: ReactNode;
} {
  const [state, setState] = useState<State>({ phase: "idle" });
  const guardRef = useRef(createLatestGuard());
  const lastAutoRef = useRef<LastAutofill>({ description: null, tagIds: [], amenities: [] });
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  const cancel = () => {
    guardRef.current.next();
    setState({ phase: "idle" });
  };

  const request = (place: PlaceAutofill): Promise<void> => {
    const id = guardRef.current.next();
    setState({ phase: "loading" });
    return suggestPlaceContent({
      kind,
      name: place.name,
      address: place.address,
      rating: place.rating,
      userRatingCount: place.userRatingCount,
      description: place.description,
      facts: place.facts,
    })
      .then((result) => {
        if (!guardRef.current.isLatest(id)) return;
        if (!result.ok) {
          setState({ phase: "error", message: result.error });
          return;
        }
        const applied = applyRef.current(result.data, lastAutoRef.current);
        lastAutoRef.current = {
          description: applied.description ? result.data.description : lastAutoRef.current.description,
          tagIds: applied.tagIds,
          amenities: applied.amenities,
        };
        setState({ phase: "done", applied });
      })
      .catch(() => {
        if (!guardRef.current.isLatest(id)) return;
        setState({
          phase: "error",
          message: "Không thể gợi ý nội dung bằng AI lúc này.",
        });
      });
  };

  let status: ReactNode = null;
  if (state.phase === "loading") {
    status = createElement("span", null, "Đang viết mô tả & gợi ý tag bằng AI…");
  } else if (state.phase === "done") {
    const { applied } = state;
    if (!applied.description && applied.tagIds.length === 0 && applied.amenities.length === 0) {
      status = createElement("span", null, "AI không có gợi ý mới (giữ nội dung bạn đã nhập).");
    } else {
      const parts = [
        applied.description ? "mô tả" : null,
        `${applied.tagIds.length} tag`,
        applied.amenities.length > 0 ? `${applied.amenities.length} tiện nghi` : null,
      ].filter(Boolean);
      status = createElement(
        "span",
        null,
        `AI đã gợi ý ${parts.join(", ")}. Kiểm tra lại trước khi lưu.`
      );
    }
  } else if (state.phase === "error") {
    status = createElement("span", { className: "text-amber-600" }, state.message);
  }

  return { request, cancel, lastAutoRef, status };
}
