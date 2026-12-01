// Luật thuần của module Đại lý (Plan/ERD_DaiLy) — dùng ở modules/agents.ts, có test ở agent-rules.test.ts.
// Hoa hồng 1 vé dùng chung commissionOf của booking-rules.ts (làm tròn từng vé, A3).

/** Tỷ lệ hoa hồng (A3): rỗng = 0, 0..100, làm tròn 2 số lẻ; sai trả null. */
export function cleanRate(v: unknown): number | null {
  if (v == null || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
}

/** Hôm nay theo giờ Việt Nam, YYYY-MM-DD (C13: chỉ chốt kỳ đã qua). */
export const vnToday = (now = new Date()) => new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Số phải nộp hiện hành = số gốc + tổng điều chỉnh (A7). */
export const dueNowOf = (amountDue: number, adjustments: number[]) => amountDue + adjustments.reduce((a, b) => a + b, 0);

/** Kiểm điều chỉnh công nợ (C14): khác 0; số phải nộp mới không < 0 và không < số đã nộp. Trả câu lỗi hoặc null. */
export function adjustmentError(amountDue: number, currentAdjusted: number, paid: number, amount: number): string | null {
  if (!Number.isInteger(amount) || amount === 0) return 'Số điều chỉnh phải là số nguyên khác 0.';
  const next = amountDue + currentAdjusted + amount;
  if (next < 0) return 'Số phải nộp sau điều chỉnh không được âm.';
  if (next < paid) return 'Số phải nộp sau điều chỉnh không được thấp hơn số tiền đại lý đã nộp.';
  return null;
}

/** Trạng thái khoản nợ sau mỗi lần nộp / hủy nộp / điều chỉnh: hết nợ → settled, còn nợ → open. */
export const debtStatusOf = (remaining: number): 'open' | 'settled' => (remaining <= 0 ? 'settled' : 'open');

/** Kiểm khoảng ngày chốt kỳ (A6, C13): đúng định dạng, từ ≤ đến, đến < hôm nay. */
export function periodRangeError(from: string, to: string, today: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 'Ngày không hợp lệ (dd/mm/yyyy).';
  if (to < from) return 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.';
  if (to >= today) return 'Chỉ chốt được kỳ đã qua (ngày kết thúc phải trước hôm nay).';
  return null;
}
