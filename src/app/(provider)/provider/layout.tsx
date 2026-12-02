import { ProviderHeader, ProviderSidebar } from "@/features/provider";
import { providerProfileRepo } from "@/entities/provider-profile";
import {
  pickDefaultBusinessType,
  profileBusinessTypes,
} from "@/features/provider/active-service";
import { auth } from "@/lib/auth";
import { PrelineScript } from "@/shared/components/preline-script";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Roamly - Kênh Đối tác",
};

export default async function ProviderLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await auth();
  if (!session?.user) redirect("/sign-in");
  if (session.user.role !== "provider") redirect("/");

  const profiles = session.user.id
    ? await providerProfileRepo.findAllByUserId(session.user.id)
    : [];

  return (
    <div className="provider-shell flex h-dvh w-full overflow-hidden bg-[#F8FAFC] font-sans text-slate-800 antialiased">
      <ProviderSidebar
        user={session.user}
        defaultService={pickDefaultBusinessType(profiles)}
        profileServices={profileBusinessTypes(profiles)}
      />
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden lg:ps-64">
        <ProviderHeader />
        {children}
      </div>
      <PrelineScript />
    </div>
  );
}
