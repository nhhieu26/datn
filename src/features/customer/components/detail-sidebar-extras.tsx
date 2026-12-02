import Image from "next/image";
import Link from "next/link";
import type { ExploreItem } from "@/features/customer/explore/data";
import { formatPrice, Rating } from "./cards/card-parts";

/** Thẻ CTA nền teal ở cột phải trang chi tiết (theo template Travelloo) */
export function SidebarPromoCard({
  title = "Hành trình tuyệt vời đang chờ bạn",
  href = "/explore?kind=tour",
  cta = "Đặt ngay",
}: {
  title?: string;
  href?: string;
  cta?: string;
}) {
  return (
    <div className="relative overflow-hidden rounded-lg bg-new-teal-cta p-8 text-white">
      <span
        aria-hidden
        className="material-symbols-outlined pointer-events-none absolute -right-4 -bottom-6 text-[150px] leading-none text-white/10"
      >
        travel_explore
      </span>
      <p className="font-[family-name:var(--font-kaushan)] text-new-coral-alt">
        Ưu đãi hôm nay
      </p>
      <h3 className="mt-2 mb-6 text-2xl leading-tight font-bold">{title}</h3>
      <Link
        className="relative inline-block rounded-full bg-new-coral px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-new-coral-hover"
        href={href}
      >
        {cta}
      </Link>
    </div>
  );
}

/** Thẻ danh sách gợi ý nền xanh nhạt (giống khối "Tour List" của template) */
export function SidebarRelatedList({
  title,
  items,
  moreHref,
}: {
  title: string;
  items: ExploreItem[];
  moreHref: string;
}) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-lg bg-new-track p-6">
      <h3 className="border-b border-new-paragraph/20 pb-3 text-lg font-bold text-new-title">
        {title}
      </h3>
      <ul className="mt-4 flex flex-col gap-4">
        {items.map((item) => (
          <li
            className="flex gap-3 border-b border-new-paragraph/15 pb-4 last:border-0 last:pb-0"
            key={item.id}
          >
            <Link
              className="relative block h-20 w-24 shrink-0 overflow-hidden rounded"
              href={item.href ?? "#"}
            >
              <Image
                alt={item.title}
                className="object-cover"
                fill
                sizes="96px"
                src={item.image}
              />
            </Link>
            <div className="flex min-w-0 flex-col gap-1">
              <Link
                className="line-clamp-2 font-bold text-new-title hover:text-new-coral"
                href={item.href ?? "#"}
              >
                {item.title}
              </Link>
              <p className="flex items-center gap-1 text-sm text-new-teal">
                <span
                  aria-hidden
                  className="material-symbols-outlined text-base"
                >
                  location_on
                </span>
                <span className="truncate">{item.location}</span>
              </p>
              <div className="flex flex-wrap items-center gap-x-3 text-sm">
                <span className="font-bold text-new-title">
                  {formatPrice(item.price)}
                </span>
                {item.rating && (
                  <Rating avg={item.rating.avg} count={item.rating.count} />
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <Link
        className="mt-5 block text-center text-sm font-bold text-new-coral hover:text-new-coral-hover"
        href={moreHref}
      >
        Xem thêm
      </Link>
    </div>
  );
}
