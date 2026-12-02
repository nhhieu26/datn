"use server";

import { generateText, Output } from "ai";
import { after } from "next/server";
import { providerProfileRepo } from "@/entities/provider-profile";
import { tagRepo } from "@/entities/tag";
import { auth } from "@/lib/auth";
import { flushTelemetry, reportError, withTrace } from "@/lib/telemetry";
import { vertex } from "@/lib/vertex";
import {
  PLACE_CONTENT_INSTRUCTIONS,
  buildPlaceContentPrompt,
  placeContentInputSchema,
  placeContentSchema,
  sanitizeSuggestion,
  type PlaceContentInput,
  type PlaceContentSuggestion,
} from "./prompt";

export type SuggestPlaceContentResult =
  | { ok: true; data: PlaceContentSuggestion }
  | { ok: false; error: string };

const MODEL = "gemini-3-flash-preview";
const TIMEOUT_MS = 15_000;

/** AI gợi ý mô tả, tag, tiện nghi từ dữ liệu Google Maps; chỉ dành cho tài khoản đối tác. */
export async function suggestPlaceContent(rawInput: PlaceContentInput): Promise<SuggestPlaceContentResult> {
  const parsed = placeContentInputSchema.safeParse(rawInput);
  if (!parsed.success) return { ok: false, error: "Dữ liệu địa điểm không hợp lệ." };
  const input = parsed.data;

  const session = await auth();
  if (!session?.user || session.user.role !== "provider") {
    return { ok: false, error: "Chỉ tài khoản đối tác mới dùng được gợi ý AI." };
  }

  const providerProfile = await providerProfileRepo.findApprovedByUserIdAndBusinessType(session.user.id, input.kind);
  if (!providerProfile) {
    return { ok: false, error: "Hồ sơ doanh nghiệp chưa được duyệt nên chưa dùng được gợi ý AI." };
  }

  return withTrace({ name: "place-autofill", userId: session.user.id, tags: ["place-autofill"] }, async () => {
    try {
      const tags = await tagRepo.findAll();
      const { output } = await generateText({
        model: vertex(MODEL),
        instructions: PLACE_CONTENT_INSTRUCTIONS,
        prompt: buildPlaceContentPrompt(
          input,
          tags.map((t) => t.name),
        ),
        output: Output.object({ schema: placeContentSchema }),
        abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        telemetry: { functionId: "place-autofill" },
      });
      return { ok: true as const, data: sanitizeSuggestion(output, tags, input.kind) };
    } catch (e) {
      reportError("place-autofill-error", e);
      return { ok: false as const, error: "AI chưa gợi ý được, bạn tự nhập giúp nhé." };
    } finally {
      after(flushTelemetry);
    }
  });
}
