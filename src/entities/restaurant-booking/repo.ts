import { randomUUID } from "node:crypto";
import type { BookingStatus, Prisma } from "@/generated/prisma/client";
import { systemSettingRepo } from "@/entities/system-setting";
import { prisma } from "@/lib/prisma";
import {
  canCustomerCancelBefore,
  formatEntityCode,
  reservationInstant,
  todayIsoDate,
} from "@/lib/utils";
import { ConflictError, NotFoundError } from "@/shared/lib/errors";
import type {
  CreateRestaurantBookingInput,
  RestaurantBookingDetail,
  RestaurantBookingFilter,
  RestaurantBookingProviderDetail,
} from "./type";

type Tx = Prisma.TransactionClient;

const STALE_STATUS_MESSAGE = "Trạng thái đơn đã thay đổi, vui lòng tải lại.";

/** Đơn đặt bàn còn hiệu lực: đang chờ nhà hàng xác nhận hoặc đã xác nhận. */
const ACTIVE_STATUSES: BookingStatus[] = ["pending_confirmation", "confirmed"];

/**
 * Đặt bàn: không thanh toán, tạo đơn pending_confirmation chờ nhà hàng duyệt.
 * Sức chứa tính theo từng khung giờ: tổng khách các đơn còn hiệu lực cùng ngày + giờ ≤ capacity.
 */
export function createConfirmed(
  customerId: string,
  input: CreateRestaurantBookingInput
) {
  return prisma.$transaction(async (tx) => {
    const restaurant = await tx.restaurant.findFirst({
      where: { slug: input.restaurantSlug, status: "published", deletedAt: null },
      include: { timeSlots: { where: { startTime: input.slot } } },
    });
    if (!restaurant) throw new NotFoundError("Nhà hàng không còn nhận đặt bàn.");
    const slot = restaurant.timeSlots[0];
    if (!slot) throw new NotFoundError("Khung giờ không còn phục vụ.");

    // Khóa restaurant để các lượt đặt cùng nhà hàng chạy tuần tự khi kiểm tra sức chứa
    await tx.$queryRaw`SELECT "id" FROM "Restaurant" WHERE "id" = ${restaurant.id} FOR UPDATE`;

    if (reservationInstant(input.date, slot.startTime) <= new Date()) {
      throw new ConflictError("Khung giờ đã qua, vui lòng chọn giờ khác.");
    }
    if (input.guests > restaurant.capacity) {
      throw new ConflictError(`Tối đa ${restaurant.capacity} khách cho mỗi đơn.`);
    }

    const reservationDate = new Date(`${input.date}T00:00:00Z`);
    const { _sum } = await tx.restaurantBooking.aggregate({
      where: {
        restaurantId: restaurant.id,
        reservationDate,
        startTime: slot.startTime,
        status: { in: ACTIVE_STATUSES },
      },
      _sum: { guests: true },
    });
    const left = restaurant.capacity - (_sum.guests ?? 0);
    if (input.guests > left) {
      throw new ConflictError(
        left > 0
          ? `Khung giờ này chỉ còn ${left} chỗ.`
          : "Khung giờ này đã kín chỗ, vui lòng chọn giờ khác."
      );
    }

    return tx.restaurantBooking.create({
      data: {
        code: formatEntityCode("RB", randomUUID()),
        customerId,
        providerProfileId: restaurant.providerProfileId,
        restaurantId: restaurant.id,
        restaurantTimeSlotId: slot.id,
        restaurantName: restaurant.name,
        reservationDate,
        startTime: slot.startTime,
        guests: input.guests,
        status: "pending_confirmation",
        contactName: input.contactName,
        contactPhone: input.contactPhone,
        contactEmail: input.contactEmail,
        note: input.note || null,
      },
    });
  });
}

export function findByCodeForCustomer(
  code: string,
  customerId: string
): Promise<RestaurantBookingDetail | null> {
  return prisma.restaurantBooking.findFirst({
    where: { code, customerId },
    include: {
      restaurant: {
        select: { slug: true, address: true, province: { select: { name: true } } },
      },
      restaurantTimeSlot: { select: { endTime: true } },
    },
  });
}

// --- Customer xem danh sách đơn ---

export async function findPageByCustomerId(
  customerId: string,
  statuses: BookingStatus[] | undefined,
  page: { skip: number; take: number }
) {
  const where: Prisma.RestaurantBookingWhereInput = {
    customerId,
    ...(statuses && { status: { in: statuses } }),
  };
  const [total, items] = await Promise.all([
    prisma.restaurantBooking.count({ where }),
    prisma.restaurantBooking.findMany({
      where,
      skip: page.skip,
      take: page.take,
      include: {
        restaurant: { select: { images: true, slug: true } },
        restaurantTimeSlot: { select: { endTime: true } },
        review: { select: { id: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { items, total };
}

/** Số đơn theo từng trạng thái và số đơn sắp tới của customer, không phụ thuộc tab đang chọn. */
export async function summarizeByCustomerId(customerId: string) {
  const [rows, upcoming] = await Promise.all([
    prisma.restaurantBooking.groupBy({
      by: ["status"],
      where: { customerId },
      _count: { _all: true },
    }),
    prisma.restaurantBooking.count({
      where: {
        customerId,
        status: { in: ACTIVE_STATUSES },
        // Ngày lưu 00:00 UTC → so với hôm nay (giờ Việt Nam) là đủ cho "sắp tới"
        reservationDate: { gte: new Date(`${todayIsoDate()}T00:00:00Z`) },
      },
    }),
  ]);
  return { rows, upcoming };
}

/** Customer tự hủy đơn chờ xác nhận / đã xác nhận, chỉ khi còn trước giờ đặt bàn đủ hạn hủy. */
export async function cancelForCustomer(
  code: string,
  customerId: string,
  reason: string
) {
  const { restaurantCancelCutoffHours } = await systemSettingRepo.getSettings();
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      { id: string; reservationDate: Date; startTime: string }[]
    >`
      SELECT "id", "reservationDate", "startTime" FROM "RestaurantBooking"
      WHERE "code" = ${code}
        AND "customerId" = ${customerId}
        AND "status" IN ('pending_confirmation'::"BookingStatus", 'confirmed'::"BookingStatus")
      FOR UPDATE`;
    if (rows.length === 0) throw new ConflictError(STALE_STATUS_MESSAGE);
    const { id, reservationDate, startTime } = rows[0];
    if (
      !canCustomerCancelBefore(
        reservationInstant(reservationDate, startTime),
        new Date(),
        restaurantCancelCutoffHours
      )
    ) {
      throw new ConflictError(
        `Chỉ có thể hủy đơn trước giờ đặt bàn ${restaurantCancelCutoffHours} giờ.`
      );
    }
    return tx.restaurantBooking.update({
      where: { id },
      data: { status: "cancelled", cancelledAt: new Date(), cancelReason: reason },
    });
  });
}

// --- Provider xem danh sách đơn ---

function providerWhere(
  providerProfileId: string,
  filter: RestaurantBookingFilter = {}
): Prisma.RestaurantBookingWhereInput {
  const q = filter.q?.trim();
  return {
    providerProfileId,
    ...(filter.status && { status: filter.status }),
    ...(filter.restaurantName && { restaurantName: filter.restaurantName }),
    ...((filter.createdFrom || filter.createdTo) && {
      createdAt: { gte: filter.createdFrom, lte: filter.createdTo },
    }),
    ...(q && {
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { restaurantName: { contains: q, mode: "insensitive" } },
        { contactName: { contains: q, mode: "insensitive" } },
        { contactEmail: { contains: q, mode: "insensitive" } },
        { contactPhone: { contains: q } },
      ],
    }),
  };
}

/** Toàn bộ đơn khớp bộ lọc (không phân trang) để xuất file, tối đa EXPORT_LIMIT đơn. */
export const EXPORT_LIMIT = 5000;

export function findAllByProviderProfileId(
  providerProfileId: string,
  filter: RestaurantBookingFilter
) {
  return prisma.restaurantBooking.findMany({
    where: providerWhere(providerProfileId, filter),
    take: EXPORT_LIMIT,
    include: {
      restaurant: { select: { images: true } },
      restaurantTimeSlot: { select: { endTime: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function findPageByProviderProfileId(
  providerProfileId: string,
  filter: RestaurantBookingFilter,
  page: { skip: number; take: number }
) {
  const where = providerWhere(providerProfileId, filter);
  const [total, items] = await Promise.all([
    prisma.restaurantBooking.count({ where }),
    prisma.restaurantBooking.findMany({
      where,
      skip: page.skip,
      take: page.take,
      include: {
        restaurant: { select: { images: true } },
        restaurantTimeSlot: { select: { endTime: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { items, total };
}

/** Số đơn theo từng trạng thái và số đơn sắp tới của provider, không phụ thuộc bộ lọc. */
export async function summarizeByStatus(providerProfileId: string) {
  const [rows, upcoming] = await Promise.all([
    prisma.restaurantBooking.groupBy({
      by: ["status"],
      where: { providerProfileId },
      _count: { _all: true },
    }),
    prisma.restaurantBooking.count({
      where: {
        providerProfileId,
        status: { in: ACTIVE_STATUSES },
        reservationDate: { gte: new Date(`${todayIsoDate()}T00:00:00Z`) },
      },
    }),
  ]);
  return { rows, upcoming };
}

export async function findRestaurantNames(providerProfileId: string) {
  const rows = await prisma.restaurantBooking.findMany({
    where: { providerProfileId },
    select: { restaurantName: true },
    distinct: ["restaurantName"],
    orderBy: { restaurantName: "asc" },
  });
  return rows.map((row) => row.restaurantName);
}

export function findByCodeForProvider(
  code: string,
  providerProfileId: string
): Promise<RestaurantBookingProviderDetail | null> {
  return prisma.restaurantBooking.findFirst({
    where: { code, providerProfileId },
    include: {
      restaurant: {
        select: {
          images: true,
          address: true,
          province: { select: { name: true } },
        },
      },
      restaurantTimeSlot: { select: { endTime: true } },
      customer: { select: { fullname: true } },
    },
  });
}

// --- Provider chuyển trạng thái đơn ---

/** Khóa đơn của provider đang ở một trong các trạng thái `from`; không khớp → ConflictError. */
async function lockForProvider(
  tx: Tx,
  code: string,
  providerProfileId: string,
  from: BookingStatus[]
) {
  const rows = await tx.$queryRaw<
    { id: string; reservationDate: Date; startTime: string }[]
  >`
    SELECT "id", "reservationDate", "startTime" FROM "RestaurantBooking"
    WHERE "code" = ${code}
      AND "providerProfileId" = ${providerProfileId}
      AND "status"::text = ANY(${from})
    FOR UPDATE`;
  if (rows.length === 0) throw new ConflictError(STALE_STATUS_MESSAGE);
  return rows[0];
}

export function confirmForProvider(code: string, providerProfileId: string) {
  return prisma.$transaction(async (tx) => {
    const { id, reservationDate, startTime } = await lockForProvider(
      tx,
      code,
      providerProfileId,
      ["pending_confirmation"]
    );
    if (reservationInstant(reservationDate, startTime) <= new Date()) {
      throw new ConflictError("Đã qua giờ đặt bàn, không thể xác nhận.");
    }
    return tx.restaurantBooking.update({
      where: { id },
      data: { status: "confirmed", confirmedAt: new Date() },
    });
  });
}

/** Provider hoàn thành đơn sau giờ đặt bàn. */
export function completeForProvider(code: string, providerProfileId: string) {
  return prisma.$transaction(async (tx) => {
    const { id, reservationDate, startTime } = await lockForProvider(
      tx,
      code,
      providerProfileId,
      ["confirmed"]
    );
    if (reservationInstant(reservationDate, startTime) > new Date()) {
      throw new ConflictError("Chỉ có thể hoàn thành sau giờ đặt bàn.");
    }
    return tx.restaurantBooking.update({
      where: { id },
      data: { status: "completed", completedAt: new Date() },
    });
  });
}

/** Provider hủy đơn chờ xác nhận / đã xác nhận. Sức chứa tính động nên hủy là tự nhả chỗ. */
export function cancelForProvider(
  code: string,
  providerProfileId: string,
  reason: string
) {
  return prisma.$transaction(async (tx) => {
    const { id } = await lockForProvider(
      tx,
      code,
      providerProfileId,
      ACTIVE_STATUSES
    );
    return tx.restaurantBooking.update({
      where: { id },
      data: { status: "cancelled", cancelledAt: new Date(), cancelReason: reason },
    });
  });
}

// ---- Bảng điều khiển provider ----

/** Đơn tính lượt khách phục vụ (đặt bàn không thanh toán nên không có doanh thu). */
const GUEST_STATUSES: BookingStatus[] = ["confirmed", "completed"];

type DateRange = { from?: Date; to?: Date };

const createdIn = ({ from, to }: DateRange) =>
  from || to ? { createdAt: { gte: from, lt: to } } : {};

/** Số đơn theo từng trạng thái, tạo trong khoảng thời gian (dùng cho trang báo cáo). */
export async function countByStatus(providerProfileId: string, range: DateRange = {}) {
  const rows = await prisma.restaurantBooking.groupBy({
    by: ["status"],
    where: { providerProfileId, ...createdIn(range) },
    _count: { _all: true },
  });
  return rows.map((row) => ({ status: row.status, count: row._count._all }));
}

export function countForDashboard(providerProfileId: string, range: DateRange = {}) {
  return prisma.restaurantBooking.count({
    where: { providerProfileId, status: { not: "expired" }, ...createdIn(range) },
  });
}

export async function sumGuests(providerProfileId: string, range: DateRange = {}) {
  const { _sum } = await prisma.restaurantBooking.aggregate({
    where: { providerProfileId, status: { in: GUEST_STATUSES }, ...createdIn(range) },
    _sum: { guests: true },
  });
  return _sum.guests ?? 0;
}

export async function findGuestRows(providerProfileId: string, from: Date) {
  const rows = await prisma.restaurantBooking.findMany({
    where: { providerProfileId, status: { in: GUEST_STATUSES }, createdAt: { gte: from } },
    select: { createdAt: true, guests: true },
  });
  return rows.map((row) => ({ date: row.createdAt, value: row.guests }));
}

export function findUpcomingForProvider(providerProfileId: string, from: Date, take: number) {
  return prisma.restaurantBooking.findMany({
    where: {
      providerProfileId,
      status: { in: ACTIVE_STATUSES },
      reservationDate: { gte: from },
    },
    select: {
      code: true,
      contactName: true,
      restaurantName: true,
      reservationDate: true,
      startTime: true,
      guests: true,
      status: true,
    },
    orderBy: [{ reservationDate: "asc" }, { startTime: "asc" }],
    take,
  });
}

/** Đơn có ngày đặt bàn trong [from, to), dùng cho lịch của provider. */
export function findForCalendar(
  providerProfileId: string,
  from: Date,
  to: Date,
  serviceId?: string,
) {
  return prisma.restaurantBooking.findMany({
    where: {
      providerProfileId,
      status: { not: "expired" },
      reservationDate: { gte: from, lt: to },
      ...(serviceId && { restaurantId: serviceId }),
    },
    select: {
      code: true,
      contactName: true,
      restaurantName: true,
      reservationDate: true,
      startTime: true,
      guests: true,
      status: true,
    },
    orderBy: [{ reservationDate: "asc" }, { startTime: "asc" }],
  });
}

/** Các sự kiện gần nhất: đơn mới và đơn hủy. */
export async function findRecentActivityForProvider(providerProfileId: string, take: number) {
  const bookingSelect = { code: true, restaurantName: true, contactName: true, guests: true } as const;
  const [created, cancelled] = await Promise.all([
    prisma.restaurantBooking.findMany({
      where: { providerProfileId, status: { not: "expired" } },
      select: { ...bookingSelect, createdAt: true },
      orderBy: { createdAt: "desc" },
      take,
    }),
    prisma.restaurantBooking.findMany({
      where: { providerProfileId, status: "cancelled", cancelledAt: { not: null } },
      select: { ...bookingSelect, cancelledAt: true },
      orderBy: { cancelledAt: "desc" },
      take,
    }),
  ]);
  return { created, cancelled };
}

// ---- Báo cáo toàn sàn (admin) ----

/** Đơn đặt bàn tạo trong khoảng thời gian, kèm tỉnh/thành của nhà hàng; không có tiền. */
export async function findAdminReportRows(range: { from: Date; to: Date }) {
  const rows = await prisma.restaurantBooking.findMany({
    where: createdIn(range),
    select: {
      createdAt: true,
      status: true,
      guests: true,
      providerProfileId: true,
      restaurant: { select: { provinceId: true } },
    },
  });
  return rows.map((row) => ({
    createdAt: row.createdAt,
    status: row.status,
    guests: row.guests,
    totalAmount: 0,
    platformFee: 0,
    providerProfileId: row.providerProfileId,
    provinceId: row.restaurant?.provinceId ?? null,
  }));
}
