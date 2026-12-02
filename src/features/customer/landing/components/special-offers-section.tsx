import { FadeIn } from "@/features/customer/components/motion";
import type { ExploreItem } from "@/features/customer/explore/data";
import Image from "next/image";
import Link from "next/link";

type Offer = { script: string; title: string; item: ExploreItem; cta: string };

/** Hai banner lớn "Special Offers" của template, dùng tour/khách sạn mới nhất làm nội dung */
export function SpecialOffersSection({
  tour,
  hotel,
}: {
  tour?: ExploreItem;
  hotel?: ExploreItem;
}) {
  const offers: Offer[] = [];
  if (tour)
    offers.push({ script: "Tour nổi bật", title: "Khám phá thế giới", item: tour, cta: "Đặt ngay" });
  if (hotel)
    offers.push({ script: "Khách sạn", title: "Nghỉ dưỡng thư thái", item: hotel, cta: "Đặt ngay" });
  if (offers.length === 0) return null;

  return (
    <section className="w-full relative z-20 py-16 page-x bg-white" data-purpose="special-offers">
      <FadeIn className="mb-12 text-center">
        <p className="font-handwriting text-3xl font-bold tracking-wide mb-2 text-new-coral">
          Ưu đãi đặc biệt
        </p>
        <h2 className="mx-auto max-w-xl text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-new-title tracking-tight leading-tight">
          Những lựa chọn nổi bật để truyền cảm hứng cho bạn
        </h2>
      </FadeIn>
      <div className="grid gap-6 md:grid-cols-2">
        {offers.map(({ script, title, item, cta }, i) => (
          <FadeIn delay={i * 0.1} key={item.id}>
            <div className="relative h-[283px] overflow-hidden rounded-lg">
              <Image
                alt={item.title}
                className="object-cover"
                fill
                sizes="(max-width: 768px) 100vw, 50vw"
                src={item.image}
              />
              <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/30 to-transparent" />
              <div className="relative flex h-full flex-col justify-center p-8 text-white">
                <p className="font-handwriting text-2xl text-new-coral-alt">{script}</p>
                <h3 className="my-1 text-4xl font-bold leading-tight">{title}</h3>
                <p className="line-clamp-1 text-lg font-bold">{item.title}</p>
                <p className="mt-1 mb-5 flex items-center gap-1 text-sm">
                  <span aria-hidden className="material-symbols-outlined text-base">
                    location_on
                  </span>
                  {item.location}
                </p>
                <Link
                  className="w-fit rounded-full bg-new-coral px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-new-coral-hover"
                  href={item.href ?? "/explore"}
                >
                  {cta}
                </Link>
              </div>
            </div>
          </FadeIn>
        ))}
      </div>
    </section>
  );
}
