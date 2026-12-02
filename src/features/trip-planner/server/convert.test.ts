import { expect, test } from "bun:test";
import { convertToModelMessages, type UIMessage } from "ai";
import { createTripTools } from "./tools";

test("tool call dở dang (bị Stop) không làm convertToModelMessages throw", async () => {
  const messages: UIMessage[] = [
    { id: "1", role: "user", parts: [{ type: "text", text: "đi Hải Dương" }] },
    {
      id: "2",
      role: "assistant",
      parts: [{ type: "tool-searchWeb", toolCallId: "c1", state: "input-available", input: { query: "x" } }],
    },
    { id: "3", role: "user", parts: [{ type: "text", text: "tiếp" }] },
  ];
  const tools = createTripTools();
  const out = await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true });
  // Tool call chưa có kết quả bị bỏ, nếu không provider báo thiếu tool result ở lượt sau
  expect(JSON.stringify(out)).not.toContain("tool-call");
});
