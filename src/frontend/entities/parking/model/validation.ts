import type { BandInput, RateBand, ReceiveInput } from './types';
import { PLATE_REQUIRED_TYPES } from './types';
import { normalizePlate } from './pricing';

export const MAX_DAY = 36_500;
export const MAX_MONEY = 999_999_999;

const isInt = (s: string, min: number, max: number) => /^\d+$/.test(s.trim()) && Number(s) >= min && Number(s) <= max;

export interface BandErrors {
  throughDay?: string;
  dailyRate?: string;
  discount?: string;
}

/** Ngày bắt đầu của dòng `index`: dòng đầu = 1, các dòng sau = ngày kết thúc dòng trước (null nếu dòng trước chưa hợp lệ). */
export function fromDayOf(rows: readonly BandInput[], index: number): number | null {
  if (index === 0) return 1;
  const prev = rows[index - 1].throughDay;
  return isInt(prev, 1, MAX_DAY) ? Number(prev) : null;
}

export interface BandsCheck {
  /** Lỗi từng dòng (cùng độ dài với `rows`; dòng hợp lệ là {}). */
  rows: BandErrors[];
  general?: string;
}

export function validateBands(rows: readonly BandInput[]): BandsCheck {
  if (!rows.length) return { rows: [], general: 'Thêm ít nhất một khoảng giá.' };
  const errors = rows.map((row, i): BandErrors => {
    const e: BandErrors = {};
    const from = fromDayOf(rows, i);
    if (!isInt(row.throughDay, 1, MAX_DAY)) e.throughDay = `Nhập số nguyên từ 1 đến ${MAX_DAY}.`;
    else if (from !== null && (i === 0 ? Number(row.throughDay) < from : Number(row.throughDay) <= from))
      e.throughDay = `Phải lớn hơn ${from} (ngày ${from} đã thuộc khoảng trước).`;
    if (!row.dailyRate.trim()) e.dailyRate = 'Nhập giá.';
    else if (!isInt(row.dailyRate, 0, MAX_MONEY)) e.dailyRate = 'Giá không hợp lệ.';
    if (row.discount.trim() && !isInt(row.discount, 0, MAX_MONEY)) e.discount = 'Mức giảm không hợp lệ.';
    return e;
  });
  return { rows: errors };
}

export const hasBandErrors = (v: BandsCheck): boolean => !!v.general || v.rows.some((e) => Object.keys(e).length > 0);

/** Dòng soạn (đã qua validateBands) → khoảng giá gửi backend. */
export function toBands(rows: readonly BandInput[]): RateBand[] {
  return rows.map((r, i) => ({
    fromDay: fromDayOf(rows, i) ?? 1,
    throughDay: Number(r.throughDay),
    dailyRate: Number(r.dailyRate),
    discount: r.discount.trim() ? Number(r.discount) : 0,
  }));
}

/** Khoảng giá đã lưu → dòng soạn. */
export const fromBands = (bands: readonly RateBand[]): BandInput[] =>
  bands.map((b) => ({ throughDay: String(b.throughDay), dailyRate: String(b.dailyRate), discount: String(b.discount) }));

export type ReceiveField = 'licensePlate';
/** Biển số bắt buộc với xe máy / ô tô; loại khác để trống được, nhưng đã nhập thì phải có chữ hoặc số. */
export function validateReceive(f: ReceiveInput): Partial<Record<ReceiveField, string>> {
  const plate = f.licensePlate.trim();
  if (PLATE_REQUIRED_TYPES.includes(f.vehicleType) && !normalizePlate(plate)) return { licensePlate: 'Vui lòng nhập biển số.' };
  if (plate && !normalizePlate(plate)) return { licensePlate: 'Biển số không hợp lệ.' };
  return {};
}
