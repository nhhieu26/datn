import { type InferUITools, tool, type UIDataTypes, type UIMessage } from "ai";
import { z } from "zod";
import { searchTavily } from "@/lib/tavily";
import type { FindPlaceResult, PlaceCandidate, TripPlace } from "../types";
import { buildTrip } from "./build";
import { type Kind, classify } from "./classify";
import { createPlaceFinder } from "./find-place";
import { placeDetails, toTripPlace } from "./maps";

const MAX_ARRANGE_CALLS = 4;

export type SuggestedPlace = TripPlace & { kind: Kind };
const typeOf = (types: string[]) => types[0] ?? "";
const rating = (r: number | null, n: number | null) => (r == null ? "chưa có đánh giá" : `${r} (${n ?? 0})`);

const candidateLines = (cs: PlaceCandidate[]) =>
  cs.map(
    (c) =>
      `${c.placeId} | ${c.name} | ${c.address} | ${typeOf(c.types)} | ${rating(c.rating, c.reviews)}${c.distanceKm == null ? "" : ` | cách ${c.distanceKm} km`}`,
  );

export function createTripTools() {
  const findPlaceOnce = createPlaceFinder();
  let arrangeCalls = 0;
  // Lượt đã hiện thẻ gợi ý = lượt tìm địa điểm → không cho dựng lại lộ trình trong cùng lượt
  let suggested = false;
  return {
    // Không có execute: client hiển thị câu hỏi và gửi câu trả lời qua addToolOutput
    askUser: tool({
      description: "Hỏi lại người dùng MỘT câu khi còn thiếu thông tin (nơi đến, số ngày...).",
      inputSchema: z.object({
        question: z.string(),
        options: z.array(z.string()).min(2).max(4).describe("2-4 câu trả lời gợi ý."),
      }),
      outputSchema: z.string(),
    }),

    searchWeb: tool({
      description:
        "Tìm web (Tavily). Có thể dùng `site:facebook.com ...` để chỉ lấy Facebook. `recentOnly` = chỉ bài trong 1 tháng (không dùng cùng site:facebook.com vì bài Facebook không có ngày đăng).",
      inputSchema: z.object({
        query: z.string().min(1),
        recentOnly: z.boolean().optional(),
      }),
      execute: async ({ query, recentOnly }) => searchTavily(query, { recentOnly }),
      toModelOutput: ({ output }) => ({ type: "json", value: output }),
    }),

    findPlace: tool({
      description:
        "Tìm một địa điểm trên Google Maps theo tên, trả DANH SÁCH ứng viên (placeId | tên | địa chỉ | loại | rating). Bạn tự chọn ứng viên đúng nơi được nhắc trên web (đúng tên, đúng vùng, đúng loại; ưu tiên nhiều review); không chọn nếu không cái nào đúng. `destination` là nơi đến đúng như người dùng nói.",
      inputSchema: z.object({
        name: z.string().min(1).describe("Tên riêng của địa điểm, vd: 'Chùa Côn Sơn'."),
        destination: z.string().min(1).describe("Nơi đến như người dùng nói, vd: 'Hải Dương'."),
      }),
      execute: async ({ name, destination }): Promise<FindPlaceResult> => findPlaceOnce(name, destination),
      toModelOutput: ({ output }) => ({
        type: "text",
        value:
          output.status === "ok"
            ? output.candidates
                .map((c) => `${c.placeId} | ${c.name} | ${c.address} | ${typeOf(c.types)} | ${rating(c.rating, c.reviews)}`)
                .join("\n")
            : output.status === "limit"
              ? `limit: ${output.message}`
              : output.status === "error"
                ? "error: Google Maps lỗi (đã thử lại)"
                : "not_found",
      }),
    }),

    suggestPlaces: tool({
      description:
        "Hiện thẻ gợi ý địa điểm (tham quan, quán ăn, khách sạn) khi người dùng hỏi tìm/gợi ý địa điểm, có hay chưa có lộ trình; người dùng tự bấm thêm vào lộ trình. Dùng placeId từ findPlace. Không dựng lại lộ trình.",
      inputSchema: z.object({
        placeIds: z.array(z.string()).min(1).max(8).describe("placeId từ findPlace."),
        note: z.string().optional().describe("Ghi chú ngắn về lý do gợi ý."),
      }),
      execute: async ({ placeIds }): Promise<{ places: SuggestedPlace[] }> => {
        suggested = true;
        const details = await Promise.all(
          [...new Set(placeIds)].map((id) => placeDetails(id).then((g) => g, () => null)),
        );
        return {
          places: details.flatMap((g) => (g ? [{ ...toTripPlace(g), kind: classify(g) }] : [])),
        };
      },
      toModelOutput: ({ output }) => ({
        type: "text",
        value: `Đã hiện ${output.places.length} thẻ gợi ý: ${output.places.map((p) => p.name).join(", ")}`,
      }),
    }),

    arrangeTrip: tool({
      description:
        "Xếp lộ trình từ placeId các điểm tham quan. Gọi lần 1 KHÔNG có picks: hệ thống trả ứng viên quán ăn/chỗ ở cho từng slot (needs_picks). Gọi lần 2 với đúng tham số cũ + picks (mỗi slot một placeId) để nhận lộ trình hoàn chỉnh.",
      inputSchema: z.object({
        title: z.string().min(1).describe("Tên ngắn, vd: 'Ninh Bình 2 ngày 1 đêm'."),
        days: z.number().int().min(1).max(7),
        destination: z.string().min(1).describe("Nơi đến như người dùng nói."),
        placeIds: z
          .array(z.string())
          .min(1)
          .max(40)
          .describe("placeId từ findPlace, theo thứ tự ưu tiên, nơi được nhắc nhiều nhất trước."),
        picks: z
          .array(z.object({ slot: z.string(), placeId: z.string() }))
          .optional()
          .describe("Lần 2: quán/chỗ ở đã chọn cho từng slot (vd d1-lunch), placeId lấy từ ứng viên needs_picks."),
      }),
      execute: async (input) => {
        if (suggested)
          return { status: "error" as const, message: "Lượt này là gợi ý địa điểm, không dựng lộ trình." };
        if (++arrangeCalls > MAX_ARRANGE_CALLS)
          return { status: "error" as const, message: "Đã gọi arrangeTrip quá nhiều lần trong lượt này." };
        try {
          return await buildTrip({ ...input, finalAttempt: arrangeCalls >= MAX_ARRANGE_CALLS });
        } catch (error) {
          console.error("arrangeTrip:", error);
          return { status: "error" as const, message: "Không dựng được lộ trình, hãy thử lại." };
        }
      },
      // Model chỉ cần ứng viên / tóm tắt, không cần polyline và ảnh
      toModelOutput: ({ output }) => {
        if (output.status === "needs_picks")
          return {
            type: "text",
            value: [
              ...(output.picked != null
                ? [
                    `Đã nhận ${output.picked} lựa chọn hợp lệ. Các slot sau chưa có lựa chọn hợp lệ — chọn lại từ đúng danh sách ứng viên rồi gọi arrangeTrip với TOÀN BỘ picks (cả các slot đã chọn trước).`,
                    "",
                  ]
                : []),
              ...output.slots.flatMap((s) => [`${s.slot} | ${s.label}`, ...candidateLines(s.candidates), ""]),
              ...(output.warnings.length ? [`Cảnh báo: ${output.warnings.join("; ")}`] : []),
            ].join("\n"),
          };
        if (output.status === "ok")
          return {
            type: "json",
            value: {
              status: "ok",
              warnings: output.warnings,
              days: output.itinerary.days.map((d, i) => ({
                day: i + 1,
                stops: d.stops.map((s) => `${s.time} ${s.slot} ${s.place.name}`),
              })),
            },
          };
        return { type: "json", value: output };
      },
    }),
  };
}

export type TripTools = ReturnType<typeof createTripTools>;
export type TripChatMessage = UIMessage<never, UIDataTypes, InferUITools<TripTools>>;
