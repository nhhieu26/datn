import { ArticleCard } from "@/features/customer/articles/components/article-card";
import type { ArticleSummary } from "@/features/customer/articles/lib/view-model";
import { FadeIn } from "@/features/customer/components/motion";
import Link from "next/link";

/** "News & Articles": 3 bài mới nhất + nút Xem tất cả */
export function NewsSection({ articles }: { articles: ArticleSummary[] }) {
  if (articles.length === 0) return null;
  return (
    <section className="w-full relative z-20 pb-16 page-x bg-white" data-purpose="news">
      <FadeIn className="mb-12 text-center">
        <p className="font-handwriting text-3xl font-bold tracking-wide mb-2 text-new-coral">
          Tin tức &amp; bài viết
        </p>
        <h2 className="mx-auto max-w-xl text-3xl sm:text-4xl lg:text-[42px] font-extrabold text-new-title tracking-tight leading-tight">
          Bài viết mới nhất từ blog du lịch
        </h2>
      </FadeIn>
      <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {articles.map((a, i) => (
          <FadeIn delay={i * 0.08} key={a.slug}>
            <ArticleCard article={a} />
          </FadeIn>
        ))}
      </div>
      <div className="mt-12 text-center">
        <Link
          className="inline-flex items-center gap-2 rounded bg-new-teal-cta px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-new-teal-hover"
          href="/articles"
        >
          Xem tất cả bài viết
          <span aria-hidden className="material-symbols-outlined text-base">
            north_east
          </span>
        </Link>
      </div>
    </section>
  );
}
