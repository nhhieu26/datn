import { type InferUITools, tool, type UIDataTypes, type UIMessage } from "ai";
import { z } from "zod";
import { lookupPlace } from "@/features/customer/chat/lib/places";
import { searchTavily } from "@/lib/tavily";
import { buildTrip } from "./build";

export function createTripTools() {
  return {
    // Không có execute: client hiển thị câu hỏi và gửi câu trả lời qua addToolOutput
    askUser: tool({
      description: "Hỏi lại người dùng MỘT câu khi còn thiếu thông tin để lập lộ trình.",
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
      // Kết quả đã gọn (content cắt 300 ký tự) nên giữ nguyên
      toModelOutput: ({ output }) => ({ type: "json", value: output }),
    }),

    findPlace: tool({
      description:
        "Tra một địa điểm cụ thể trên Google Maps theo tên. Trả placeId để dùng trong arrangeTrip.",
      inputSchema: z.object({
        name: z.string().min(1).describe("Tên riêng của địa điểm, vd: 'Chùa Côn Sơn'."),
        location: z
          .string()
          .min(1)
          .describe("Địa danh đúng như người dùng nói, kèm tỉnh nếu họ có nêu, vd: 'Chí Linh, Hải Dương'."),
        kind: z.enum(["hotel", "restaurant", "destination"]),
      }),
      execute: async ({ name, location, kind }) => {
        try {
          const r = await lookupPlace(kind, name, location);
          if (r.status !== "ok") return r;
          const { place } = r;
          return {
            status: "ok" as const,
            placeId: place.id,
            name: place.name,
            address: place.address,
            lat: place.lat,
            lng: place.lng,
          };
        } catch (error) {
          console.error("findPlace:", error);
          return { status: "error" as const, message: "Không tra được địa điểm, hãy thử lại." };
        }
      },
    }),

    arrangeTrip: tool({
      description:
        "Xếp lộ trình từ danh sách placeId: hệ thống tự chia ngày, xếp giờ, thứ tự và tính quãng đường thực tế.",
      inputSchema: z.object({
        title: z.string().min(1).describe("Tên ngắn, vd: 'Ninh Bình 2 ngày 1 đêm'."),
        days: z.number().int().min(1).max(7),
        placeIds: z
          .array(z.string())
          .min(1)
          .max(50)
          .describe("placeId từ findPlace, theo thứ tự ưu tiên, nơi được nhắc nhiều nhất trước."),
      }),
      execute: async (input) => {
        try {
          return await buildTrip(input);
        } catch (error) {
          console.error("arrangeTrip:", error);
          return { status: "error" as const, message: "Không dựng được lộ trình, hãy thử lại." };
        }
      },
      // Model chỉ cần biết kết quả, không cần polyline/ảnh
      toModelOutput: ({ output }) => ({
        type: "json",
        value:
          output.status === "ok"
            ? {
                status: "ok",
                warnings: output.warnings,
                days: output.itinerary.days.map((d, i) => ({
                  day: i + 1,
                  stops: d.stops.map((s) => `${s.time} ${s.slot} ${s.place.name}`),
                  totalKm: Math.round(d.legs.reduce((sum, l) => sum + (l?.distanceM ?? 0), 0) / 100) / 10,
                })),
              }
            : output,
      }),
    }),
  };
}

export type TripTools = ReturnType<typeof createTripTools>;
export type TripChatMessage = UIMessage<never, UIDataTypes, InferUITools<TripTools>>;
