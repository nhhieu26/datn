import { FadeIn } from "@/features/customer/components/motion";
import type { ExploreItem } from "@/features/customer/explore/data";
import Image from "next/image";
import Link from "next/link";

/** "Destination List": 3 ảnh điểm đến + thẻ CTA teal ở cuối (theo template) */
export function DestinationListSection({
  destinations,
}: {
  destinations: ExploreItem[];
}) {
  const items = destinations.slice(0, 3);
  if (items.length === 0) return null;
  return (
    <section className="w-full relative z-20 pb-16 page-x bg-white" data-purpose="destination-list">
      <FadeIn className="mb-12 text-center">
        <p className="font-handwriting text-3xl font-bold tracking-wide mb-2 text-new-coral">
          Danh sách điểm đến
        </p>
        <h2 className="mx-auto max-w-xl text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-new-title tracking-tight leading-tight">
          Những điểm đến du lịch hàng đầu dành cho bạn
        </h2>
      </FadeIn>
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((d, i) => (
          <FadeIn delay={i * 0.08} key={d.id}>
            <Link
              className="group relative block h-[320px] overflow-hidden rounded-lg"
              href={d.href ?? "/explore?kind=destination"}
            >
              <Image
                alt={d.title}
                className="object-cover transition-transform duration-700 group-hover:scale-105"
                fill
                sizes="(max-width: 1024px) 50vw, 25vw"
                src={d.image}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
              <span className="absolute top-4 left-4 rounded bg-new-teal-cta px-3 py-1 text-xs font-medium text-white">
                {d.location}
              </span>
              <div className="absolute inset-x-4 bottom-4 flex items-center justify-between text-white">
                <span className="line-clamp-1 text-sm font-bold">{d.title}</span>
                <span aria-hidden className="material-symbols-outlined text-lg">
                  arrow_forward
                </span>
              </div>
            </Link>
          </FadeIn>
        ))}
        <FadeIn delay={0.24}>
          <div className="relative flex h-[320px] flex-col justify-center overflow-hidden rounded-lg bg-new-teal-cta p-8 text-white">
            <span
              aria-hidden
              className="material-symbols-outlined pointer-events-none absolute -right-6 -bottom-8 text-[170px] leading-none text-white/10"
            >
              travel_explore
            </span>
            <p className="text-sm font-bold text-new-coral-alt">Khám phá thêm</p>
            <h3 className="my-3 text-3xl leading-tight font-bold">Nhiều điểm đến đang chờ bạn</h3>
            <Link
              className="relative w-fit rounded bg-new-coral px-5 py-2 text-sm font-bold transition-colors hover:bg-new-coral-hover"
              href="/explore?kind=destination"
            >
              Xem tất cả
            </Link>
          </div>
        </FadeIn>
      </div>
    </section>
  );
}
