import type { Coupon } from "@prisma/client";

export function couponIssue(coupon: Coupon | null, subtotal: number, now = new Date()) {
  if (!coupon?.isActive) return "Mã giảm giá không tồn tại hoặc đã bị tắt.";
  if (now < coupon.startsAt) return "Mã giảm giá chưa đến thời gian áp dụng.";
  if (now > coupon.expiresAt) return "Mã giảm giá đã hết hạn sử dụng.";
  if (coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit) {
    return "Mã giảm giá đã hết lượt sử dụng.";
  }
  if (subtotal < coupon.minOrderValue) {
    return `Đơn hàng cần tối thiểu ${coupon.minOrderValue.toLocaleString("vi-VN")}₫ để áp dụng mã này.`;
  }
  return null;
}

export function couponDate(value: string, end = false) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00.000"}+07:00`);
    const writtenDay = new Date(date.getTime() + 7 * 3600000);
    return Number.isFinite(writtenDay.getTime()) && writtenDay.toISOString().slice(0, 10) === value ? date : null;
  }
  const date = new Date(value);
  return /^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/i.test(value) && Number.isFinite(date.getTime()) ? date : null;
}
