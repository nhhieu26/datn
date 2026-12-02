import { type InferUITools, tool, type UIDataTypes, type UIMessage } from "ai";
import { z } from "zod";
import { createPlaceFinder } from "@/features/trip-planner/server/find-place";
import type { FindPlaceResult } from "@/features/trip-planner/types";
import { searchTavily } from "@/lib/tavily";
import { showPlaces } from "./show-places";
import { searchTours } from "./tours";

const FIND_LIMIT = 15;
const FIND_LIMIT_MESSAGE = "Đã tra đủ địa điểm. Gọi showPlaces ngay với các placeId đã chọn.";
const MAX_SHOW_CALLS = 3;

const typeOf = (types: string[]) => types[0] ?? "";
const rating = (r: number | null, n: number | null) => (r == null ? "chưa có đánh giá" : `${r} (${n ?? 0})`);

export function createChatTools() {
  const findPlaceOnce = createPlaceFinder(FIND_LIMIT, FIND_LIMIT_MESSAGE);
  let showCalls = 0;

  return {
    // Không có execute: client hiển thị câu hỏi và gửi câu trả lời qua addToolOutput
    askUser: tool({
      description: "Hỏi lại người dùng MỘT câu khi thiếu nơi đến hoặc yêu cầu quá mơ hồ để tìm kiếm.",
      inputSchema: z.object({
        question: z.string(),
        options: z.array(z.string()).min(2).max(4).describe("2-4 câu trả lời gợi ý."),
      }),
      outputSchema: z.string(),
    }),

    // Không có execute: client chuyển người dùng sang trang lập lộ trình
    openTripPlanner: tool({
      description: "Chuyển người dùng sang trang lập lộ trình khi họ muốn lập, xem hoặc sửa lịch trình/lộ trình.",
      inputSchema: z.object({
        request: z
          .string()
          .min(1)
          .describe("Yêu cầu lộ trình đầy đủ, gộp cả thông tin đã nói trước đó (nơi đến, số ngày, sở thích)."),
      }),
      outputSchema: z.string(),
    }),

    searchTours: tool({
      description: "Tìm tour du lịch đang bán trên Roamly.",
      inputSchema: z.object({
        query: z.string().describe("Nhu cầu bằng tiếng Việt, vd: 'đi thuyền ngắm vịnh Lan Hạ'."),
        province: z.string().optional().describe("Tỉnh/thành, vd: Ninh Bình."),
        maxPrice: z.number().positive().optional().describe("Giá tối đa (VND)."),
        days: z.number().int().positive().optional().describe("Số ngày."),
      }),
      execute: (input) => searchTours(input),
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
        "Tìm một địa điểm trên Google Maps, trả DANH SÁCH ứng viên (placeId | tên | địa chỉ | loại | rating). Bạn tự chọn ứng viên khớp nhất (đúng tên, đúng vùng, đúng loại hình, ưu tiên nhiều review); không chọn nếu không cái nào đúng. Có thể truyền tên riêng hoặc cụm nhu cầu chung nếu web ít kết quả.",
      inputSchema: z.object({
        name: z
          .string()
          .min(1)
          .describe("Tên riêng địa điểm (vd: 'Nhà hàng Đức Dê') hoặc cụm nhu cầu (vd: 'nhà hàng dê núi')."),
        destination: z.string().min(1).describe("Nơi đến như người dùng nói, vd: 'Ninh Bình'."),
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

    showPlaces: tool({
      description:
        "Chốt tối đa 5 địa điểm đã chọn từ findPlace để hiển thị thẻ gợi ý và bản đồ, đồng thời trả URL Google Maps thật để chèn vào câu trả lời.",
      inputSchema: z.object({
        items: z
          .array(
            z.object({
              placeId: z.string().min(1).describe("placeId lấy từ kết quả findPlace."),
              kind: z.enum(["hotel", "restaurant", "destination"]),
            }),
          )
          .min(1)
          .max(5),
      }),
      execute: async ({ items }) => {
        if (++showCalls > MAX_SHOW_CALLS)
          return { status: "error" as const, message: "Đã gọi showPlaces quá nhiều lần trong lượt này." };
        try {
          return await showPlaces(items);
        } catch (error) {
          console.error("showPlaces:", error);
          return { status: "error" as const, message: "Không lấy được thông tin địa điểm." };
        }
      },
      toModelOutput: ({ output }) =>
        output.status === "ok"
          ? {
              type: "text",
              value: output.places
                .map(
                  (p) =>
                    `${p.id} | ${p.kind} | ${p.name} | ${p.address} | ${rating(p.rating, p.reviewCount)} | ${p.url}`,
                )
                .join("\n"),
            }
          : { type: "json", value: output },
    }),
  };
}

export type ChatTools = ReturnType<typeof createChatTools>;
export type ChatMessage = UIMessage<never, UIDataTypes, InferUITools<ChatTools>>;
