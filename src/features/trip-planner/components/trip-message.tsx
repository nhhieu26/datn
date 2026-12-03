"use client";

import { CheckCircle2Icon, GlobeIcon, LoaderIcon, PlusIcon, StarIcon, TriangleAlertIcon } from "lucide-react";
import Markdown from "react-markdown";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Message, MessageContent } from "@/components/ui/message";
import { MARKDOWN_COMPONENTS } from "@/features/customer/chat/components/chat-message";
import { photoUrl } from "../lib/format";
import type { SuggestedPlace, TripChatMessage } from "../server/tools";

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

const KIND_LABEL: Record<SuggestedPlace["kind"], string> = { visit: "Tham quan", food: "Ăn uống", hotel: "Chỗ nghỉ" };

/** Hàng thẻ địa điểm AI gợi ý (cuộn ngang); bấm thẻ → xem chi tiết trên bản đồ.
 *  `onAdd` undefined = chưa có lộ trình nên ẩn nút thêm. */
function SuggestedPlaces({
  places,
  onAdd,
  onShow,
  isAdded,
  busy,
}: {
  places: SuggestedPlace[];
  onAdd?: (placeId: string) => void;
  onShow?: (placeId: string) => void;
  isAdded: (placeId: string) => boolean;
  busy: boolean;
}) {
  if (places.length === 0) return null;
  return (
    <div className="my-2 flex max-w-full min-w-0 snap-x snap-mandatory gap-2 overflow-x-auto pb-2 first:mt-0">
      {places.map((p) => {
        const img = photoUrl(p.photo);
        const added = isAdded(p.id);
        return (
          <div
            aria-label={onShow ? `Xem ${p.name} trên bản đồ` : undefined}
            className={`flex w-44 shrink-0 snap-start flex-col overflow-hidden rounded bg-white ${
              onShow ? "cursor-pointer transition-shadow hover:ring-1 hover:ring-new-teal-cta focus-visible:ring-2 focus-visible:ring-new-teal-cta focus-visible:outline-none" : ""
            }`}
            key={p.id}
            onClick={onShow ? () => onShow(p.id) : undefined}
            onKeyDown={
              onShow
                ? (e) => {
                    if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                    e.preventDefault();
                    onShow(p.id);
                  }
                : undefined
            }
            role={onShow ? "button" : undefined}
            tabIndex={onShow ? 0 : undefined}
          >
            {img && (
              // eslint-disable-next-line @next/next/no-img-element
              <img alt={p.name} className="h-24 w-full object-cover" loading="lazy" src={img} />
            )}
            <div className="flex flex-1 flex-col gap-1 p-2.5">
              <span className="w-fit rounded-full bg-new-chip px-2 py-0.5 text-[11px] font-semibold text-new-title">
                {KIND_LABEL[p.kind]}
              </span>
              <p className="line-clamp-2 text-sm font-bold text-new-title">{p.name}</p>
              <p className="line-clamp-2 text-xs">{p.address}</p>
              {p.rating != null && (
                <p className="flex items-center gap-1 text-xs font-medium text-new-title">
                  <StarIcon className="size-3 fill-amber-400 text-amber-400" />
                  {p.rating}
                  {p.reviews != null && <span className="font-normal">({p.reviews.toLocaleString("vi-VN")})</span>}
                </p>
              )}
              {onAdd && (
                <button
                  className="mt-auto flex items-center justify-center gap-1 rounded bg-new-teal-cta px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-new-teal-hover disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={busy || added}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAdd(p.id);
                  }}
                  type="button"
                >
                  {!added && <PlusIcon className="size-3.5" />}
                  {added ? "Đã thêm" : "Thêm vào lộ trình"}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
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
  onAdd,
  onShow,
  isAdded = () => false,
  busy = false,
}: {
  message: TripChatMessage;
  live?: boolean;
  showSources?: boolean;
  /** Thêm địa điểm gợi ý vào lộ trình; bỏ trống khi chưa có lộ trình (ẩn nút). */
  onAdd?: (placeId: string) => void;
  /** Bấm thẻ gợi ý → mở chi tiết địa điểm trên bản đồ. */
  onShow?: (placeId: string) => void;
  isAdded?: (placeId: string) => boolean;
  busy?: boolean;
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
              if (part.type === "tool-suggestPlaces") {
                if (part.state === "output-error") return null;
                if (part.state !== "output-available")
                  return live ? (
                    <Status icon="loading" key={i}>
                      Đang tìm gợi ý...
                    </Status>
                  ) : (
                    <Status icon="warn" key={i}>
                      Đã dừng
                    </Status>
                  );
                return <SuggestedPlaces busy={busy} isAdded={isAdded} key={i} onAdd={onAdd} onShow={onShow} places={part.output.places} />;
              }
              return <ToolStatus key={i} live={live} part={part} />;
            })}
          </BubbleContent>
        </Bubble>
        {showSources && !isUser && !live && <Sources message={message} />}
      </MessageContent>
    </Message>
  );
}
