"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import { ArrowUpIcon, ListIcon, RouteIcon, SparklesIcon, SquareIcon } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { QuestionPanel } from "@/features/customer/chat/components/question-panel";
import { PageBanner } from "@/features/customer/components/page-banner";
import { takePendingPrompt, type Trip, updateTrip } from "../lib/storage";
import { useTrips } from "../lib/use-trips";
import type { TripChatMessage } from "../server/tools";
import type { Itinerary } from "../types";
import { ItineraryList } from "./itinerary-list";
import { TripMap } from "./trip-map";
import { TripMessage } from "./trip-message";

const SUGGESTIONS = [
  "Lộ trình 1 ngày khám phá Ninh Bình, thích hang động và ăn dê núi",
  "2 ngày 1 đêm ở Đà Lạt, thích cà phê view đẹp và chụp ảnh",
  "3 ngày Đà Nẵng – Hội An cho gia đình có trẻ nhỏ",
];

type Part = TripChatMessage["parts"][number];
const NO_WARNINGS: string[] = [];

/** Lần arrangeTrip thành công (status ok) gần nhất trong đoạn chat. */
function latestItinerary(messages: TripChatMessage[]): { itinerary: Itinerary; warnings: string[] } | null {
  for (const m of [...messages].reverse()) {
    for (const p of [...m.parts].reverse()) {
      if (p.type === "tool-arrangeTrip" && p.state === "output-available" && p.output.status === "ok")
        return { itinerary: p.output.itinerary, warnings: p.output.warnings };
    }
  }
  return null;
}

const hasContent = (m: TripChatMessage) =>
  m.parts.some((p) => {
    if (p.type === "step-start" || p.type === "reasoning") return false;
    if (p.type === "text") return Boolean(p.text);
    if (p.type === "tool-searchWeb")
      return p.state !== "output-error" && !(p.state === "output-available" && p.output.status === "error");
    return true;
  });

/** Message cuối có arrangeTrip thành công (nơi hiện khối "Nguồn tham khảo"). */
const sourcesMessageId = (messages: TripChatMessage[]) =>
  messages.findLast((m) => m.parts.some((p) => p.type === "tool-arrangeTrip" && p.state === "output-available" && p.output.status === "ok"))
    ?.id;

export function TripPlannerPage({ id }: { id: string }) {
  // localStorage chỉ có ở trình duyệt: undefined = đang đọc, null = không có
  const trips = useTrips();
  const trip = trips === undefined ? undefined : (trips[id] ?? null);

  return (
    <div className="font-[family-name:var(--font-dm-sans)] text-new-paragraph">
      <PageBanner
        items={[{ label: "Trang chủ", href: "/" }, { label: "Lộ trình", href: "/trip-planner" }, { label: "Lập lộ trình" }]}
        title="Lập lộ trình"
      />
      <section className="page-x py-10">
        {trip === undefined ? (
          <div className="h-[740px] animate-pulse rounded-md bg-new-section-bg" />
        ) : trip === null ? (
          <div className="rounded-md bg-new-section-bg p-10 text-center">
            <p className="text-lg font-semibold text-new-title">Không tìm thấy lộ trình này trên trình duyệt.</p>
            <Link className="mt-3 inline-block font-semibold text-new-teal-cta hover:underline" href="/trip-planner">
              Về danh sách lộ trình
            </Link>
          </div>
        ) : (
          <TripWorkspace initialTrip={trip} key={trip.id} />
        )}
      </section>
    </div>
  );
}

function TripWorkspace({ initialTrip }: { initialTrip: Trip }) {
  const [trip] = useState(initialTrip);
  const [input, setInput] = useState("");
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [transport] = useState(() => new DefaultChatTransport({ api: "/api/trip-chat" }));

  const { messages, sendMessage, status, stop, error, regenerate, addToolOutput } = useChat<TripChatMessage>({
    id: initialTrip.id,
    messages: initialTrip.messages,
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });

  const isBusy = status === "submitted" || status === "streaming";
  const lastMessage = messages.at(-1);
  const sourcesId = sourcesMessageId(messages);

  const latest = useMemo(() => latestItinerary(messages), [messages]);
  const itinerary = latest?.itinerary ?? trip.itinerary;
  const warnings = latest?.warnings ?? trip.warnings ?? NO_WARNINGS;

  // Lưu vào localStorage khi AI trả lời xong hoặc lộ trình thay đổi
  useEffect(() => {
    if (isBusy) return;
    updateTrip({ ...trip, title: itinerary?.title ?? trip.title, itinerary, warnings, messages });
  }, [isBusy, trip, itinerary, warnings, messages]);

  // Câu hỏi chuyển từ /chat → tự gửi một lần.
  // Hoãn sang tick sau: StrictMode giả lập unmount sẽ gọi chat.stop() và hủy mất lượt gửi đầu tiên
  useEffect(() => {
    const timer = setTimeout(() => {
      const prompt = takePendingPrompt(initialTrip.id);
      if (prompt) sendMessage({ text: prompt });
    }, 0);
    return () => clearTimeout(timer);
  }, [initialTrip.id, sendMessage]);

  const pendingQuestion = lastMessage?.parts.find((p) => p.type === "tool-askUser" && p.state === "input-available") as
    | Extract<Part, { type: "tool-askUser" }>
    | undefined;

  const showTyping = isBusy && (!lastMessage || lastMessage.role === "user" || !hasContent(lastMessage));

  function send(text: string) {
    if (!text.trim() || isBusy) return;
    sendMessage({ text: text.trim() });
    setInput("");
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  return (
    <div className="flex flex-col gap-[30px] lg:flex-row lg:items-start">
      {/* Cột trái: bản đồ + lộ trình */}
      <div className="flex min-w-0 flex-col gap-4 rounded-md bg-new-section-bg p-6 lg:h-[740px] lg:flex-1">
        <div className="flex items-center gap-2">
          <RouteIcon className="size-5 text-new-teal-cta" />
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-new-title">
            {itinerary?.title ?? "Lộ trình của bạn"}
          </h2>
          <Link className="flex items-center gap-1 text-sm font-medium text-new-teal-cta hover:underline" href="/trip-planner">
            <ListIcon className="size-4" /> Lộ trình đã lưu
          </Link>
        </div>
        <div className="h-[300px] shrink-0 lg:h-[42%]">
          <TripMap activeKey={activeKey} itinerary={itinerary} onSelect={setActiveKey} selectedDay={selectedDay} />
        </div>
        <div className="min-h-[320px] flex-1 lg:min-h-0">
          {itinerary ? (
            <ItineraryList
              activeKey={activeKey}
              itinerary={itinerary}
              onActivate={setActiveKey}
              onSelectDay={(d) => {
                setSelectedDay(d);
                setActiveKey(null);
              }}
              selectedDay={selectedDay !== null && selectedDay < itinerary.days.length ? selectedDay : null}
              warnings={warnings}
            />
          ) : (
            <div className="flex h-full flex-col justify-center rounded bg-white p-6 text-sm">
              <p className="font-semibold text-new-title">Chưa có lộ trình</p>
              <p className="mt-1">
                Hãy cho Roamly AI biết bạn muốn đi đâu, bao nhiêu ngày và sở thích. AI sẽ tìm điểm tham quan, quán ăn và chỗ
                ở trên Google Maps rồi sắp xếp theo quãng đường thực tế.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Khung chat */}
      <div className="flex h-[740px] max-h-[calc(100dvh-6rem)] min-h-[540px] w-full flex-col rounded-md bg-new-section-bg p-6 lg:w-[480px] lg:shrink-0 xl:w-[520px]">
        <div className="mb-4 flex items-center gap-2">
          <SparklesIcon className="size-5 text-new-teal-cta" />
          <h1 className="text-lg font-semibold text-new-title">Lập lộ trình cùng Roamly AI</h1>
        </div>

        <div className="relative min-h-0 flex-1 rounded bg-white p-4">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <p className="text-base font-medium text-new-title">Bạn muốn đi đâu, trong bao lâu?</p>
              <p className="max-w-xs text-sm">Mô tả chuyến đi, Roamly AI sẽ lập lộ trình cho bạn.</p>
              <div className="mt-2 grid w-full max-w-sm gap-2">
                {SUGGESTIONS.map((text) => (
                  <button
                    className="rounded bg-new-section-bg px-4 py-2.5 text-left text-sm text-new-title transition-colors hover:text-new-teal-cta"
                    key={text}
                    onClick={() => send(text)}
                    type="button"
                  >
                    {text}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <MessageScrollerProvider autoScroll>
              <MessageScroller className="-m-1">
                <MessageScrollerViewport>
                  <MessageScrollerContent aria-busy={isBusy} className="gap-3 p-1">
                    {messages.map((message) =>
                      message.role === "assistant" && !hasContent(message) ? null : (
                        <MessageScrollerItem
                          key={message.id}
                          messageId={message.id}
                          scrollAnchor={message.role === "user" || undefined}
                        >
                          <TripMessage live={isBusy && message.id === lastMessage?.id} message={message} showSources={message.id === sourcesId} />
                        </MessageScrollerItem>
                      ),
                    )}
                    {showTyping && (
                      <MessageScrollerItem messageId="typing">
                        <TypingBubble />
                      </MessageScrollerItem>
                    )}
                  </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
              </MessageScroller>
            </MessageScrollerProvider>
          )}
        </div>

        {error && (
          <div
            className="mt-4 flex items-center justify-between gap-3 rounded bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            role="alert"
          >
            <span>Đã có lỗi xảy ra. Vui lòng thử lại.</span>
            <button className="font-bold underline" onClick={() => regenerate()} type="button">
              Thử lại
            </button>
          </div>
        )}

        <div className="mt-4">
          {pendingQuestion ? (
            <QuestionPanel
              key={pendingQuestion.toolCallId}
              onAnswer={(answer) => addToolOutput({ tool: "askUser", toolCallId: pendingQuestion.toolCallId, output: answer })}
              options={(pendingQuestion.input?.options ?? []).filter((o): o is string => o != null)}
              question={pendingQuestion.input?.question}
            />
          ) : (
            <form className="flex items-end gap-2.5" onSubmit={handleSubmit}>
              <textarea
                aria-label="Nhập yêu cầu lộ trình"
                className="max-h-40 min-h-[49px] w-full resize-none rounded border border-new-input-border bg-white px-3.5 py-3 text-base text-new-title placeholder:text-new-placeholder focus:border-new-teal focus:outline-none focus:ring-1 focus:ring-new-teal"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) handleSubmit(e);
                }}
                placeholder={itinerary ? "Ví dụ: Thêm một điểm tham quan..." : "Ví dụ: 2 ngày ở Ninh Bình, thích leo núi..."}
                rows={1}
                value={input}
              />
              {isBusy ? (
                <button
                  aria-label="Dừng trả lời"
                  className="flex size-[49px] shrink-0 items-center justify-center rounded bg-red-500 text-white hover:bg-red-600"
                  onClick={() => stop()}
                  type="button"
                >
                  <SquareIcon className="size-4 fill-current" />
                </button>
              ) : (
                <button
                  aria-label="Gửi tin nhắn"
                  className="flex size-[49px] shrink-0 items-center justify-center rounded bg-new-teal-cta text-white hover:bg-new-teal-hover disabled:opacity-50"
                  disabled={!input.trim()}
                  type="submit"
                >
                  <ArrowUpIcon className="size-5" />
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

function TypingBubble() {
  return (
    <Message align="start">
      <MessageContent>
        <Bubble align="start" variant="muted">
          <BubbleContent className="rounded bg-new-section-bg px-4 py-3 text-sm">
            <div aria-label="Roamly AI đang trả lời" className="flex items-center gap-2.5" role="status">
              <span className="flex gap-1">
                {[0, 150, 300].map((delay) => (
                  <span
                    className="size-1.5 animate-bounce rounded-full bg-new-teal-cta"
                    key={delay}
                    style={{ animationDelay: `${delay}ms` }}
                  />
                ))}
              </span>
              <span className="text-xs font-medium text-new-title">Đang lập lộ trình...</span>
            </div>
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}
