import { MainHeader } from "@/features/customer/components";

// Layout toàn màn hình cho trang lập lộ trình: có header, không footer / ChatFab
export default function PlannerLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="bg-white text-gray-900 antialiased selection:bg-new-coral selection:text-white">
      <MainHeader />
      {children}
    </div>
  );
}
