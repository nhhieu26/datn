import { articleRepo } from "@/entities/article";
import { reviewRepo } from "@/entities/review";
import { destinationRepo } from "@/entities/destination";
import { hotelRepo } from "@/entities/hotel";
import { provinceRepo } from "@/entities/province";
import { restaurantRepo } from "@/entities/restaurant";
import { systemSettingRepo } from "@/entities/system-setting";
import { tourRepo } from "@/entities/tour";
import {
  AboutUsSection,
  AskPlanTravelAiSection,
  DestinationListSection,
  NewsSection,
  SpecialOffersSection,
  TestimonialSection,
  HeroSection,
  PopularPackagesSection,
  WhyChooseUsSection,
} from "@/features/customer/landing";
import { toArticleSummary } from "@/features/customer/articles/lib/view-model";
import { serializePackages } from "@/features/customer/landing/lib/serialize-packages";
import { RecommendedSection } from "@/features/customer/recommendations";
import type { Metadata } from "next";
import { Suspense } from "react";

export const metadata: Metadata = {
  title: "Roamly — Khám Phá Nhiều Hơn Một Điểm Đến",
  description:
    "Khách sạn, nhà hàng, tour trải nghiệm và những điểm đến độc đáo — tất cả trong một nơi.",
};

const PACKAGES_PER_KIND = 4;

export default async function TrangChuPage() {
  const [
    tours,
    hotels,
    restaurants,
    destinations,
    provinces,
    settings,
    articles,
    reviews,
  ] = await Promise.all([
      tourRepo.findRecent(PACKAGES_PER_KIND),
      hotelRepo.findRecent(PACKAGES_PER_KIND),
      restaurantRepo.findRecent(PACKAGES_PER_KIND),
      destinationRepo.findRecent(PACKAGES_PER_KIND),
      provinceRepo.findAll(),
      systemSettingRepo.getSettings(),
      articleRepo.findRecent(3),
      reviewRepo.findFeatured(6),
    ]);
  const packages = serializePackages({ tours, hotels, restaurants, destinations });

  const locations = provinces.map((province) => province.name);

  return (
    <>
      <HeroSection locations={locations} />
      <WhyChooseUsSection />
      <SpecialOffersSection hotel={packages.hotel[0]} tour={packages.tour[0]} />
      <DestinationListSection destinations={packages.destination} />
      {/* gọi Pinecone theo người dùng: stream riêng để không chặn phần còn lại của trang */}
      <Suspense fallback={null}>
        <RecommendedSection />
      </Suspense>
      <AboutUsSection
        videoUrl={settings.aboutVideoUrl}
        posterUrl={settings.aboutVideoPosterUrl}
      />
      <PopularPackagesSection packages={packages} />
      <TestimonialSection items={reviews} />
      <NewsSection articles={articles.map(toArticleSummary)} />
      <AskPlanTravelAiSection />
    </>
  );
}
