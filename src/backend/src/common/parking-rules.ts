// Quy tắc Giữ xe (Plan/ERD_GiuXe): thuần hàm, không đụng DB. Tiền là số nguyên ĐỒNG.
export interface Band { from_day: number; through_day: number; daily_rate_vnd: number; discount_vnd: number }

export const HOUR_MS = 3_600_000;
export const MAX_DAY = 36_500;
export const MAX_BANDS = 50;
export const MAX_VND = 1_000_000_000_000;
/** Loại xe bắt buộc nhập biển số (ERD: license_plate bắt buộc với xe máy / ô tô). */
export const PLATE_REQUIRED_TYPES: readonly string[] = ['Xe máy', 'Ô tô'];

/** Số ngày tính tiền = max(1, ceil(giờ gửi / 24)) theo mốc 24 giờ kể từ lúc nhận (không tính thời điểm âm). */
export const chargedDays = (receivedMs: number, atMs: number): number => Math.max(1, Math.ceil(Math.max(0, atMs - receivedMs) / (24 * HOUR_MS)));

/** Khoảng đầu tiên (theo thứ tự mảng) phủ số ngày: mốc dùng chung thì khoảng đứng trước thắng. Không khoảng nào phủ → null. */
export const bandFor = <T extends Band>(bands: readonly T[], days: number): T | null => bands.find((b) => b.from_day <= days && days <= b.through_day) ?? null;

/** Tạm tính = số ngày × giá ngày của khoảng chọn; giảm = min(tạm tính, mức giảm) trừ MỘT lần. */
export function quote(band: Band, days: number) {
  const subtotal = days * band.daily_rate_vnd;
  const discount = Math.min(subtotal, band.discount_vnd);
  return { subtotal, discount, total: subtotal - discount };
}

/** Lỗi của bảng giá đang soạn (thứ tự mảng = band_order) hoặc null: khoảng đầu từ ngày 1; khoảng sau bắt đầu đúng mốc kết thúc của khoảng trước và kết thúc muộn hơn mốc đó. */
export function bandsError(bands: readonly Band[]): string | null {
  if (!bands.length) return 'Cần ít nhất một khoảng giá.';
  if (bands.length > MAX_BANDS) return `Tối đa ${MAX_BANDS} khoảng giá.`;
  for (const [i, b] of bands.entries()) {
    const at = `Khoảng ${i + 1}`;
    if (![b.from_day, b.through_day, b.daily_rate_vnd, b.discount_vnd].every(Number.isInteger)) return `${at}: ngày và tiền phải là số nguyên.`;
    if (b.daily_rate_vnd < 0 || b.discount_vnd < 0 || b.daily_rate_vnd > MAX_VND || b.discount_vnd > MAX_VND) return `${at}: tiền không hợp lệ.`;
    if (b.from_day < 1 || b.through_day > MAX_DAY) return `${at}: số ngày phải từ 1 đến ${MAX_DAY}.`;
    if (i === 0 ? b.from_day !== 1 : b.from_day !== bands[i - 1].through_day) return i === 0 ? `${at}: khoảng đầu phải bắt đầu từ ngày 1.` : `${at}: phải bắt đầu đúng ngày kết thúc của khoảng trước (${bands[i - 1].through_day}).`;
    if (i === 0 ? b.through_day < b.from_day : b.through_day <= b.from_day) return `${at}: ngày kết thúc phải ${i === 0 ? 'từ ngày bắt đầu' : 'muộn hơn ngày bắt đầu'}.`;
  }
  return null;
}

/** Biển số để so sánh: bỏ dấu phân cách, chữ hoa (khớp chỉ mục parking_tickets_plate_parked_uidx). */
export const plateKey = (s: string | null | undefined) => (s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
