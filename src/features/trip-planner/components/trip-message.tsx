"use client";

import { CheckCircle2Icon, GlobeIcon, LoaderIcon, MapPinIcon, TriangleAlertIcon } from "lucide-react";
import Markdown from "react-markdown";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import { MARKDOWN_COMPONENTS } from "@/features/customer/chat/components/chat-message";
import type { TripChatMessage } from "@/features/trip-planner/lib/tools";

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

/** Dòng trạng thái ngắn cho mỗi lần gọi tool (đang tìm, đã định vị, đã cập nhật lộ trình...). */
function ToolStatus({ part }: { part: Part }) {
  if ("state" in part && part.state === "output-error") return null;

  if (part.type === "tool-searchWeb") {
    const query = part.input?.query ?? "";
    if (part.state !== "output-available") return <Status icon="web">{`Đang tìm trên web: "${query}"...`}</Status>;
    const out = part.output;
    if (out.status !== "ok") return null;
    return (
      <Status icon="web">{`Tìm thấy ${out.results.length} kết quả cho "${query}"`}</Status>
    );
  }

  if (part.type === "tool-arrangeTrip") {
    if (part.state !== "output-available") return <Status icon="loading">Đang sắp xếp lộ trình và tính quãng đường...</Status>;
    const out = part.output;
    if (out.status !== "ok") return null;
    return (
      <Status icon="done">
        Đã cập nhật lộ trình <MapPinIcon className="inline size-3 text-new-teal-cta" /> {out.itinerary.title}
      </Status>
    );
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
function FindPlaceStatus({ parts }: { parts: Part[] }) {
  const calls = parts.filter((p) => p.type === "tool-findPlace" && p.state !== "output-error");
  if (calls.length === 0) return null;
  const finished = calls.filter((p) => p.state === "output-available");
  if (finished.length < calls.length)
    return <Status icon="loading">{`Đang định vị địa điểm... (${finished.length}/${calls.length})`}</Status>;
  const ok = finished.filter((p) => p.type === "tool-findPlace" && p.state === "output-available" && p.output.status === "ok").length;
  return <Status icon="done">{`Đã định vị ${ok} địa điểm`}</Status>;
}

export function TripMessage({ message }: { message: TripChatMessage }) {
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
                return i === firstFindPlace ? <FindPlaceStatus key={i} parts={message.parts} /> : null;
              return <ToolStatus key={i} part={part} />;
            })}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  );
}
