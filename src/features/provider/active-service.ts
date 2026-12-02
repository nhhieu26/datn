import type { ApprovalStatus, BusinessType } from "@/generated/prisma/client";

export const ACTIVE_SERVICE_STORAGE_KEY = "provider-active-service";

const TYPE_ORDER: BusinessType[] = ["tour", "hotel", "restaurant"];

type ProfileLike = { businessType: BusinessType; approvalStatus: ApprovalStatus };

// Các loại dịch vụ nhà cung cấp đã có hồ sơ, theo thứ tự tour → khách sạn → nhà hàng.
export function profileBusinessTypes(profiles: ProfileLike[]): BusinessType[] {
  const owned = new Set(profiles.map((p) => p.businessType));
  return TYPE_ORDER.filter((t) => owned.has(t));
}

// Ưu tiên loại có hồ sơ đã duyệt, sau đó loại có hồ sơ bất kỳ, cuối cùng mới là tour.
export function pickDefaultBusinessType(profiles: ProfileLike[]): BusinessType {
  const approved = new Set(
    profiles.filter((p) => p.approvalStatus === "approved").map((p) => p.businessType),
  );
  return (
    TYPE_ORDER.find((t) => approved.has(t)) ??
    profileBusinessTypes(profiles)[0] ??
    "tour"
  );
}

// Gọi khi đăng nhập để sidebar chọn lại theo hồ sơ thay vì lựa chọn của phiên trước.
export function clearStoredActiveService() {
  try {
    localStorage.removeItem(ACTIVE_SERVICE_STORAGE_KEY);
  } catch {}
}
