import { randomUUID } from "node:crypto";
import { Prisma, type BookingStatus } from "@/generated/prisma/client";
import { systemSettingRepo } from "@/entities/system-setting";
import { prisma } from "@/lib/prisma";
import type { TransferResult, TransferStatus } from "@/lib/paypal";
import {
  canCustomerCancelBefore,
  formatEntityCode,
  getTourEndDate,
  hasTourEnded,
} from "@/lib/utils";
import { ConflictError, NotFoundError } from "@/shared/lib/errors";
import { invoiceScopeWhere, type InvoiceScope } from "@/shared/lib/invoice-scope";
import type {
  CreateTourBookingInput,
  TourBookingDetail,
  TourBookingFilter,
  TourBookingProviderDetail,
} from "./type";

type Tx = Prisma.TransactionClient;

export const HOLD_MINUTES = Number(process.env.BOOKING_HOLD_MINUTES ?? 10);


/**
 * Chuyển các booking pending_payment khớp `condition` sang expired và trả slot về departure.
 * Bỏ qua booking đang có Payment `processing` (đang capture) và booking đang bị khóa.
 */
function releaseWhere(db: Tx | typeof prisma, condition: Prisma.Sql) {
  const now = new Date();
  return db.$executeRaw`
    WITH released AS (
      UPDATE "TourBooking" b
      SET "status" = 'expired', "cancelledAt" = ${now}, "updatedAt" = ${now}
      WHERE b."id" IN (
        SELECT t."id" FROM "TourBooking" t
        WHERE t."status" = 'pending_payment'
          AND ${condition}
          AND NOT EXISTS (
            SELECT 1 FROM "Payment" p
            WHERE p."tourBookingId" = t."id" AND p."status" = 'processing'
          )
        FOR UPDATE SKIP LOCKED
      )
      RETURNING b."tourDepartureId", b."guests"
    )
    UPDATE "TourDeparture" d
    SET "bookedSlots" = GREATEST(0, d."bookedSlots" - r."total"), "updatedAt" = ${now}
    FROM (
      SELECT "tourDepartureId", SUM("guests")::int AS "total"
      FROM released WHERE "tourDepartureId" IS NOT NULL
      GROUP BY "tourDepartureId"
    ) r
    WHERE d."id" = r."tourDepartureId"`;
}

/** Nhả chỗ của các booking hết hạn giữ chỗ. Gọi trước khi đọc số chỗ trống. */
export function releaseExpired(db: Tx | typeof prisma = prisma) {
  return releaseWhere(db, Prisma.sql`t."expiresAt" < ${new Date()}`);
}

/** Giữ chỗ: trừ slot ngay và tạo booking pending_payment hết hạn sau bookingHoldMinutes. */
export async function createHeld(
  customerId: string,
  input: CreateTourBookingInput
) {
  const { commissionRate, bookingHoldMinutes } =
    await systemSettingRepo.getSettings();

  return prisma.$transaction(async (tx) => {
    await releaseExpired(tx);
    // Mỗi customer chỉ giữ một đơn chờ thanh toán cho cùng departure
    await releaseWhere(
      tx,
      Prisma.sql`t."customerId" = ${customerId} AND t."tourDepartureId" = ${input.departureId}`
    );

    const now = new Date();
    const departure = await tx.tourDeparture.findFirst({
      where: {
        id: input.departureId,
        status: "scheduled",
        departureDate: { gt: now },
        tour: { status: "published", deletedAt: null },
      },
      include: { tour: true },
    });
    if (!departure) throw new NotFoundError("Lịch khởi hành không còn mở bán.");

    const reserved = await tx.$executeRaw`
      UPDATE "TourDeparture"
      SET "bookedSlots" = "bookedSlots" + ${input.guests}, "updatedAt" = ${now}
      WHERE "id" = ${departure.id}
        AND "status" = 'scheduled'
        AND "departureDate" > ${now}
        AND "bookedSlots" + ${input.guests} <= "totalSlots"`;
    if (reserved === 0) {
      throw new ConflictError("Không đủ chỗ trống cho số khách đã chọn.");
    }

    // Giá luôn tính lại ở server, không tin dữ liệu từ client
    const unitPrice = departure.price ?? departure.tour.basePrice;
    const totalAmount = unitPrice.mul(input.guests);
    const platformFee = totalAmount.mul(commissionRate).toDecimalPlaces(2);

    return tx.tourBooking.create({
      data: {
        code: formatEntityCode("TB", randomUUID()),
        customerId,
        providerProfileId: departure.tour.providerProfileId,
        tourDepartureId: departure.id,
        tourTitle: departure.tour.title,
        departureDate: departure.departureDate,
        guests: input.guests,
        contactName: input.contactName,
        contactPhone: input.contactPhone,
        contactEmail: input.contactEmail,
        note: input.note || null,
        unitPrice,
        totalAmount,
        commissionRate,
        platformFee,
        providerAmount: totalAmount.sub(platformFee),
        expiresAt: new Date(now.getTime() + bookingHoldMinutes * 60_000),
      },
    });
  });
}

export function findByCodeForCustomer(
  code: string,
  customerId: string
): Promise<TourBookingDetail | null> {
  return prisma.tourBooking.findFirst({
    where: { code, customerId },
    include: {
      tourDeparture: {
        include: { tour: { select: { slug: true, province: true } } },
      },
      payments: { orderBy: { createdAt: "desc" } },
    },
  });
}

/** Booking kèm dữ liệu in hóa đơn, lọc theo phạm vi quyền của người xem. */
export function findInvoiceByCode(code: string, scope: InvoiceScope) {
  return prisma.tourBooking.findFirst({
    where: { code, ...invoiceScopeWhere(scope) },
    include: {
      customer: { select: { fullname: true, email: true, phone: true } },
      providerProfile: {
        select: { businessName: true, address: true, taxCode: true, signatureUrl: true },
      },
      payments: { orderBy: { createdAt: "desc" } },
      refunds: true,
    },
  });
}

export function findByCodeForProvider(
  code: string,
  providerProfileId: string
): Promise<TourBookingProviderDetail | null> {
  return prisma.tourBooking.findFirst({
    where: { code, providerProfileId },
    include: {
      tourDeparture: {
        include: {
          tour: {
            select: {
              slug: true,
              images: true,
              durationDays: true,
              durationNights: true,
              province: { select: { name: true } },
            },
          },
        },
      },
      customer: { select: { fullname: true } },
      payments: { orderBy: { createdAt: "desc" }, include: { refunds: true } },
      refunds: true,
      payout: true,
    },
  });
}

export function createPayment(data: {
  tourBookingId: string;
  amount: Prisma.Decimal;
  chargedAmount: string;
  exchangeRate: number;
  gatewayOrderId: string;
}) {
  return prisma.payment.create({
    data: { ...data, gateway: "paypal", chargedCurrency: "USD" },
  });
}

export function findPaymentByOrderId(gatewayOrderId: string) {
  return prisma.payment.findUnique({
    where: { gatewayOrderId },
    include: { tourBooking: { select: { id: true, code: true, customerId: true } } },
  });
}

/**
 * Khóa booking và chuyển payment pending → processing, chỉ khi booking còn giữ chỗ (status pending_payment;
 * hết expiresAt nhưng chưa bị releaseExpired nhả thì slot vẫn còn → vẫn cho capture, tránh
 * fail oan khi khách duyệt PayPal chậm). "not_held": booking đã bị nhả/đã thanh toán;
 * "taken": payment không còn pending (request return khác đang xử lý).
 */
export function markPaymentProcessing(paymentId: string, bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const held = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "TourBooking"
      WHERE "id" = ${bookingId}
        AND "status" = 'pending_payment'
      FOR UPDATE`;
    if (held.length === 0) return "not_held" as const;
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, tourBookingId: bookingId, status: "pending" },
      data: { status: "processing" },
    });
    return count === 1 ? ("ok" as const) : ("taken" as const);
  });
}

export function markPaid(input: {
  paymentId: string;
  bookingId: string;
  captureId: string | null;
  raw: Prisma.InputJsonValue;
}) {
  const now = new Date();
  return prisma.$transaction([
    prisma.payment.update({
      where: { id: input.paymentId },
      data: {
        status: "succeeded",
        gatewayCaptureId: input.captureId,
        paidAt: now,
        failureReason: null,
        rawResponse: input.raw,
      },
    }),
    prisma.tourBooking.update({
      where: { id: input.bookingId },
      data: { status: "paid", expiresAt: null },
    }),
  ], { maxWait: 10_000, timeout: 20_000 });
}

export function markPaymentFailed(
  paymentId: string,
  reason: string,
  raw?: Prisma.InputJsonValue
) {
  // Chỉ đổi khi chưa có kết quả: không ghi đè payment đã completed bởi request khác.
  return prisma.payment.updateMany({
    where: { id: paymentId, status: { in: ["pending", "processing"] } },
    data: { status: "failed", failureReason: reason, rawResponse: raw },
  });
}

function providerWhere(
  providerProfileId: string,
  filter: TourBookingFilter = {}
): Prisma.TourBookingWhereInput {
  const q = filter.q?.trim();
  return {
    providerProfileId,
    ...(filter.status && { status: filter.status }),
    ...(filter.tourTitle && { tourTitle: filter.tourTitle }),
    ...((filter.createdFrom || filter.createdTo) && {
      createdAt: { gte: filter.createdFrom, lte: filter.createdTo },
    }),
    ...(q && {
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { tourTitle: { contains: q, mode: "insensitive" } },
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
  filter: TourBookingFilter
) {
  return prisma.tourBooking.findMany({
    where: providerWhere(providerProfileId, filter),
    take: EXPORT_LIMIT,
    include: {
      payments: { select: { status: true }, orderBy: { createdAt: "desc" } },
      refunds: { select: { status: true } },
      tourDeparture: {
        select: {
          returnDate: true,
          tour: { select: { images: true, durationDays: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function findPageByProviderProfileId(
  providerProfileId: string,
  filter: TourBookingFilter,
  page: { skip: number; take: number }
) {
  const where = providerWhere(providerProfileId, filter);
  const [total, items] = await Promise.all([
    prisma.tourBooking.count({ where }),
    prisma.tourBooking.findMany({
      where,
      skip: page.skip,
      take: page.take,
      include: {
        payments: { select: { status: true }, orderBy: { createdAt: "desc" } },
        refunds: { select: { status: true } },
        tourDeparture: {
          select: {
            returnDate: true,
            tour: { select: { images: true, durationDays: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { items, total };
}

/** Số đơn và tổng tiền thực nhận theo từng trạng thái, không phụ thuộc bộ lọc. */
export function summarizeByStatus(providerProfileId: string) {
  return prisma.tourBooking.groupBy({
    by: ["status"],
    where: { providerProfileId },
    _count: { _all: true },
    _sum: { providerAmount: true },
  });
}

export async function findPageByCustomerId(
  customerId: string,
  statuses: BookingStatus[] | undefined,
  page: { skip: number; take: number }
) {
  const where: Prisma.TourBookingWhereInput = {
    customerId,
    ...(statuses && { status: { in: statuses } }),
  };
  const [total, items] = await Promise.all([
    prisma.tourBooking.count({ where }),
    prisma.tourBooking.findMany({
      where,
      skip: page.skip,
      take: page.take,
      include: {
        payments: { select: { status: true }, orderBy: { createdAt: "desc" } },
        refunds: { select: { status: true } },
        tourDeparture: {
          select: {
            returnDate: true,
            tour: { select: { images: true, durationDays: true, slug: true } },
          },
        },
        review: { select: { id: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  return { items, total };
}

/** Số đơn và tổng tiền theo từng trạng thái của customer, không phụ thuộc tab đang chọn. */
export function summarizeByCustomerId(customerId: string) {
  return prisma.tourBooking.groupBy({
    by: ["status"],
    where: { customerId },
    _count: { _all: true },
    _sum: { totalAmount: true },
  });
}

export async function findTourTitles(providerProfileId: string) {
  const rows = await prisma.tourBooking.findMany({
    where: { providerProfileId },
    select: { tourTitle: true },
    distinct: ["tourTitle"],
    orderBy: { tourTitle: "asc" },
  });
  return rows.map((row) => row.tourTitle);
}

// --- Provider / customer chuyển trạng thái đơn ---

const STALE_STATUS_MESSAGE = "Trạng thái đơn đã thay đổi, vui lòng tải lại.";

/** Khóa booking của provider đang ở một trong các trạng thái `from`; không khớp → ConflictError. */
async function lockForProvider(
  tx: Tx,
  code: string,
  providerProfileId: string,
  from: BookingStatus | BookingStatus[]
) {
  const statuses = Array.isArray(from) ? from : [from];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "TourBooking"
    WHERE "code" = ${code}
      AND "providerProfileId" = ${providerProfileId}
      AND "status" = ANY(${statuses}::"BookingStatus"[])
    FOR UPDATE`;
  if (rows.length === 0) throw new ConflictError(STALE_STATUS_MESSAGE);
  return rows[0].id;
}

export function confirmForProvider(code: string, providerProfileId: string) {
  return prisma.$transaction(async (tx) => {
    const id = await lockForProvider(tx, code, providerProfileId, "paid");
    return tx.tourBooking.update({
      where: { id },
      data: { status: "confirmed", confirmedAt: new Date() },
    });
  });
}

/** Hủy đơn đã khóa: tạo Refund (processing) hoàn toàn bộ tiền và trả chỗ cho departure. */
async function cancelAndCreateRefund(tx: Tx, id: string, reason: string) {
  const payment = await tx.payment.findFirst({
    where: { tourBookingId: id, status: "succeeded", gatewayCaptureId: { not: null } },
  });
  if (!payment?.gatewayCaptureId) {
    throw new ConflictError("Không tìm thấy giao dịch thanh toán để hoàn tiền.");
  }

  const now = new Date();
  const booking = await tx.tourBooking.update({
    where: { id },
    data: { status: "cancelled", cancelledAt: now, cancelReason: reason },
  });
  if (booking.tourDepartureId) {
    await tx.$executeRaw`
      UPDATE "TourDeparture"
      SET "bookedSlots" = GREATEST(0, "bookedSlots" - ${booking.guests}), "updatedAt" = ${now}
      WHERE "id" = ${booking.tourDepartureId}`;
  }
  const refund = await tx.refund.create({
    data: {
      tourBookingId: id,
      paymentId: payment.id,
      status: "processing",
      amount: booking.totalAmount,
      chargedAmount: payment.chargedAmount,
      chargedCurrency: payment.chargedCurrency,
      reason,
    },
  });
  return { booking, refund, captureId: payment.gatewayCaptureId };
}

/** Provider hủy đơn đã thanh toán hoặc đã xác nhận. */
export function cancelForProvider(
  code: string,
  providerProfileId: string,
  reason: string
) {
  return prisma.$transaction(async (tx) => {
    const id = await lockForProvider(tx, code, providerProfileId, ["paid", "confirmed"]);
    return cancelAndCreateRefund(tx, id, reason);
  });
}

/** Customer tự hủy đơn paid/confirmed, chỉ khi còn trước giờ khởi hành đủ hạn hủy. */
export async function cancelForCustomer(
  code: string,
  customerId: string,
  reason: string
) {
  const { customerCancelCutoffHours } = await systemSettingRepo.getSettings();
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string; departureDate: Date }[]>`
      SELECT "id", "departureDate" FROM "TourBooking"
      WHERE "code" = ${code}
        AND "customerId" = ${customerId}
        AND "status" IN ('paid'::"BookingStatus", 'confirmed'::"BookingStatus")
      FOR UPDATE`;
    if (rows.length === 0) throw new ConflictError(STALE_STATUS_MESSAGE);
    if (
      !canCustomerCancelBefore(
        rows[0].departureDate,
        new Date(),
        customerCancelCutoffHours
      )
    ) {
      throw new ConflictError(
        `Chỉ có thể hủy đơn trước giờ khởi hành ${customerCancelCutoffHours} giờ.`
      );
    }
    return cancelAndCreateRefund(tx, rows[0].id, reason);
  });
}

/** Hoàn thành đơn sau khi tour kết thúc: tạo Payout (processing) cho provider. */
export async function completeForProvider(
  code: string,
  providerProfileId: string
) {
  const { usdRate } = await systemSettingRepo.getSettings();
  return prisma.$transaction(async (tx) => {
    const id = await lockForProvider(tx, code, providerProfileId, "confirmed");
    const booking = await tx.tourBooking.findUniqueOrThrow({
      where: { id },
      include: {
        tourDeparture: {
          select: { returnDate: true, tour: { select: { durationDays: true } } },
        },
        providerProfile: { select: { paypalPayerId: true } },
        payments: { where: { status: "succeeded" }, take: 1 },
      },
    });

    const endDate = getTourEndDate(
      booking.departureDate,
      booking.tourDeparture?.returnDate ?? null,
      booking.tourDeparture?.tour.durationDays ?? null
    );
    if (!hasTourEnded(endDate)) {
      throw new ConflictError("Chỉ có thể hoàn thành đơn sau khi tour đã kết thúc.");
    }

    const receiver = booking.providerProfile.paypalPayerId;

    const exchangeRate =
      booking.payments[0]?.exchangeRate ?? new Prisma.Decimal(usdRate);

    const updated = await tx.tourBooking.update({
      where: { id },
      data: { status: "completed", completedAt: new Date() },
    });
    const payout = await tx.payout.create({
      data: {
        tourBookingId: id,
        providerProfileId,
        gateway: "paypal",
        status: "processing",
        amount: booking.providerAmount,
        chargedAmount: booking.providerAmount.div(exchangeRate).toDecimalPlaces(2),
        chargedCurrency: "USD",
        exchangeRate,
        receiver,
      },
    });
    return {
      booking: updated,
      payout,
      // payer ID là "encrypted PayPal account number" → recipient_type PAYPAL_ID
      recipientType: "PAYPAL_ID" as const,
    };
  });
}

// --- Kết quả chuyển tiền (từ response API hoặc webhook) ---

type TransferUpdate = {
  status: TransferStatus;
  failureReason: string | null;
  raw: Prisma.InputJsonValue;
};

/**
 * Webhook có thể đến trễ / sai thứ tự: kết quả "processing" chỉ ghi lên bản ghi
 * chưa có kết quả cuối, kết quả cuối (succeeded/failed) luôn được ghi.
 */
function statusGuard(status: TransferStatus) {
  return status === "processing"
    ? { status: { in: ["pending" as const, "processing" as const] } }
    : {};
}

function transferData(update: TransferUpdate) {
  return {
    status: update.status,
    failureReason: update.failureReason,
    rawResponse: update.raw,
  };
}

export function markRefundResult(refundId: string, result: TransferResult) {
  return prisma.refund.updateMany({
    where: { id: refundId, ...statusGuard(result.status) },
    data: {
      ...transferData({ ...result, raw: result.raw as Prisma.InputJsonValue }),
      gatewayRefundId: result.gatewayId,
      processedAt: result.status === "succeeded" ? new Date() : null,
    },
  });
}

export function markPayoutResult(payoutId: string, result: TransferResult) {
  return prisma.payout.updateMany({
    where: { id: payoutId, ...statusGuard(result.status) },
    data: {
      ...transferData({ ...result, raw: result.raw as Prisma.InputJsonValue }),
      gatewayBatchId: result.gatewayId,
      paidAt: result.status === "succeeded" ? new Date() : null,
    },
  });
}

/** Webhook PAYMENT.CAPTURE.REFUNDED / PAYMENT.REFUND.*: khớp theo custom_id hoặc refund id của PayPal. */
export function applyRefundWebhook(
  match: { refundId: string | null; gatewayRefundId: string | null },
  update: TransferUpdate
) {
  const or = [
    ...(match.refundId ? [{ id: match.refundId }] : []),
    ...(match.gatewayRefundId ? [{ gatewayRefundId: match.gatewayRefundId }] : []),
  ];
  if (or.length === 0) return Promise.resolve({ count: 0 });
  return prisma.refund.updateMany({
    where: { OR: or, ...statusGuard(update.status) },
    data: {
      ...transferData(update),
      ...(match.gatewayRefundId && { gatewayRefundId: match.gatewayRefundId }),
      processedAt: update.status === "succeeded" ? new Date() : null,
    },
  });
}

/** Webhook PAYMENT.PAYOUTS-ITEM.*: khớp theo sender_item_id (= Payout.id) hoặc batch id. */
export function applyPayoutItemWebhook(
  match: { payoutId: string | null; batchId: string | null; itemId: string | null },
  update: TransferUpdate
) {
  const or = [
    ...(match.payoutId ? [{ id: match.payoutId }] : []),
    ...(match.batchId ? [{ gatewayBatchId: match.batchId }] : []),
  ];
  if (or.length === 0) return Promise.resolve({ count: 0 });
  return prisma.payout.updateMany({
    where: { OR: or, ...statusGuard(update.status) },
    data: {
      ...transferData(update),
      ...(match.batchId && { gatewayBatchId: match.batchId }),
      ...(match.itemId && { gatewayItemId: match.itemId }),
      paidAt: update.status === "succeeded" ? new Date() : null,
    },
  });
}

/** Webhook PAYMENT.PAYOUTSBATCH.DENIED: cả batch bị từ chối. */
export function applyPayoutBatchDenied(batchId: string, raw: Prisma.InputJsonValue) {
  return prisma.payout.updateMany({
    where: { gatewayBatchId: batchId, status: { in: ["pending", "processing"] } },
    data: { status: "failed", failureReason: "Payout batch DENIED", rawResponse: raw },
  });
}

// ---- Bảng điều khiển provider ----

/** Đơn đã thanh toán, tính vào doanh thu của provider. */
const REVENUE_STATUSES: BookingStatus[] = ["paid", "confirmed", "completed"];
/** Đơn còn hiệu lực chờ khởi hành. */
const UPCOMING_STATUSES: BookingStatus[] = ["pending_confirmation", "paid", "confirmed"];
/** Đơn giữ chỗ chưa thanh toán / hết hạn không tính là đơn đặt. */
const UNCOUNTED_STATUSES: BookingStatus[] = ["pending_payment", "expired"];

type DateRange = { from?: Date; to?: Date };

const createdIn = ({ from, to }: DateRange) =>
  from || to ? { createdAt: { gte: from, lt: to } } : {};

/** Số đơn theo từng trạng thái, tạo trong khoảng thời gian (dùng cho trang báo cáo). */
export async function countByStatus(providerProfileId: string, range: DateRange = {}) {
  const rows = await prisma.tourBooking.groupBy({
    by: ["status"],
    where: { providerProfileId, ...createdIn(range) },
    _count: { _all: true },
  });
  return rows.map((row) => ({ status: row.status, count: row._count._all }));
}

export function countForDashboard(providerProfileId: string, range: DateRange = {}) {
  return prisma.tourBooking.count({
    where: {
      providerProfileId,
      status: { notIn: UNCOUNTED_STATUSES },
      ...createdIn(range),
    },
  });
}

export async function sumRevenue(providerProfileId: string, range: DateRange = {}) {
  const { _sum } = await prisma.tourBooking.aggregate({
    where: { providerProfileId, status: { in: REVENUE_STATUSES }, ...createdIn(range) },
    _sum: { providerAmount: true },
  });
  return Number(_sum.providerAmount ?? 0);
}

export async function findRevenueRows(providerProfileId: string, from: Date) {
  const rows = await prisma.tourBooking.findMany({
    where: { providerProfileId, status: { in: REVENUE_STATUSES }, createdAt: { gte: from } },
    select: { createdAt: true, providerAmount: true },
  });
  return rows.map((row) => ({ date: row.createdAt, value: Number(row.providerAmount) }));
}

export function findUpcomingForProvider(providerProfileId: string, from: Date, take: number) {
  return prisma.tourBooking.findMany({
    where: {
      providerProfileId,
      status: { in: UPCOMING_STATUSES },
      departureDate: { gte: from },
    },
    select: {
      code: true,
      contactName: true,
      tourTitle: true,
      departureDate: true,
      status: true,
      totalAmount: true,
    },
    orderBy: [{ departureDate: "asc" }, { createdAt: "asc" }],
    take,
  });
}

/** Đơn có ngày khởi hành trong [from, to), dùng cho lịch của provider. */
export function findForCalendar(
  providerProfileId: string,
  from: Date,
  to: Date,
  serviceId?: string,
) {
  return prisma.tourBooking.findMany({
    where: {
      providerProfileId,
      status: { notIn: UNCOUNTED_STATUSES },
      departureDate: { gte: from, lt: to },
      ...(serviceId && { tourDeparture: { tourId: serviceId } }),
    },
    select: {
      code: true,
      contactName: true,
      tourTitle: true,
      departureDate: true,
      guests: true,
      status: true,
      totalAmount: true,
    },
    orderBy: [{ departureDate: "asc" }, { createdAt: "asc" }],
  });
}

/** Các sự kiện gần nhất: đơn mới, đơn hủy, thanh toán và hoàn tiền thành công. */
export async function findRecentActivityForProvider(providerProfileId: string, take: number) {
  const bookingSelect = { code: true, tourTitle: true, contactName: true } as const;
  const [created, cancelled, payments, refunds] = await Promise.all([
    prisma.tourBooking.findMany({
      where: { providerProfileId, status: { notIn: UNCOUNTED_STATUSES } },
      select: { ...bookingSelect, createdAt: true },
      orderBy: { createdAt: "desc" },
      take,
    }),
    prisma.tourBooking.findMany({
      where: { providerProfileId, status: "cancelled", cancelledAt: { not: null } },
      select: { ...bookingSelect, cancelledAt: true },
      orderBy: { cancelledAt: "desc" },
      take,
    }),
    prisma.payment.findMany({
      where: { tourBooking: { providerProfileId }, status: "succeeded", paidAt: { not: null } },
      select: { amount: true, paidAt: true, tourBooking: { select: bookingSelect } },
      orderBy: { paidAt: "desc" },
      take,
    }),
    prisma.refund.findMany({
      where: { tourBooking: { providerProfileId }, status: "succeeded", processedAt: { not: null } },
      select: { amount: true, processedAt: true, tourBooking: { select: bookingSelect } },
      orderBy: { processedAt: "desc" },
      take,
    }),
  ]);
  return { created, cancelled, payments, refunds };
}

// ---- Báo cáo toàn sàn (admin) ----

/** Đơn tour tạo trong khoảng thời gian, kèm tỉnh/thành của tour, cho trang báo cáo admin. */
export async function findAdminReportRows(range: { from: Date; to: Date }) {
  const rows = await prisma.tourBooking.findMany({
    where: createdIn(range),
    select: {
      createdAt: true,
      status: true,
      guests: true,
      totalAmount: true,
      platformFee: true,
      providerProfileId: true,
      tourDeparture: { select: { tour: { select: { provinceId: true } } } },
    },
  });
  return rows.map((row) => ({
    createdAt: row.createdAt,
    status: row.status,
    guests: row.guests,
    totalAmount: Number(row.totalAmount),
    platformFee: Number(row.platformFee),
    providerProfileId: row.providerProfileId,
    provinceId: row.tourDeparture?.tour.provinceId ?? null,
  }));
}
