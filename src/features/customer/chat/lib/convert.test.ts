import { expect, test } from "bun:test";
import { convertToModelMessages, type UIMessage } from "ai";
import { createChatTools } from "./tools";

test("tool call dở dang (bị Stop) không làm convertToModelMessages throw", async () => {
  const messages: UIMessage[] = [
    { id: "1", role: "user", parts: [{ type: "text", text: "quán ăn ngon ở Hội An" }] },
    {
      id: "2",
      role: "assistant",
      parts: [{ type: "tool-searchWeb", toolCallId: "c1", state: "input-available", input: { query: "x" } }],
    },
    { id: "3", role: "user", parts: [{ type: "text", text: "tiếp" }] },
  ];
  const tools = createChatTools();
  const out = await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true });
  expect(JSON.stringify(out)).not.toContain("tool-call");
});
