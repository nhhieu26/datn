import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { after } from "next/server";
import { CHAT_MODEL, chatInstructions } from "@/features/customer/chat/lib/prompt";
import { createChatTools } from "@/features/customer/chat/lib/tools";
import { auth } from "@/lib/auth";
import { flushTelemetry, reportError, withTrace } from "@/lib/telemetry";
import { vertex } from "@/lib/vertex";

export const maxDuration = 180;

export async function POST(req: Request) {
  const { id, messages }: { id?: string; messages: UIMessage[] } = await req.json();
  const tools = createChatTools();
  const session = await auth().catch(() => null);
  const instructions = chatInstructions();
  const modelMessages = await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true });

  const result = withTrace({ name: "chat", sessionId: id, userId: session?.user?.id, tags: ["chat"] }, () =>
    streamText({
      model: vertex(CHAT_MODEL),
      instructions,
      tools,
      // askUser / searchWeb → findPlace → showPlaces → trả lời
      stopWhen: isStepCount(10),
      messages: modelMessages,
      telemetry: { functionId: "chat" },
      onError: ({ error }) => reportError("chat-error", error),
    }),
  );

  // Chạy sau khi stream kết thúc: gửi span lên Langfuse trước khi function tắt
  after(flushTelemetry);

  return createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream }) });
}
