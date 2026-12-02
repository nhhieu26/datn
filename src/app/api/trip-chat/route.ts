import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { after } from "next/server";
import { TRIP_MODEL, tripInstructions } from "@/features/trip-planner/server/prompt";
import { createTripTools } from "@/features/trip-planner/server/tools";
import { auth } from "@/lib/auth";
import { flushTelemetry, reportError, withTrace } from "@/lib/telemetry";
import { vertex } from "@/lib/vertex";

export const maxDuration = 300;

export async function POST(req: Request) {
  const body: { id?: string; messages: UIMessage[]; itinerary?: unknown } = await req.json();
  const tools = createTripTools();
  const session = await auth().catch(() => null);
  const instructions = tripInstructions(typeof body.itinerary === "string" ? body.itinerary.slice(0, 4000) : undefined);
  const messages = await convertToModelMessages(body.messages, { tools, ignoreIncompleteToolCalls: true });

  // sessionId = id lộ trình (useChat dùng id của trip) → mọi lượt chat của một lộ trình chung một session
  const result = withTrace(
    {
      name: "trip-chat",
      sessionId: body.id,
      userId: session?.user?.id,
      tags: ["trip-planner"],
    },
    () =>
      streamText({
        model: vertex(TRIP_MODEL),
        instructions,
        tools,
        // searchWeb → findPlace → arrangeTrip → trả lời
        stopWhen: isStepCount(20),
        messages,
        telemetry: { functionId: "trip-chat" },
        // Lỗi stream (provider, mạng...) bị AI SDK giấu thành "An error occurred" ở client → log đủ chi tiết
        onError: ({ error }) => reportError("trip-chat-error", error),
      }),
  );

  // Chạy sau khi stream kết thúc: gửi span lên Langfuse trước khi function tắt
  after(flushTelemetry);

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
