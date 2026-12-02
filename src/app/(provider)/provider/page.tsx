import { auth } from "@/lib/auth";
import { providerProfileRepo } from "@/entities/provider-profile";
import {
  DashboardEmpty,
  ProviderDashboard,
  getDashboardData,
  parseDashboardQuery,
} from "@/features/provider/dashboard";
import { pickDefaultBusinessType } from "@/features/provider/active-service";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Roamly - Tổng quan | Kênh Đối tác",
};

export default async function ProviderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const query = parseDashboardQuery(await searchParams);

  // Không có ?type= → loại dịch vụ mà nhà cung cấp có hồ sơ (ưu tiên hồ sơ đã duyệt)
  const kind =
    query.type ??
    pickDefaultBusinessType(
      await providerProfileRepo.findAllByUserId(session.user.id),
    );

  const profile = await providerProfileRepo.findApprovedByUserIdAndBusinessType(
    session.user.id,
    kind,
  );
  if (!profile) return <DashboardEmpty kind={kind} />;

  const data = await getDashboardData(kind, profile.id, query.range);
  return <ProviderDashboard data={data} range={query.range} />;
}
