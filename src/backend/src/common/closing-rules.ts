// Quy tắc THUẦN của Kết phơi (= Đóng băng) + Kết ca (không phụ thuộc Nest/Prisma), bám Plan/ERD_KetPhoi, Plan/ERD_KetCa và
// src/frontend/entities/closing/{api/closingApi,model/lib}.ts — hai bên phải cùng câu chữ / cùng công thức. Backend là nơi quyết định; frontend chỉ chặn sớm.

/** Các cột số của trip_part / trip_closing (ERD_KetPhoi P3). Ở trip_part REOPEN / FINAL_ADJ là phần CHÊNH nên có thể ÂM. */
export interface Totals {
  ticket_count: number;
  passenger_count: number;
  total_amount: number;
  paid_amount: number;
  unpaid_amount: number;
  agent_ticket_count: number;
  agent_amount: number;
  cash_amount: number;
  transfer_amount: number;
  station_ticket_count: number;
  roadside_passenger_count: number;
}
export const TOTAL_KEYS: readonly (keyof Totals)[] = [
  'ticket_count', 'passenger_count', 'total_amount', 'paid_amount', 'unpaid_amount', 'agent_ticket_count', 'agent_amount', 'cash_amount', 'transfer_amount',
  'station_ticket_count', 'roadside_passenger_count',
];
export const emptyTotals = (): Totals => ({
  ticket_count: 0, passenger_count: 0, total_amount: 0, paid_amount: 0, unpaid_amount: 0, agent_ticket_count: 0, agent_amount: 0, cash_amount: 0, transfer_amount: 0,
  station_ticket_count: 0, roadside_passenger_count: 0,
});
/** a + sign × b theo từng cột. */
export function combineTotals(a: Totals, b: Totals, sign: 1 | -1 = 1): Totals {
  const out = emptyTotals();
  for (const k of TOTAL_KEYS) out[k] = a[k] + sign * b[k];
  return out;
}
export const sumTotals = (list: readonly Totals[]): Totals => list.reduce((acc, t) => combineTotals(acc, t), emptyTotals());
export const isZeroTotals = (t: Totals): boolean => TOTAL_KEYS.every((k) => t[k] === 0);

export const CATEGORIES = ['FARE', 'ROADSIDE', 'FREE', 'AGENT'] as const;
export type Category = (typeof CATEGORIES)[number];
/** ERD_KetPhoi P3: mỗi vé vào ĐÚNG MỘT nhóm theo thứ tự đại lý → rước đường → miễn phí → theo mệnh giá. */
export function categoryOf(t: { agent: boolean; guest_type: string; unit_price: number }): Category {
  if (t.agent) return 'AGENT';
  if (t.guest_type === 'Rước đường') return 'ROADSIDE';
  if (t.unit_price === 0) return 'FREE';
  return 'FARE';
}

export const MONEY_UNIT = 1000;
const money = (n: number) => `${n.toLocaleString('vi-VN')}đ`;

/** Tiền ứng đã đưa (lúc Khởi hành / sửa): số nguyên ≥ 0, bội số 1.000đ. */
export function advanceGivenError(n: unknown): string | null {
  if (!Number.isInteger(n) || (n as number) < 0) return 'Nhập tiền ứng từ 0 trở lên.';
  if ((n as number) % MONEY_UNIT !== 0) return 'Tiền ứng phải là bội số của 1.000đ.';
  return null;
}

/** Nhận lại tiền ứng (P4): 0 ≤ trả ≤ đã ứng; trả thiếu thì BẮT BUỘC nêu lý do. */
export function advanceReturnError(returned: unknown, given: number, reason: string | null | undefined): string | null {
  if (!Number.isInteger(returned) || (returned as number) < 0) return 'Nhập số tiền tài xế giao lại (0 trở lên).';
  if ((returned as number) > given) return `Số tiền trả lại phải từ 0 đến ${money(given)}.`;
  if ((returned as number) < given && !reason?.trim()) return 'Trả thiếu thì phải ghi lý do (xăng, phí đường…).';
  return null;
}

export interface ExpenseIn {
  reason: string;
  amount: number;
  approver?: string | null;
}
/** Dòng Chi (ERD_KetCa S6): dòng có nội dung PHẢI có lý do và số tiền > 0 (bội số 1.000đ). Trả lỗi dòng đầu tiên sai. */
export function expensesError(list: readonly ExpenseIn[]): string | null {
  for (const [i, e] of list.entries()) {
    if (!e.reason?.trim()) return `Dòng chi ${i + 1}: thiếu lý do chi.`;
    if (!Number.isInteger(e.amount) || e.amount <= 0) return `Dòng chi ${i + 1}: số tiền chi phải lớn hơn 0.`;
    if (e.amount % MONEY_UNIT !== 0) return `Dòng chi ${i + 1}: số tiền chi phải là bội số của 1.000đ.`;
  }
  return null;
}

/** Tiền thực tế nhân viên nhập (S8): số nguyên bội số 1.000đ, được ÂM. */
export const actualError = (n: unknown): string | null => (!Number.isInteger(n) || (n as number) % MONEY_UNIT !== 0 ? 'Tiền thực tế phải là số nguyên, bội số 1.000đ.' : null);

/** payable = cash + transfer − chi − tiền ứng đã đưa + tiền ứng nhận lại (S8). Có thể ÂM. */
/** `advanceExpense` = phần tiền ứng đã tính thành dòng chi "Ứng xe" (nằm trong `expense`, cộng lại để không trừ hai lần). */
export const payableOf = (s: { cash: number; transfer: number; expense: number; given: number; returned: number; advanceExpense?: number }) =>
  s.cash + s.transfer - s.expense - s.given + s.returned + (s.advanceExpense ?? 0);
/** diff = thực tế (tiền mặt + chuyển khoản) − số phải nộp (S8). */
export const diffOf = (actualCash: number, actualTransfer: number, payable: number) => actualCash + actualTransfer - payable;

/**
 * Phần CHÊNH tiền ứng cần đếm (S7): số hiện hành − số đã đếm. `baseline` = số revision 1 khi phơi / dòng nhận lại tạo TRƯỚC mốc shift_closing_start_at
 * (coi như đã đếm, S12), 0 nếu tạo sau mốc; `counted` = tổng các dòng shift_closing_advance cùng loại đã ghi. 0 = không có gì để đếm.
 */
export const advanceDelta = (current: number, baseline: number, counted: number) => current - baseline - counted;

/** Nhãn phơi: "HH:MM - tuyến" (cùng cách frontend). */
export const tripLabelOf = (time: string, route: string) => `${time.slice(0, 5)} - ${route}`;

/** ERD_KetCa S13: kết thay chỉ cho tài khoản đã bị khóa hoặc nhân viên không còn làm việc. null = không kết thay được. */
export function pendingReason(u: { is_active: boolean; status_code: string | null; locks_account: boolean | null }): 'locked' | 'resigned' | null {
  if (u.status_code === 'left') return 'resigned';
  if (!u.is_active || u.locks_account) return 'locked';
  return null;
}

/* ---------- ERD_KetCa S1: mục nào HIỆN theo khóa quyền ---------- */

export interface ShiftVisibility {
  /** Tiền vé theo trạm (thu nốt, hoàn sau bán, cọc tiền mặt mình thu). */
  money: boolean;
  sold: boolean;
  booked: boolean;
  /** Mục tiền ứng cho tài xế (S7). */
  advance: boolean;
  /** Mục Chi: mọi người kết ca đều có. */
  expense: boolean;
}
/**
 * S1: khóa chỉ quyết định mục nào HIỆN khi chưa có dòng; dòng chưa đếm luôn hiện (người bị rút khóa vẫn tự kết phần còn lại).
 * sell_ticket đã gồm book_ticket (dat-ve-erd B16): sell → tiền, số vé bán, số vé đặt; book → số vé đặt + cọc tiền mặt mình thu; assign_depart_reopen → tiền ứng.
 * `all` = admin gốc (đủ mọi khóa). canClose: nút Kết ca hiện cho người có ít nhất một khóa HOẶC còn dòng chưa đếm.
 */
export function shiftVisibility(
  keys: { all: boolean; has: (k: string) => boolean },
  lines: { money: number; sold: number; booked: number; advance: number },
): { visible: ShiftVisibility; canClose: boolean } {
  const sell = keys.all || keys.has('sell_ticket');
  const book = sell || keys.has('book_ticket');
  const dispatch = keys.all || keys.has('assign_depart_reopen');
  const visible: ShiftVisibility = {
    money: book || lines.money > 0,
    sold: sell || lines.sold > 0,
    booked: book || lines.booked > 0,
    advance: dispatch || lines.advance > 0,
    expense: true,
  };
  return { visible, canClose: sell || book || dispatch || lines.money + lines.sold + lines.booked + lines.advance > 0 };
}

/* ---------- ERD_KetCa S12: migrate hn_ts_shift_closings_v1 (localStorage) ---------- */

export interface LegacyShift {
  staffId: string;
  closedAt: Date;
  cash: number;
  transfer: number;
  actualCash: number;
  actualTransfer: number;
  diff: number;
  expenses: { reason: string; amount: number; approver: string | null }[];
  note: string | null;
}
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
/**
 * Một bản ghi cũ → dòng shift_closing legacy (S12 b): lấy nguyên cashAmount, transferAmount, actualCash, actualTransfer, diffAmount; chiItems chỉ lấy dòng amount > 0
 * (CHECK amount > 0), thiếu lý do thì 'Không ghi lý do'; dòng amount = 0 bỏ. time = ISO hoặc mili giây. Trả chuỗi lỗi nếu bản ghi không dùng được.
 */
export function normalizeLegacyShift(rec: unknown): LegacyShift | string {
  if (rec == null || typeof rec !== 'object') return 'bản ghi không phải object';
  const r = rec as Record<string, unknown>;
  const staffId = String(r.staffId ?? r.username ?? '').trim();
  if (!staffId) return 'thiếu staffId';
  const t = typeof r.time === 'number' ? new Date(r.time) : new Date(String(r.time ?? ''));
  if (Number.isNaN(t.getTime())) return 'thiếu hoặc sai time';
  const items = Array.isArray(r.chiItems) ? r.chiItems : [];
  const expenses = items
    .map((x) => (x ?? {}) as Record<string, unknown>)
    .filter((x) => num(x.amount) > 0)
    .map((x) => ({ reason: String(x.reason ?? '').trim() || 'Không ghi lý do', amount: num(x.amount), approver: String(x.approver ?? '').trim() || null }));
  const note = String(r.note ?? '').trim();
  return {
    staffId, closedAt: t, cash: num(r.cashAmount), transfer: num(r.transferAmount), actualCash: num(r.actualCash), actualTransfer: num(r.actualTransfer), diff: num(r.diffAmount), expenses,
    note: note || null,
  };
}
