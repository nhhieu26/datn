"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import {
  ArrowUpIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  SparklesIcon,
  SquareIcon,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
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
import { canRemove, hasPlace, migrateTrip, pendingItinerary } from "../lib/edit-client";
import { summarizeItinerary } from "../lib/format";
import { takePendingPrompt, type Trip, updateTrip } from "../lib/storage";
import { useItineraryEditor } from "../lib/use-itinerary-editor";
import { useTrips } from "../lib/use-trips";
import type { TripChatMessage } from "../server/tools";
import type { Itinerary } from "../types";
import { ItineraryTimeline } from "./itinerary-timeline";
import { TripMap } from "./trip-map";
import { TripMessage } from "./trip-message";

const SUGGESTIONS = [
  "Lộ trình 1 ngày khám phá Ninh Bình, thích hang động và ăn dê núi",
  "2 ngày 1 đêm ở Đà Lạt, thích cà phê view đẹp và chụp ảnh",
  "3 ngày Đà Nẵng – Hội An cho gia đình có trẻ nhỏ",
];

type Tab = "itinerary" | "map" | "chat";
const TABS: { id: Tab; label: string }[] = [
  { id: "itinerary", label: "Lộ trình" },
  { id: "map", label: "Bản đồ" },
  { id: "chat", label: "Chat" },
];

type Part = TripChatMessage["parts"][number];

const hasContent = (m: TripChatMessage) =>
  m.parts.some((p) => {
    if (p.type === "step-start" || p.type === "reasoning") return false;
    if (p.type === "text") return Boolean(p.text);
    if (p.type === "tool-askUser") return p.state === "output-available";
    if (p.type === "tool-searchWeb")
      return p.state !== "output-error" && !(p.state === "output-available" && p.output.status === "error");
    if ("state" in p && p.state === "output-error") return false;
    return true;
  });

/** Message cuối có arrangeTrip thành công (nơi hiện khối "Nguồn tham khảo"). */
const sourcesMessageId = (messages: TripChatMessage[]) =>
  messages.findLast((m) => m.parts.some((p) => p.type === "tool-arrangeTrip" && p.state === "output-available" && p.output.status === "ok"))
    ?.id;

function createTransport(getItinerary: () => Itinerary | null) {
  return new DefaultChatTransport<TripChatMessage>({
    api: "/api/trip-chat",
    prepareSendMessagesRequest: ({ id, messages, body, trigger, messageId }) => ({
      body: {
        ...body,
        id,
        messages,
        trigger,
        messageId,
        itinerary: getItinerary() ? summarizeItinerary(getItinerary() as Itinerary) : undefined,
      },
    }),
  });
}

/** Nút dính mép bản đồ để thu/mở cột bên cạnh (chỉ desktop; mobile dùng thanh tab). */
function PanelToggle({
  side,
  open,
  label,
  onClick,
}: {
  side: "left" | "right";
  open: boolean;
  label: string;
  onClick: () => void;
}) {
  const Icon =
    side === "left" ? (open ? PanelLeftCloseIcon : PanelLeftOpenIcon) : open ? PanelRightCloseIcon : PanelRightOpenIcon;
  return (
    <button
      aria-expanded={open}
      aria-label={label}
      className={`absolute top-1/2 z-20 hidden h-14 w-6 -translate-y-1/2 items-center justify-center border border-new-chip bg-white text-new-title shadow-md transition-colors hover:text-new-teal-cta lg:flex ${
        side === "left" ? "left-0 rounded-r-md border-l-0" : "right-0 rounded-l-md border-r-0"
      }`}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon className="size-4" />
    </button>
  );
}

export function TripPlannerPage({ id }: { id: string }) {
  // localStorage chỉ có ở trình duyệt: undefined = đang đọc, null = không có
  const trips = useTrips();
  const trip = trips === undefined ? undefined : (trips[id] ?? null);

  return (
    <div className="font-[family-name:var(--font-dm-sans)] text-new-paragraph">
      {trip === undefined ? (
        <div className="h-[calc(100dvh-5rem)] animate-pulse bg-new-section-bg" />
      ) : trip === null ? (
        <section className="page-x py-10">
          <div className="rounded-md bg-new-section-bg p-10 text-center">
            <p className="text-lg font-semibold text-new-title">Không tìm thấy lộ trình này trên trình duyệt.</p>
            <Link className="mt-3 inline-block font-semibold text-new-teal-cta hover:underline" href="/trip-planner">
              Về danh sách lộ trình
            </Link>
          </div>
        </section>
      ) : (
        <TripWorkspace initialTrip={trip} key={trip.id} />
      )}
    </div>
  );
}

function TripWorkspace({ initialTrip }: { initialTrip: Trip }) {
  const [trip] = useState(() => migrateTrip(initialTrip));
  // Lộ trình là dữ liệu riêng (không suy ra từ chat) để sửa tay không bị lượt chat ghi đè
  const [itinerary, setItinerary] = useState<Itinerary | null>(trip.itinerary);
  const [warnings, setWarnings] = useState<string[]>(trip.warnings ?? []);
  const [appliedCallId, setAppliedCallId] = useState<string | null>(trip.appliedCallId);
  const [input, setInput] = useState("");
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  // Tab hiển thị trên mobile (<lg)
  const [tab, setTab] = useState<Tab>(initialTrip.itinerary ? "itinerary" : "chat");
  // Tăng mỗi lần cần focus ô tìm kiếm trên bản đồ
  const [focusSearchSignal, setFocusSearchSignal] = useState(0);
  // Địa điểm cần mở chi tiết trên bản đồ (bấm thẻ gợi ý trong chat)
  const [mapPlace, setMapPlace] = useState<{ placeId: string } | null>(null);
  // Desktop (lg+): thu gọn cột lộ trình / khung chat để bản đồ rộng hơn
  const [showTimeline, setShowTimeline] = useState(true);
  const [showChat, setShowChat] = useState(true);
  // Ref để mỗi request chat luôn mang bản tóm tắt lộ trình mới nhất
  const itineraryRef = useRef(itinerary);
  useEffect(() => {
    itineraryRef.current = itinerary;
  }, [itinerary]);
  // Getter chỉ chạy lúc gửi request (không phải lúc render) nên đọc ref ở đây là an toàn
  // eslint-disable-next-line react-hooks/refs
  const [transport] = useState(() => createTransport(() => itineraryRef.current));

  const { messages, sendMessage, status, stop, error, regenerate, addToolOutput } = useChat<TripChatMessage>({
    id: initialTrip.id,
    messages: initialTrip.messages,
    transport,
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
  });

  const isBusy = status === "submitted" || status === "streaming";
  const lastMessage = messages.at(-1);
  const sourcesId = sourcesMessageId(messages);

  // arrangeTrip mới (callId khác bản đã áp) thay lộ trình, kể cả khi người dùng đã sửa tay
  // (đặt state ngay lúc render: cách React khuyến nghị để điều chỉnh state theo props/dữ liệu khác)
  const next = pendingItinerary(messages, appliedCallId);
  if (next) {
    setItinerary(next.itinerary);
    setWarnings(next.warnings);
    setAppliedCallId(next.callId);
    // Lộ trình mới: chỉ số điểm dừng/ngày đang chọn không còn đúng
    setActiveKey(null);
    setSelectedDay(null);
  }

  const handleEdit = useCallback((it: Itinerary, w: string[]) => {
    setItinerary(it);
    setWarnings(w);
    // Chỉ số điểm dừng có thể đã lệch sau khi sửa → bỏ chọn
    setActiveKey(null);
  }, []);
  const editor = useItineraryEditor({ itinerary, warnings, onChange: handleEdit });

  const canRemoveActive = (() => {
    if (!itinerary || !activeKey) return false;
    const [di, si] = activeKey.split("-").map(Number);
    return canRemove(itinerary, di, si);
  })();

  // Lần đầu có lộ trình → chuyển sang tab "Lộ trình" (mobile)
  const hadItinerary = useRef(Boolean(itinerary));
  useEffect(() => {
    if (itinerary && !hadItinerary.current) setTab("itinerary");
    hadItinerary.current = Boolean(itinerary);
  }, [itinerary]);

  // Lộ trình lưu ngay khi đổi (kể cả lúc AI đang trả lời, để sửa tay không mất khi đóng tab); tin nhắn chờ AI trả lời xong
  // Không phụ thuộc `messages` khi đang stream: tránh ghi lại toàn bộ localStorage ở mỗi chunk
  const savedMessages = useRef(trip.messages);
  const settledMessages = isBusy ? null : messages;
  useEffect(() => {
    if (settledMessages) savedMessages.current = settledMessages;
    updateTrip({ ...trip, title: itinerary?.title ?? trip.title, itinerary, warnings, appliedCallId, messages: savedMessages.current });
  }, [trip, itinerary, warnings, appliedCallId, settledMessages]);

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

  function showOnMap(placeId: string) {
    // Chi tiết điểm dừng được ưu tiên hơn kết quả tìm kiếm → bỏ chọn điểm dừng trước
    setActiveKey(null);
    setMapPlace({ placeId });
    setTab("map");
  }

  function send(text: string) {
    if (!text.trim() || isBusy) return;
    sendMessage({ text: text.trim() });
    setInput("");
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    send(input);
  }

  const title = itinerary?.title ?? trip.title;

  return (
    <>
      <PageBanner
        items={[{ label: "Trang chủ", href: "/" }, { label: "Lộ trình", href: "/trip-planner" }, { label: title }]}
        title={title}
      />
      {/* Khung làm việc vẫn cao đúng một màn hình (trừ header): cuộn qua banner là bản đồ + chat vừa khít */}
      <div className="flex h-[calc(100dvh-5rem)] flex-col overflow-hidden">
        {/* Thanh tab (mobile) */}
        <div className="flex shrink-0 border-b border-new-chip bg-white lg:hidden" role="tablist">
          {TABS.map((t) => (
            <button
              aria-selected={tab === t.id}
              className={`flex-1 border-b-2 py-2.5 text-sm font-semibold transition-colors ${
                tab === t.id ? "border-new-teal-cta text-new-teal-cta" : "border-transparent text-new-title"
              }`}
              key={t.id}
              onClick={() => setTab(t.id)}
              role="tab"
              type="button"
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative min-h-0 flex-1 lg:flex">
          {/* Cột trái: lộ trình dạng timeline */}
          <div
            className={`absolute inset-0 min-w-0 bg-white lg:static lg:inset-auto lg:visible lg:w-[360px] lg:shrink-0 lg:border-r lg:border-new-chip ${
              tab === "itinerary" ? "" : "invisible"
            } ${showTimeline ? "" : "lg:hidden"}`}
          >
            <ItineraryTimeline
              activeKey={activeKey}
              editor={editor}
              itinerary={itinerary}
              onFillGap={() => {
                setTab("map");
                setFocusSearchSignal((n) => n + 1);
              }}
              onActivate={(key) => {
                setActiveKey(key);
                if (key) setTab("map");
              }}
              onSelectDay={(d) => {
                setSelectedDay(d);
                setActiveKey(null);
              }}
              selectedDay={itinerary && selectedDay !== null && selectedDay < itinerary.days.length ? selectedDay : null}
              warnings={warnings}
            />
          </div>

          {/* Cột giữa: bản đồ + tìm kiếm */}
          <div
            className={`absolute inset-0 min-w-0 lg:relative lg:inset-auto lg:visible lg:flex-1 ${tab === "map" ? "" : "invisible"}`}
          >
            <PanelToggle
              label={showTimeline ? "Thu gọn lộ trình" : "Mở lộ trình"}
              onClick={() => setShowTimeline((v) => !v)}
              open={showTimeline}
              side="left"
            />
            <PanelToggle
              label={showChat ? "Thu gọn khung chat" : "Mở khung chat"}
              onClick={() => setShowChat((v) => !v)}
              open={showChat}
              side="right"
            />
            <TripMap
              activeKey={activeKey}
              busy={editor.busy}
              canRemoveActive={canRemoveActive}
              focusSearchSignal={focusSearchSignal}
              itinerary={itinerary}
              onAdd={editor.add}
              onRemove={editor.remove}
              onSelect={setActiveKey}
              selectedDay={selectedDay}
              showPlace={mapPlace}
            />
          </div>

          {/* Cột phải: khung chat */}
          <div
            className={`absolute inset-0 flex min-w-0 flex-col bg-white p-4 lg:static lg:inset-auto lg:visible lg:w-[420px] lg:shrink-0 lg:border-l lg:border-new-chip ${
              tab === "chat" ? "" : "invisible"
            } ${showChat ? "" : "lg:hidden"}`}
          >
            <div className="mb-3 flex shrink-0 items-center gap-2">
              <SparklesIcon className="size-5 text-new-teal-cta" />
              <h1 className="text-lg font-semibold text-new-title">Lập lộ trình cùng Roamly AI</h1>
            </div>

          <div className="relative min-h-0 flex-1">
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
                            <TripMessage
                              busy={editor.busy}
                              isAdded={(placeId) => hasPlace(itinerary, placeId)}
                              live={isBusy && message.id === lastMessage?.id}
                              message={message}
                              onAdd={itinerary ? editor.add : undefined}
                              onShow={showOnMap}
                              showSources={message.id === sourcesId}
                            />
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
      </div>
    </>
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
