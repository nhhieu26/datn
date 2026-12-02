"use client";

import { FadeIn } from "@/features/customer/components/motion";
import { useState } from "react";

export type TestimonialItem = {
  id: string;
  rating: number;
  content: string;
  customerName: string;
  serviceName: string;
};

/** "Testimonial": thẻ chia đôi (nội dung xanh nhạt | khối teal) kèm nút trước/sau */
export function TestimonialSection({ items }: { items: TestimonialItem[] }) {
  const [index, setIndex] = useState(0);
  if (items.length === 0) return null;
  const item = items[index];
  const go = (d: number) => setIndex((i) => (i + d + items.length) % items.length);

  return (
    <section className="w-full relative z-20 pb-16 page-x bg-white" data-purpose="testimonial">
      <FadeIn className="mb-12 text-center">
        <p className="font-handwriting text-3xl font-bold tracking-wide mb-2 text-new-coral">
          Đánh giá
        </p>
        <h2 className="mx-auto max-w-xl text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-new-title tracking-tight leading-tight">
          Khách hàng nói gì về dịch vụ của chúng tôi
        </h2>
      </FadeIn>
      <FadeIn>
        <div className="grid overflow-hidden rounded-2xl md:grid-cols-2">
          <div className="flex flex-col justify-between gap-8 bg-new-track p-8 sm:p-12">
            <div>
              <div className="mb-4 flex text-new-star">
                {Array.from({ length: 5 }, (_, i) => (
                  <span
                    aria-hidden
                    className="material-symbols-outlined text-xl"
                    key={i}
                    style={i < item.rating ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  >
                    star
                  </span>
                ))}
              </div>
              <p className="line-clamp-6 leading-7 text-new-paragraph">{item.content}</p>
              <p className="mt-6 font-bold text-new-title">
                {item.customerName}
                {item.serviceName && (
                  <span className="ml-2 text-xs font-normal text-new-paragraph">
                    · {item.serviceName}
                  </span>
                )}
              </p>
            </div>
            <div className="flex gap-3">
              {(["chevron_left", "chevron_right"] as const).map((icon, i) => (
                <button
                  aria-label={i === 0 ? "Đánh giá trước" : "Đánh giá sau"}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-new-teal-cta text-white transition-opacity hover:opacity-80 disabled:opacity-40"
                  disabled={items.length < 2}
                  key={icon}
                  onClick={() => go(i === 0 ? -1 : 1)}
                  type="button"
                >
                  <span aria-hidden className="material-symbols-outlined text-xl">
                    {icon}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="relative hidden min-h-[320px] items-center justify-center overflow-hidden bg-new-teal-cta md:flex">
            <span
              aria-hidden
              className="material-symbols-outlined text-[220px] leading-none text-white/15"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              format_quote
            </span>
          </div>
        </div>
      </FadeIn>
    </section>
  );
}
