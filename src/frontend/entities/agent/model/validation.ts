import type { AgentInput, PeriodInput } from './types';

/** Chỉ các quy tắc có căn cứ ERD_DaiLy. Trùng tên (A2) do backend kiểm và trả 409 — frontend không tự đoán. */
export type Errors<F extends string> = Partial<Record<F, string>>;

/** Tỷ lệ hoa hồng: rỗng = 0, 0..100, làm tròn 2 số lẻ (A3). Trả null khi không hợp lệ. */
export function cleanRate(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  if (s === '') return 0;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return Math.round(n * 100) / 100;
}

export type AgentField = 'name' | 'commissionRate';
export function validateAgent(f: AgentInput): Errors<AgentField> {
  const e: Errors<AgentField> = {};
  if (!f.name.trim()) e.name = 'Vui lòng nhập tên đại lý.';
  if (cleanRate(f.commissionRate) === null) e.commissionRate = 'Hoa hồng phải là số từ 0 đến 100.';
  return e;
}

export type PeriodField = 'name' | 'dateFrom' | 'dateTo';
/** `today` = YYYY-MM-DD theo giờ Việt Nam; chỉ chốt được kỳ đã qua (C13). Backend kiểm lại. */
export function validatePeriod(f: PeriodInput, today: string): Errors<PeriodField> {
  const e: Errors<PeriodField> = {};
  if (!f.name.trim()) e.name = 'Vui lòng nhập tên kỳ.';
  if (!f.dateFrom) e.dateFrom = 'Chọn ngày bắt đầu.';
  if (!f.dateTo) e.dateTo = 'Chọn ngày kết thúc.';
  else if (f.dateFrom && f.dateTo < f.dateFrom) e.dateTo = 'Ngày kết thúc phải từ ngày bắt đầu trở đi.';
  else if (f.dateTo >= today) e.dateTo = 'Chỉ chốt được kỳ đã qua (ngày kết thúc trước hôm nay).';
  return e;
}

export type AmountField = 'amount' | 'reason';
/** Dòng nộp tiền: số nguyên > 0, không vượt số còn lại. */
export function validatePayment(amount: number, remaining: number): Errors<'amount'> {
  if (!Number.isInteger(amount) || amount <= 0) return { amount: 'Số tiền phải là số nguyên lớn hơn 0.' };
  if (amount > remaining) return { amount: 'Số tiền vượt quá số còn phải nộp.' };
  return {};
}

/** Điều chỉnh: số nguyên khác 0, số phải nộp mới không nhỏ hơn 0 và không nhỏ hơn số đã nộp (A7). */
export function validateAdjustment(amount: number, reason: string, dueNow: number, paid: number): Errors<AmountField> {
  const e: Errors<AmountField> = {};
  if (!Number.isInteger(amount) || amount === 0) e.amount = 'Số điều chỉnh phải là số nguyên khác 0 (âm = giảm, dương = tăng).';
  else if (dueNow + amount < Math.max(0, paid)) e.amount = 'Số phải nộp sau điều chỉnh không được nhỏ hơn số đại lý đã nộp.';
  if (!reason.trim()) e.reason = 'Vui lòng nhập lý do điều chỉnh.';
  return e;
}

/** Trạng thái hiển thị của khoản nợ (A7): suy từ số đã nộp, không lưu. */
export function debtStatusLabel(d: { status: string; paidAmount: number; remainingAmount: number }): string {
  if (d.status === 'cancelled') return 'Đã hủy';
  if (d.status === 'settled' || d.remainingAmount <= 0) return 'Đã hoàn tất';
  return d.paidAmount > 0 ? 'Đã nộp một phần' : 'Còn nợ';
}
