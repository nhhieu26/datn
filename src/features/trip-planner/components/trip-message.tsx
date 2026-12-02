"use client";

import { CheckCircle2Icon, GlobeIcon, LoaderIcon, TriangleAlertIcon } from "lucide-react";
import Markdown from "react-markdown";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import { MARKDOWN_COMPONENTS } from "@/features/customer/chat/components/chat-message";
import type { TripChatMessage } from "../server/tools";

type Part = TripChatMessage["parts"][number];

function Status({ icon, children }: { icon: "loading" | "done" | "warn" | "web"; children: React.ReactNode }) {
  const Icon = { loading: LoaderIcon, done: CheckCircle2Icon, warn: TriangleAlertIcon, web: GlobeIcon }[icon];
  return (
    <p className="my-1.5 flex items-start gap-1.5 text-xs font-medium text-new-title first:mt-0">
      <Icon className={`mt-0.5 size-3.5 shrink-0 text-new-teal-cta ${icon === "loading" ? "animate-spin" : ""}`} />
      <span>{children}</span>
    </p>
  );
}

/** Dòng trạng thái ngắn cho mỗi lần gọi tool (trừ findPlace: gộp ở FindPlaceStatus). */
function ToolStatus({ part, live }: { part: Part; live: boolean }) {
  if ("state" in part && part.state === "output-error") return null;
  // Message không còn chạy mà tool chưa có kết quả (bị dừng): không quay spinner
  if (!live && (part.type === "tool-searchWeb" || part.type === "tool-arrangeTrip") && part.state !== "output-available")
    return <Status icon="warn">Đã dừng</Status>;

  if (part.type === "tool-searchWeb") {
    const query = part.input?.query ?? "";
    if (part.state !== "output-available") return <Status icon="web">{`Đang tìm trên web: "${query}"...`}</Status>;
    if (part.output.status !== "ok") return null;
    return <Status icon="web">{`Đã đọc ${part.output.results.length} nguồn cho "${query}"`}</Status>;
  }

  if (part.type === "tool-arrangeTrip") {
    if (part.state !== "output-available") {
      const hasPicks = "input" in part && !!part.input && "picks" in part.input && !!part.input.picks?.length;
      return (
        <Status icon="loading">
          {hasPicks ? "Đang hoàn thiện lộ trình..." : "Đang sắp xếp lộ trình, tìm quán ăn và chỗ ở..."}
        </Status>
      );
    }
    const out = part.output;
    if (out.status === "needs_picks") return <Status icon="done">Đã tìm quán ăn và chỗ ở, đang chọn...</Status>;
    if (out.status === "error") return <Status icon="warn">{out.message}</Status>;
    return <Status icon="done">{`Đã tạo lộ trình ${out.itinerary.title}`}</Status>;
  }

  if (part.type === "tool-askUser" && part.state === "output-available") {
    return (
      <div className="my-3 rounded bg-white px-3 py-2 first:mt-0">
        <p className="text-sm font-bold text-new-title">{part.input.question}</p>
        <p className="mt-0.5 text-xs">Bạn đã chọn: {String(part.output)}</p>
      </div>
    );
  }

  return null;
}

/** MỘT dòng trạng thái cho tất cả lần findPlace trong tin nhắn. */
function FindPlaceStatus({ parts, live }: { parts: Part[]; live: boolean }) {
  const calls = parts.filter((p) => p.type === "tool-findPlace" && p.state !== "output-error");
  if (calls.length === 0) return null;
  const finished = calls.filter((p) => p.state === "output-available");
  if (finished.length < calls.length && !live) return <Status icon="warn">Đã dừng</Status>;
  if (finished.length < calls.length)
    return <Status icon="loading">{`Đang định vị địa điểm... (${finished.length}/${calls.length})`}</Status>;
  const ok = finished.filter((p) => p.type === "tool-findPlace" && p.state === "output-available" && p.output.status === "ok").length;
  return <Status icon="done">{`Đã tra ${ok} địa điểm trên Google Maps`}</Status>;
}

/** Tối đa 3 nguồn từ searchWeb của message, ưu tiên khác domain; rỗng nếu text đã chứa link từ searchWeb. */
function pickSources(message: TripChatMessage): { title: string; url: string }[] {
  const results = message.parts.flatMap((p) =>
    p.type === "tool-searchWeb" && p.state === "output-available" && p.output.status === "ok" ? p.output.results : [],
  );
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n");
  if (results.some((r) => r.url && text.includes(r.url))) return [];
  const host = (u: string) => {
    try {
      return new URL(u).hostname;
    } catch {
      return u;
    }
  };
  const valid = results.filter((r) => /^https?:\/\//.test(r.url));
  const seen = new Set<string>();
  const distinct = valid.filter((r) => !seen.has(host(r.url)) && seen.add(host(r.url)));
  return [...distinct, ...valid.filter((r) => !distinct.includes(r))]
    .filter((r, i, a) => a.findIndex((x) => x.url === r.url) === i)
    .slice(0, 3)
    .map((r) => ({ title: r.title || r.url, url: r.url }));
}

function Sources({ message }: { message: TripChatMessage }) {
  const sources = pickSources(message);
  if (!sources.length) return null;
  return (
    <div className="mt-2 rounded bg-white px-3 py-2 text-xs">
      <p className="mb-1 font-semibold text-new-title">Nguồn tham khảo</p>
      <ul className="space-y-0.5">
        {sources.map((s) => (
          <li key={s.url}>
            <a
              className="line-clamp-1 text-new-teal-cta hover:underline"
              href={s.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {s.title}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TripMessage({
  message,
  live = false,
  showSources = false,
}: {
  message: TripChatMessage;
  live?: boolean;
  showSources?: boolean;
}) {
  const isUser = message.role === "user";
  const firstFindPlace = message.parts.findIndex((p) => p.type === "tool-findPlace");

  return (
    <Message align={isUser ? "end" : "start"}>
      <MessageContent className="max-w-full">
        <Bubble align={isUser ? "end" : "start"} variant={isUser ? "default" : "muted"}>
          <BubbleContent
            className={`rounded px-4 py-3 text-sm leading-[1.6] ${
              isUser ? "bg-new-teal-cta text-white" : "bg-new-section-bg text-new-paragraph"
            }`}
          >
            {message.parts.map((part, i) => {
              if (part.type === "text") {
                if (!part.text) return null;
                return isUser ? (
                  <span key={i}>{part.text}</span>
                ) : (
                  <Markdown components={MARKDOWN_COMPONENTS} key={i}>
                    {part.text}
                  </Markdown>
                );
              }
              if (part.type === "tool-findPlace")
                return i === firstFindPlace ? <FindPlaceStatus key={i} live={live} parts={message.parts} /> : null;
              return <ToolStatus key={i} live={live} part={part} />;
            })}
          </BubbleContent>
        </Bubble>
        {showSources && !isUser && !live && <Sources message={message} />}
      </MessageContent>
    </Message>
  );
}
