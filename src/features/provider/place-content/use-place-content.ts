"use client";

import { createElement, useEffect, useRef, useState, type ReactNode } from "react";
import type { PlaceAutofill } from "@/shared/lib/google-place-autofill";
import { suggestPlaceContent } from "./actions";
import { createLatestGuard } from "./latest-guard";
import type { PlaceContentKind, PlaceContentSuggestion } from "./prompt";

type State =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "done"; tags: number; amenities: number }
  | { phase: "error"; message: string };

// Gọi AI gợi ý mô tả/tag/tiện nghi sau khi chọn địa điểm; chỉ áp dụng kết quả của lần gọi mới nhất
export function usePlaceContent(
  kind: PlaceContentKind,
  apply: (suggestion: PlaceContentSuggestion) => void
): { request: (place: PlaceAutofill) => void; status: ReactNode } {
  const [state, setState] = useState<State>({ phase: "idle" });
  const guardRef = useRef(createLatestGuard());
  const applyRef = useRef(apply);
  useEffect(() => {
    applyRef.current = apply;
  });

  const request = (place: PlaceAutofill) => {
    const id = guardRef.current.next();
    setState({ phase: "loading" });
    suggestPlaceContent({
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
        applyRef.current(result.data);
        setState({
          phase: "done",
          tags: result.data.tagIds.length,
          amenities: result.data.amenities.length,
        });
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
    status = createElement(
      "p",
      { className: "text-xs text-muted-foreground-1" },
      "Đang viết mô tả & gợi ý tag bằng AI…"
    );
  } else if (state.phase === "done") {
    const amenityText =
      state.amenities > 0 ? `, ${state.amenities} tiện nghi` : "";
    status = createElement(
      "p",
      { className: "text-xs text-muted-foreground-1" },
      `AI đã gợi ý mô tả, ${state.tags} tag${amenityText}. Kiểm tra lại trước khi lưu.`
    );
  } else if (state.phase === "error") {
    status = createElement(
      "p",
      { className: "text-xs text-amber-600" },
      state.message
    );
  }

  return { request, status };
}
