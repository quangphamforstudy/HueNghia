import type { RateBand } from './types';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Số ngày tính phí: mỗi 24 giờ bắt đầu tính một ngày, tối thiểu 1 ngày. */
export function chargedDays(receivedAt: number, at: number): number {
  return Math.max(1, Math.ceil((at - receivedAt) / DAY_MS));
}

export interface Quote {
  days: number;
  dailyRate: number;
  subtotal: number;
  discount: number;
  total: number;
}

/**
 * Tính phí theo ERD_GiuXe: chọn khoảng theo TỔNG số ngày gửi (trùng mốc → khoảng đứng trước thắng), giá ngày áp cho mọi ngày,
 * mức giảm cố định trừ một lần và không vượt tổng tiền. Không có khoảng phủ số ngày này → null. Chỉ để HIỂN THỊ tạm tính;
 * số tiền chính thức khi trả xe do backend tính từ bảng giá đã chụp trên phiếu.
 */
export function quote(bands: readonly RateBand[], days: number): Quote | null {
  const band = bands.find((b) => b.fromDay <= days && days <= b.throughDay);
  if (!band) return null;
  const subtotal = days * band.dailyRate;
  const discount = Math.min(subtotal, band.discount);
  return { days, dailyRate: band.dailyRate, subtotal, discount, total: subtotal - discount };
}

/** Biển số để so sánh: bỏ ký tự phân cách, viết hoa ("51F-123.45" → "51F12345"). */
export const normalizePlate = (plate: string): string => plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
