"use client";

import { CheckCircle2Icon, ExternalLinkIcon, GlobeIcon, LoaderIcon, MapPinIcon, TriangleAlertIcon } from "lucide-react";
import Image from "next/image";
import Markdown from "react-markdown";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import type { Card } from "@/features/customer/chat/lib/cards";
import type { ChatMessage as ChatMessageType } from "@/features/customer/chat/lib/tools";

const heading = (props: object) => <p className="my-2 font-semibold text-new-title" {...props} />;

export const MARKDOWN_COMPONENTS = {
  p: (props: object) => <p className="my-2 first:mt-0 last:mb-0" {...props} />,
  ul: (props: object) => <ul className="my-2 list-disc space-y-1 pl-5" {...props} />,
  ol: (props: object) => <ol className="my-2 list-decimal space-y-1 pl-5" {...props} />,
  strong: (props: object) => <strong className="font-semibold text-new-title" {...props} />,
  a: (props: object) => (
    <a className="font-medium text-new-teal-cta hover:underline" rel="noreferrer" target="_blank" {...props} />
  ),
  h1: heading,
  h2: heading,
  h3: heading,
};

type Part = ChatMessageType["parts"][number];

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
  if (
    !live &&
    (part.type === "tool-searchWeb" || part.type === "tool-showPlaces" || part.type === "tool-searchTours") &&
    part.state !== "output-available"
  ) {
    return <Status icon="warn">Đã dừng</Status>;
  }

  if (part.type === "tool-searchWeb") {
    const query = part.input?.query ?? "";
    if (part.state !== "output-available") return <Status icon="web">{`Đang tìm trên web: "${query}"...`}</Status>;
    if (part.output.status !== "ok") return null;
    return <Status icon="web">{`Đã đọc ${part.output.results.length} nguồn cho "${query}"`}</Status>;
  }

  if (part.type === "tool-showPlaces") {
    if (part.state !== "output-available") return <Status icon="loading">Đang tổng hợp địa điểm gợi ý...</Status>;
    if (part.output.status === "error") return <Status icon="warn">{part.output.message}</Status>;
    return <Status icon="done">{`Đã chọn ${part.output.places.length} địa điểm phù hợp`}</Status>;
  }

  if (part.type === "tool-searchTours") {
    if (part.state !== "output-available") return <Status icon="loading">Đang tìm tour trên Roamly...</Status>;
    return <Status icon="done">{`Đã tìm thấy ${part.output.length} tour trên Roamly`}</Status>;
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
  const ok = finished.filter(
    (p) => p.type === "tool-findPlace" && p.state === "output-available" && p.output.status === "ok",
  ).length;
  return <Status icon="done">{`Đã tra ${ok} địa điểm trên Google Maps`}</Status>;
}

/** Tối đa 3 nguồn từ searchWeb của message, ưu tiên khác domain; rỗng nếu text đã chứa link từ searchWeb. */
function pickSources(message: ChatMessageType): { title: string; url: string }[] {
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

function Sources({ message }: { message: ChatMessageType }) {
  const sources = pickSources(message);
  if (!sources.length) return null;
  return (
    <div className="mt-2 rounded border border-new-chip bg-white px-3 py-2 text-xs">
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

export function ChatMessage({
  message,
  cards,
  activeUrl,
  pinByUrl,
  onHover,
  live = false,
}: {
  message: ChatMessageType;
  cards: Card[];
  activeUrl: string | null;
  pinByUrl: Map<string, number>;
  onHover: (url: string) => void;
  live?: boolean;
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

            {cards.length > 0 && (
              <div className="mt-3 flex flex-col gap-2 border-t border-new-chip pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-new-title">
                  Gợi ý cho bạn ({cards.length})
                </p>
                {cards.map((card) => (
                  <CardLink
                    active={card.url === activeUrl}
                    card={card}
                    key={card.url}
                    onHover={() => onHover(card.url)}
                    pin={pinByUrl.get(card.url)}
                  />
                ))}
              </div>
            )}
          </BubbleContent>
        </Bubble>
        {!isUser && !live && <Sources message={message} />}
      </MessageContent>
    </Message>
  );
}

function CardLink({
  card,
  pin,
  active,
  onHover,
}: {
  card: Card;
  pin?: number;
  active: boolean;
  onHover: () => void;
}) {
  const ratingText =
    card.rating != null && card.reviewCount
      ? `★ ${card.rating.toFixed(1)} (${card.reviewCount})`
      : card.rating != null && card.kind !== "Tour" && card.rating > 0
        ? `★ ${card.rating.toFixed(1)}`
        : null;

  return (
    <a
      className={`group flex items-center gap-3 rounded border bg-white p-2.5 transition-all hover:border-new-teal-cta ${
        active ? "border-new-teal-cta ring-1 ring-new-teal-cta/30" : "border-new-chip"
      }`}
      href={card.url}
      onFocus={onHover}
      onMouseEnter={onHover}
      rel="noreferrer"
      target="_blank"
    >
      <div className="relative size-16 shrink-0 overflow-hidden rounded">
        <Image
          alt={card.title}
          className="object-cover"
          fill
          sizes="64px"
          src={card.image}
          unoptimized={card.image.startsWith("/api/")}
        />
        {pin != null && (
          <span className="absolute top-1 left-1 inline-flex size-5 items-center justify-center rounded-full bg-new-teal-cta text-[10px] font-bold text-white">
            {pin}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-[11px] font-medium">
          <span className="truncate">
            {card.kind} • {card.subtitle}
          </span>
          {pin != null && <MapPinIcon className="ml-auto size-3.5 shrink-0 text-new-teal-cta" />}
        </div>
        <p className="mt-0.5 truncate text-sm font-semibold text-new-title group-hover:text-new-teal-cta">
          {card.title}
        </p>
        {card.highlight && <p className="truncate text-xs">{card.highlight}</p>}
        <div className="mt-1 flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-new-teal-cta">{card.label}</span>
          <span className="flex items-center gap-2 font-medium text-new-title">
            {ratingText}
            <ExternalLinkIcon className="size-3.5 text-new-placeholder group-hover:text-new-teal-cta" />
          </span>
        </div>
      </div>
    </a>
  );
}
