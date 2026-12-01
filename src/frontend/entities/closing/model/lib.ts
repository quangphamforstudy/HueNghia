import type {
  Advance,
  AdvanceReturnInput,
  DenomCategory,
  Denomination,
  ExpenseInput,
  ShiftAdvanceRow,
  ShiftReport,
  ShiftVisible,
  TripManifest,
  TripPart,
  Totals,
} from './types';

/* ============================== KẾT PHƠI ============================== */

export const emptyTotals = (): Totals => ({
  ticketCount: 0,
  passengerCount: 0,
  totalAmount: 0,
  paidAmount: 0,
  unpaidAmount: 0,
  agentTicketCount: 0,
  agentAmount: 0,
  cashAmount: 0,
  transferAmount: 0,
  stationTicketCount: 0,
  roadsidePassengerCount: 0,
});

const KEYS = Object.keys(emptyTotals()) as Array<keyof Totals>;

/** a + b (cộng các phần) hoặc a − b khi sign = −1 (phần chênh). */
export function combineTotals(a: Totals, b: Totals, sign: 1 | -1 = 1): Totals {
  const out = emptyTotals();
  for (const k of KEYS) out[k] = a[k] + sign * b[k];
  return out;
}

/** Tổng các phần đã chụp (BASE + các lần Re-open đã đóng) — luôn bằng số liệu cả phơi tại lần chụp cuối (P3). */
export const sumParts = (parts: readonly TripPart[]): Totals => parts.reduce((acc, p) => combineTotals(acc, p.totals), emptyTotals());

/** Phát sinh CHƯA chụp = số liệu sống − tổng các phần: chính là phần chênh sẽ ghi khi Đóng Re-open (P2, P7). */
export const pendingDelta = (m: Pick<TripManifest, 'summary' | 'parts'>): Totals => combineTotals(m.summary.totals, sumParts(m.parts), -1);

export const isDeltaEmpty = (t: Totals): boolean => KEYS.every((k) => t[k] === 0);

export const openReopen = (m: Pick<TripManifest, 'reopens'>) => m.reopens.find((r) => r.status === 'OPEN') ?? null;

/** Khóa quyền liên quan (ERD_KetPhoi P1, P4): lấy từ session bằng hasPermission ở nơi gọi. */
export interface ClosingPerms {
  /** assign_depart_reopen — Khởi hành, mở / đóng Re-open, nhận lại / sửa tiền ứng, bán thêm. */
  assignDepartReopen: boolean;
  /** edit_after_departure — mở Re-open và sửa vé đã bán trong Re-open. */
  editAfterDeparture: boolean;
  /** freeze_trip — khóa RIÊNG cho Đóng băng / Kết phơi (admin gốc luôn có). */
  freezeTrip: boolean;
  isRoot: boolean;
}

export interface ManifestActions {
  reopen: boolean;
  closeReopen: boolean;
  freeze: boolean;
  receiveAdvance: boolean;
  editAdvanceReturn: boolean;
  editAdvanceGiven: boolean;
}

/**
 * Nút nào được bấm theo trạng thái phơi + khóa quyền. CHỈ khóa giao diện — backend vẫn kiểm lại từng hàm (P6), nên người nhận lại tiền
 * ứng (received_by) so với người sửa được xử ở backend, không đoán ở đây.
 */
export function manifestActions(m: TripManifest, p: ClosingPerms): ManifestActions {
  const frozen = m.frozenAt != null;
  const open = openReopen(m) != null;
  const canReopenKey = p.assignDepartReopen || p.editAfterDeparture;
  const adv = m.advance;
  return {
    reopen: !frozen && !open && canReopenKey,
    closeReopen: !frozen && open && canReopenKey,
    freeze: !frozen && !open && p.freezeTrip,
    // Nhận lần đầu làm được ở mọi lúc sau khởi hành, kể cả đã đóng băng (P4).
    receiveAdvance: p.assignDepartReopen && adv.givenAmount > 0 && adv.returned == null,
    // Sau đóng băng chỉ admin gốc sửa nhận lại (P4, O2).
    editAdvanceReturn: adv.canEditReturn ?? (adv.returned != null && (frozen ? p.isRoot : p.assignDepartReopen || p.isRoot)),
    // Sửa số đã đưa: chưa đóng băng và chưa có dòng nhận lại (O3). Người sửa = người có khóa khởi hành xe (assign_depart_reopen) hoặc admin gốc
    // (chủ chốt 30/10/2026, không còn giới hạn riêng người bấm Khởi hành).
    editAdvanceGiven: adv.canEditGiven ?? (!frozen && adv.returned == null && (p.assignDepartReopen || p.isRoot)),
  };
}

const PRICE_ORDER: Record<DenomCategory, number> = { FARE: 0, ROADSIDE: 1, FREE: 2, AGENT: 3 };

export interface DenomCell {
  count: number;
  amount: number;
}
export interface DenomRow {
  stationId: number;
  stationName: string;
  roadside: DenomCell;
  free: DenomCell;
  agent: DenomCell;
  byPrice: Record<number, DenomCell>;
  /** Tổng vé theo mệnh giá + rước đường + miễn phí (KHÔNG gồm vé đại lý — đại lý tự thu, P3). */
  total: DenomCell;
}
export interface DenomGrid {
  /** Các mệnh giá có vé, tăng dần — thành cột của lưới. */
  prices: number[];
  rows: DenomRow[];
}

const cell = (): DenomCell => ({ count: 0, amount: 0 });

/** Dựng lưới "Chi tiết mệnh giá" trạm × (RƯỚC, FREE, từng mệnh giá, ĐẠI LÝ, TỔNG) từ các dòng trip_closing_denomination. */
export function pivotDenominations(list: readonly Denomination[]): DenomGrid {
  const prices = [...new Set(list.filter((d) => d.category === 'FARE' && d.unitPrice != null).map((d) => d.unitPrice as number))].sort((a, b) => a - b);
  const byStation = new Map<number, DenomRow>();
  const sorted = [...list].sort((a, b) => a.stationId - b.stationId || PRICE_ORDER[a.category] - PRICE_ORDER[b.category]);
  for (const d of sorted) {
    let row = byStation.get(d.stationId);
    if (!row) {
      row = { stationId: d.stationId, stationName: d.stationName, roadside: cell(), free: cell(), agent: cell(), byPrice: {}, total: cell() };
      byStation.set(d.stationId, row);
    }
    const target =
      d.category === 'ROADSIDE'
        ? row.roadside
        : d.category === 'FREE'
          ? row.free
          : d.category === 'AGENT'
            ? row.agent
            : (row.byPrice[d.unitPrice ?? 0] ??= cell());
    target.count += d.seatCount;
    target.amount += d.amount;
    if (d.category !== 'AGENT') {
      row.total.count += d.seatCount;
      row.total.amount += d.amount;
    }
  }
  return { prices, rows: [...byStation.values()] };
}

/** 280000 → "280k" (nhãn cột mệnh giá, như tsFormatMoneyShort của bản cũ). */
export function moneyShort(n: number): string {
  if (n % 1000 === 0) return `${n / 1000}k`;
  return `${(n / 1000).toLocaleString('vi-VN')}k`;
}

/** Cộng dòng tiền ứng (đã đưa − nhận lại) — hiển thị "chênh" cho phơi. */
export const advanceShortfall = (a: Advance): number => (a.returned ? a.givenAmount - a.returned.returnedAmount : 0);

export type AdvanceReturnField = 'returnedAmount' | 'shortfallReason';

/** Nhận lại tiền ứng (P4): 0 ≤ trả ≤ đã ứng; trả thiếu thì BẮT BUỘC nêu lý do (xăng…). */
export function validateAdvanceReturn(input: AdvanceReturnInput, given: number): Partial<Record<AdvanceReturnField, string>> {
  const errors: Partial<Record<AdvanceReturnField, string>> = {};
  const n = input.returnedAmount;
  if (!Number.isInteger(n) || n < 0) errors.returnedAmount = 'Nhập số tiền tài xế giao lại (0 trở lên).';
  else if (n > given) errors.returnedAmount = `Không được lớn hơn tiền đã ứng (${given.toLocaleString('vi-VN')}đ).`;
  else if (n < given && !input.shortfallReason.trim()) errors.shortfallReason = 'Trả thiếu thì phải ghi lý do (xăng, phí đường…).';
  return errors;
}

/** Tiền ứng đã đưa (lúc Khởi hành / sửa): số nguyên ≥ 0, bội số 1.000đ (cùng quy ước các ô tiền khác). */
export function validateAdvanceGiven(n: number): string | null {
  if (!Number.isInteger(n) || n < 0) return 'Nhập tiền ứng từ 0 trở lên.';
  if (n % 1000 !== 0) return 'Tiền ứng phải là bội số của 1.000đ.';
  return null;
}

/* ============================== KẾT CA ============================== */

/**
 * Ô tiền nhập theo NGHÌN (đuôi ".000đ" cố định): "3.920" → 3.920.000đ. Cho nhập ÂM (khi số phải nộp âm vì hoàn nhiều hơn thu, S8).
 * Bỏ trống / chỉ có dấu "-" → null (chưa nhập — khác với 0, vì ô bắt buộc gõ cả khi bằng 0).
 */
export function parseThousands(text: string): number | null {
  const digits = text.replace(/\D/g, '');
  if (!digits) return null;
  const n = parseInt(digits, 10) * 1000;
  return text.trim().startsWith('-') && n !== 0 ? -n : n;
}

/** Chuẩn hóa chữ đang gõ: giữ dấu "-" ở đầu và các chữ số, chèn dấu chấm ngăn nghìn ("3920" → "3.920"). */
export function formatThousands(text: string, allowNegative = true): string {
  const neg = allowNegative && text.trim().startsWith('-');
  const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return neg ? '-' : '';
  return `${neg ? '-' : ''}${parseInt(digits, 10).toLocaleString('vi-VN')}`;
}

export interface AdvanceTotals {
  given: number;
  returned: number;
}
export function advanceTotals(rows: readonly ShiftAdvanceRow[]): AdvanceTotals {
  return rows.reduce(
    (acc, r) => ({ given: acc.given + (r.kind === 'given' ? r.amount : 0), returned: acc.returned + (r.kind === 'returned' ? r.amount : 0) }),
    { given: 0, returned: 0 },
  );
}

/** Dòng tiền ứng là phần CHÊNH do sửa sau khi ca trước đã đếm bản cũ (revision > 1, S7a). */
export const isAdvanceAdjustment = (r: Pick<ShiftAdvanceRow, 'revision'>): boolean => r.revision > 1;

/** Dòng Chi đang gõ trên form (chuỗi). amount tính theo nghìn đồng. */
export interface ExpenseDraft {
  reason: string;
  amount: string;
  approver: string;
}
export const blankExpense = (): ExpenseDraft => ({ reason: '', amount: '', approver: '' });

/**
 * Dòng Chi (S6): dòng bỏ trắng hoàn toàn thì không lưu; dòng có nội dung thì PHẢI có lý do và số tiền > 0 (DB CHECK amount > 0,
 * reason NOT NULL) — code bản cũ giữ cả dòng thiếu nên chặn ở đây trước khi gửi. error là câu báo cho dòng đầu tiên sai.
 */
export function collectExpenses(drafts: readonly ExpenseDraft[]): { items: ExpenseInput[]; error: string | null } {
  const items: ExpenseInput[] = [];
  for (const [i, d] of drafts.entries()) {
    const reason = d.reason.trim();
    const approver = d.approver.trim();
    const amount = parseThousands(d.amount);
    if (!reason && !approver && !amount) continue;
    if (!reason) return { items: [], error: `Dòng chi ${i + 1}: thiếu lý do chi.` };
    if (!amount || amount <= 0) return { items: [], error: `Dòng chi ${i + 1}: số tiền chi phải lớn hơn 0.` };
    items.push({ reason, amount, approver });
  }
  return { items, error: null };
}

/** payable = cash + transfer − chi − tiền ứng đã đưa + tiền ứng nhận lại (S8). Có thể ÂM. */
export function shiftPayable(r: Pick<ShiftReport, 'cashAmount' | 'transferAmount' | 'advances'>, expenseTotal: number): number {
  const a = advanceTotals(r.advances);
  return r.cashAmount + r.transferAmount - expenseTotal - a.given + a.returned;
}

/** diff = thực tế (tiền mặt + chuyển khoản) − số phải nộp (S8). 0 = khớp. */
export const shiftDiff = (actualCash: number, actualTransfer: number, payable: number): number => actualCash + actualTransfer - payable;

/** Kết ca rỗng (không dòng đếm, không chi, không dòng ứng, mọi số đếm 0) bị từ chối (S2). */
export const isShiftEmpty = (r: ShiftReport, expenseCount: number): boolean =>
  r.stations.length === 0 && r.advances.length === 0 && r.soldTicketCount === 0 && r.bookedTicketCount === 0 && expenseCount === 0;

/** S1: mục của màn Kết ca theo khóa quyền (backend tính). Backend cũ / mock không trả → hiện hết. */
export const shiftVisible = (r: Pick<ShiftReport, 'visible' | 'showAdvance'>): ShiftVisible =>
  r.visible ?? { money: true, sold: true, booked: true, advance: r.showAdvance, expense: true };
/** S1: nút Kết ca dùng được (có khóa hoặc còn dòng chưa đếm). Backend cũ / mock không trả → luôn được. */
export const shiftCanClose = (r: Pick<ShiftReport, 'canClose'>): boolean => r.canClose ?? true;

export type ShiftField = 'actualCash' | 'actualTransfer' | 'ack' | 'note' | 'staff';

/** Kiểm tra form kết ca (S8, S13): hai ô thực tế bắt buộc gõ (0 cũng phải gõ), ô xác nhận bắt buộc, kết thay phải có ghi chú. */
export function validateShiftForm(f: {
  actualCash: string;
  actualTransfer: string;
  ack: boolean;
  note: string;
  onBehalf: boolean;
  staffChosen: boolean;
}): Partial<Record<ShiftField, string>> {
  const e: Partial<Record<ShiftField, string>> = {};
  if (f.onBehalf && !f.staffChosen) e.staff = 'Chọn nhân viên cần kết ca thay.';
  if (parseThousands(f.actualCash) == null) e.actualCash = 'Nhập tiền mặt kiểm đếm thực tế (gõ 0 nếu không có).';
  if (parseThousands(f.actualTransfer) == null) e.actualTransfer = 'Nhập chuyển khoản thực tế (gõ 0 nếu không có).';
  if (f.onBehalf && !f.note.trim()) e.note = 'Kết ca thay phải ghi chú lý do (nhân viên nghỉ việc / tài khoản bị khóa).';
  if (!f.ack) e.ack = 'Tích xác nhận đã kiểm tra số liệu đối soát.';
  return e;
}
