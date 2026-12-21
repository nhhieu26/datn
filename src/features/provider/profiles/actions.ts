"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth } from "@/lib/auth";
import { PENDING_COOKIE, readPendingLink } from "@/lib/paypal-pending";
import { deleteImage, uploadImage } from "@/lib/imagekit";
import { notifyProfileSubmitted } from "@/entities/notification";
import {
  createProviderProfileSchema,
  providerProfileRepo,
  updateProviderProfileSchema,
} from "@/entities/provider-profile";
import { fromZodError, runAction, type ActionState } from "@/shared/lib/action-state";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from "@/shared/lib/errors";

export type CreateProfileActionState = ActionState;

const MAX_LOGO_SIZE = 5 * 1024 * 1024;
const ALLOWED_LOGO_TYPES = ["image/png", "image/jpeg"];

export async function createProviderProfileAction(
  _prevState: CreateProfileActionState,
  formData: FormData
): Promise<CreateProfileActionState> {
  const result = await runAction<undefined>(async () => {
    const session = await auth();
    if (!session?.user?.id) {
      throw new UnauthenticatedError();
    }
    if (session.user.role !== "provider") {
      throw new ForbiddenError(
        "Chỉ tài khoản đối tác mới có thể tạo hồ sơ doanh nghiệp."
      );
    }

    const parsed = createProviderProfileSchema.safeParse({
      businessName: formData.get("businessName"),
      businessType: formData.get("businessType"),
      taxCode: formData.get("taxCode"),
      address: formData.get("address"),
      description: formData.get("description"),
      licenseUrl: formData.get("legalDocUrl"),
      website: formData.get("websiteUrl"),
    });

    if (!parsed.success) {
      throw new ValidationError(fromZodError(parsed.error));
    }

    const cookieStore = await cookies();
    const paypal = readPendingLink(
      cookieStore.get(PENDING_COOKIE)?.value,
      session.user.id
    );
    if (!paypal) {
      throw new ValidationError({
        paypal: ["Vui lòng liên kết tài khoản PayPal."],
      });
    }

    const existingTypes = await providerProfileRepo.findBusinessTypesByUserId(
      session.user.id
    );
    if (existingTypes.includes(parsed.data.businessType)) {
      throw new ValidationError({
        businessType: ["Bạn đã có hồ sơ cho loại hình này."],
      });
    }

    const logo = formData.get("logo");
    let photoUrl: string | null = null;
    let photoFileId: string | null = null;
    if (logo instanceof File && logo.size > 0) {
      if (!ALLOWED_LOGO_TYPES.includes(logo.type) || logo.size > MAX_LOGO_SIZE) {
        throw new ValidationError({
          logo: ["Ảnh phải là PNG/JPG và dưới 5MB."],
        });
      }
      const uploaded = await uploadImage(
        logo,
        `provider-profiles/${session.user.id}`
      );
      photoUrl = uploaded.url;
      photoFileId = uploaded.fileId;
    }

    const created = await providerProfileRepo.create({
      ...parsed.data,
      userId: session.user.id,
      photoUrl,
      photoFileId,
      payoutEmail: paypal.email,
      paypalPayerId: paypal.payerId,
      paypalLinkedAt: new Date(paypal.linkedAt),
    });
    cookieStore.delete(PENDING_COOKIE);
    await notifyProfileSubmitted({
      profileId: created.id,
      businessName: created.businessName,
      businessType: created.businessType,
    });
  });

  if (result.status === "success") {
    revalidatePath("/provider/profiles");
    redirect("/provider/profiles");
  }
  return result;
}

export async function updateProviderProfileAction(
  profileId: string,
  _prevState: CreateProfileActionState,
  formData: FormData
): Promise<CreateProfileActionState> {
  const result = await runAction<undefined>(async () => {
    const session = await auth();
    if (!session?.user?.id) {
      throw new UnauthenticatedError();
    }
    if (session.user.role !== "provider") {
      throw new ForbiddenError(
        "Chỉ tài khoản đối tác mới có thể chỉnh sửa hồ sơ doanh nghiệp."
      );
    }

    const existing = await providerProfileRepo.findById(
      profileId,
      session.user.id
    );
    if (!existing) {
      throw new NotFoundError("Không tìm thấy hồ sơ.");
    }

    const parsed = updateProviderProfileSchema.safeParse({
      businessName: formData.get("businessName"),
      taxCode: formData.get("taxCode"),
      address: formData.get("address"),
      description: formData.get("description"),
      licenseUrl: formData.get("legalDocUrl"),
      website: formData.get("websiteUrl"),
    });

    if (!parsed.success) {
      throw new ValidationError(fromZodError(parsed.error));
    }

    const logo = formData.get("logo");
    const removeLogo = formData.get("removeLogo") === "true";
    let photoUrl = existing.photoUrl;
    let photoFileId = existing.photoFileId;
    let photoChanged = false;

    if (logo instanceof File && logo.size > 0) {
      if (!ALLOWED_LOGO_TYPES.includes(logo.type) || logo.size > MAX_LOGO_SIZE) {
        throw new ValidationError({
          logo: ["Ảnh phải là PNG/JPG và dưới 5MB."],
        });
      }
      const uploaded = await uploadImage(
        logo,
        `provider-profiles/${session.user.id}`
      );
      if (existing.photoFileId) {
        try {
          await deleteImage(existing.photoFileId);
        } catch {
          // ignore: cleanup failure shouldn't block saving the profile
        }
      }
      photoUrl = uploaded.url;
      photoFileId = uploaded.fileId;
      photoChanged = true;
    } else if (removeLogo && existing.photoUrl) {
      if (existing.photoFileId) {
        try {
          await deleteImage(existing.photoFileId);
        } catch {
          // ignore: cleanup failure shouldn't block saving the profile
        }
      }
      photoUrl = null;
      photoFileId = null;
      photoChanged = true;
    }

    const normalize = (value: string | null | undefined) =>
      value?.trim() || null;
    const changedCount =
      [
        parsed.data.businessName !== existing.businessName,
        parsed.data.taxCode !== existing.taxCode,
        parsed.data.address !== existing.address,
        parsed.data.description !== existing.description,
        normalize(parsed.data.licenseUrl) !== normalize(existing.licenseUrl),
        normalize(parsed.data.website) !== normalize(existing.website),
      ].filter(Boolean).length + (photoChanged ? 1 : 0);

    // Hồ sơ bị từ chối: lưu là gửi lại để duyệt (dù chỉ sửa 1 trường).
    const approvalStatus =
      existing.approvalStatus === "rejected" || changedCount > 1
        ? "pending"
        : existing.approvalStatus;
    const rejectionReason =
      approvalStatus === "pending" ? null : existing.rejectionReason;

    await providerProfileRepo.update(profileId, {
      ...parsed.data,
      photoUrl,
      photoFileId,
      approvalStatus,
      rejectionReason,
    });
    if (approvalStatus === "pending") {
      await notifyProfileSubmitted({
        profileId,
        businessName: parsed.data.businessName,
        businessType: existing.businessType,
        isResubmit: true,
      });
    }
  });

  if (result.status === "success") {
    revalidatePath("/provider/profiles");
    redirect("/provider/profiles");
  }
  return result;
}

export async function deleteProviderProfileAction(
  profileId: string
): Promise<ActionState> {
  const result = await runAction<undefined>(async () => {
    const session = await auth();
    if (!session?.user?.id) {
      throw new UnauthenticatedError();
    }
    if (session.user.role !== "provider") {
      throw new ForbiddenError(
        "Chỉ tài khoản đối tác mới có thể xóa hồ sơ doanh nghiệp."
      );
    }

    const existing = await providerProfileRepo.findById(
      profileId,
      session.user.id
    );
    if (!existing) {
      throw new NotFoundError("Không tìm thấy hồ sơ.");
    }

    const deleted = await providerProfileRepo.removeIfUnused(
      profileId,
      session.user.id
    );
    if (deleted === 0) {
      const blockers = await providerProfileRepo.findDeletionBlockers(
        profileId,
        session.user.id
      );
      if (!blockers) {
        throw new NotFoundError("Không tìm thấy hồ sơ.");
      }
      if (blockers.services > 0) {
        throw new ConflictError(
          `Hồ sơ còn ${blockers.services} dịch vụ. Hãy xóa hết dịch vụ trước khi xóa hồ sơ.`
        );
      }
      if (blockers.transactions > 0) {
        throw new ConflictError(
          "Hồ sơ đã có lịch sử đặt chỗ hoặc thanh toán nên không thể xóa."
        );
      }
      throw new ConflictError("Không thể xóa hồ sơ. Vui lòng thử lại.");
    }

    if (existing.photoFileId) {
      try {
        await deleteImage(existing.photoFileId);
      } catch {
        // ignore: hồ sơ đã xóa, ảnh mồ côi không ảnh hưởng tới người dùng
      }
    }
  });

  if (result.status === "success") {
    revalidatePath("/provider/profiles");
    revalidatePath("/provider");
  }
  return result;
}

const MAX_SIGNATURE_SIZE = 2 * 1024 * 1024;
const ALLOWED_SIGNATURE_TYPES = ["image/png", "image/jpeg", "image/webp"];

async function requireOwnProfile(profileId: string) {
  const session = await auth();
  if (!session?.user?.id) {
    throw new UnauthenticatedError();
  }
  if (session.user.role !== "provider") {
    throw new ForbiddenError("Chỉ tài khoản đối tác mới có thể quản lý chữ ký.");
  }
  const existing = await providerProfileRepo.findById(profileId, session.user.id);
  if (!existing) {
    throw new NotFoundError("Không tìm thấy hồ sơ.");
  }
  return { userId: session.user.id, existing };
}

async function safeDeleteImage(fileId: string | null) {
  if (!fileId) return;
  try {
    await deleteImage(fileId);
  } catch {
    // ignore: ảnh mồ côi không ảnh hưởng tới người dùng
  }
}

/** Lưu chữ ký (ảnh vẽ tay hoặc tải lên) dùng để in trên hóa đơn. */
export async function saveProviderSignatureAction(
  profileId: string,
  _prevState: ActionState,
  formData: FormData
): Promise<ActionState> {
  const result = await runAction<undefined>(async () => {
    const { userId, existing } = await requireOwnProfile(profileId);

    const file = formData.get("signature");
    if (!(file instanceof File) || file.size === 0) {
      throw new ValidationError({ signature: ["Vui lòng vẽ hoặc chọn ảnh chữ ký."] });
    }
    if (!ALLOWED_SIGNATURE_TYPES.includes(file.type) || file.size > MAX_SIGNATURE_SIZE) {
      throw new ValidationError({
        signature: ["Ảnh chữ ký phải là PNG/JPG/WebP và dưới 2MB."],
      });
    }

    const uploaded = await uploadImage(file, `provider-profiles/${userId}/signature`);
    await providerProfileRepo.updateSignature(profileId, userId, {
      signatureUrl: uploaded.url,
      signatureFileId: uploaded.fileId,
    });
    await safeDeleteImage(existing.signatureFileId);
  });

  if (result.status === "success") {
    revalidatePath(`/provider/profiles/${profileId}`);
  }
  return result;
}

export async function removeProviderSignatureAction(
  profileId: string
): Promise<ActionState> {
  const result = await runAction<undefined>(async () => {
    const { userId, existing } = await requireOwnProfile(profileId);
    await providerProfileRepo.updateSignature(profileId, userId, null);
    await safeDeleteImage(existing.signatureFileId);
  });

  if (result.status === "success") {
    revalidatePath(`/provider/profiles/${profileId}`);
  }
  return result;
}
