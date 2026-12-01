// Quy tắc THUẦN của module Đặt vé (không phụ thuộc Nest/Prisma), bám Plan/ERD_DatVe và src/frontend/entities/ticket/{api/ticketApi,model/lib,model/validation}.ts —
// hai bên phải cùng câu chữ / cùng công thức. Backend là nơi quyết định; frontend chỉ chặn sớm.

/** B16: sell_ticket BAO GỒM book_ticket. */
export const BOOK_KEYS = ['book_ticket', 'sell_ticket'] as const;
export const SELL_KEYS = ['sell_ticket'] as const;

export const GUEST_TYPES = ['Khách trạm', 'Trung chuyển', 'Rước đường'] as const;
export const PAY_METHODS = ['Tiền mặt', 'Chuyển khoản'] as const;
export const ADJUST_DEPOSIT_REASON = 'Điều chỉnh cọc khi sửa vé';
/** B35 / C19: giá mặc định của ghế phụ. */
export const DEFAULT_SUB_SEAT_PRICE = 280_000;

const pad = (n: number, w: number) => String(n).padStart(w, '0');
export const ticketNoOf = (n: number) => `SGCD-${pad(n, 4)}`;
export const customerCodeOf = (n: number) => `KH${pad(n, 4)}`;
export const agentCodeOf = (n: number) => `DL${pad(n, 3)}`;

/** SĐT chính chuẩn hoá (B14, B29): số đầu trong chuỗi, bỏ khoảng trắng . -, "+84" đầu → "0". Rỗng → ''. */
export function normalizePhone(raw: string | null | undefined): string {
  const first = (raw ?? '').split(',')[0] ?? '';
  const digits = first.replace(/[\s.-]/g, '');
  return digits.startsWith('+84') ? `0${digits.slice(3)}` : digits;
}
export const PHONE_RE = /^0\d{8,10}$/;

export interface InfoInput {
  customer_name?: string | null;
  phone?: string | null;
  phone_extra?: string[] | null;
  guest_type: string;
  first_stop: string;
  last_stop: string;
  pickup_address?: string | null;
}

/**
 * B4 / B29 (cùng bộ với frontend validateTicket): trả câu lỗi đầu tiên hoặc null.
 * `editing` = sửa vé hold cũ: SĐT / tên chỉ bắt buộc nếu trước giờ ô đó có giá trị.
 */
export function infoError(i: InfoInput, s: { requirePhone: boolean; requireName: boolean }, editing?: { phone: string | null; customer_name: string | null }): string | null {
  const phone = normalizePhone(i.phone);
  const needPhone = editing ? !!normalizePhone(editing.phone) : s.requirePhone;
  const needName = editing ? !!editing.customer_name?.trim() : s.requireName;
  if (needPhone && !phone) return 'Vui lòng nhập số điện thoại.';
  if (phone && !PHONE_RE.test(phone)) return 'Số điện thoại không hợp lệ.';
  for (const extra of i.phone_extra ?? []) {
    const p = normalizePhone(extra);
    if (p && !PHONE_RE.test(p)) return `Số điện thoại phụ "${extra}" không hợp lệ.`;
  }
  if (needName && !i.customer_name?.trim()) return 'Vui lòng nhập họ tên khách.';
  if (!(GUEST_TYPES as readonly string[]).includes(i.guest_type)) return 'Loại khách không hợp lệ.';
  if (!i.last_stop?.trim()) return 'Vui lòng chọn trạm đến.';
  if (i.guest_type === 'Trung chuyển' && !i.pickup_address?.trim()) return 'Khách trung chuyển phải có điểm trung chuyển đi.';
  if (i.guest_type === 'Rước đường') {
    if (!i.pickup_address?.trim()) return 'Khách rước đường phải có địa điểm rước.';
    if (!i.first_stop?.trim()) return 'Khách rước đường phải có trạm đi.';
  }
  return null;
}

/** B4: đơn giá nguyên không âm; 0đ phải có lý do. */
export function priceError(unitPrice: number, zeroReason: string | null | undefined): string | null {
  if (!Number.isInteger(unitPrice) || unitPrice < 0) return 'Giá vé phải là số nguyên không âm.';
  if (unitPrice % 1000 !== 0) return 'Giá vé phải là bội số của 1.000đ.';
  if (unitPrice === 0 && !zeroReason?.trim()) return 'Giá vé 0đ phải nhập lý do.';
  return null;
}

/** B5: giá điền sẵn của cặp trạm khách chọn; ghế đôi dùng giá đôi. Giá đôi 0 = loại xe này KHÔNG có ghế đôi (xem doubleSeatError), không tự nhân đôi giá đơn. */
export const fareFor = (f: { price: number; double_seat_price: number }, isDouble: boolean) => (isDouble ? f.double_seat_price : f.price);

/** Chọn ghế đôi mà bảng giá (loại xe + cặp trạm) không có giá ghế đôi — hoặc không có giá nào — → câu lỗi, ngược lại null. */
export const doubleSeatError = (fare: { double_seat_price: number } | null | undefined, isDouble: boolean) =>
  isDouble && (!fare || fare.double_seat_price <= 0) ? 'Không bán ghế đôi: bảng giá của loại xe / cặp trạm này chưa có giá ghế đôi.' : null;

export interface TripLockInput {
  tripStatus: 'open' | 'cancelled';
  hasManifest: boolean;
  hasOpenReopen: boolean;
  /** Phơi đã Đóng băng (kết phơi): khóa hẳn (ERD_KetPhoi P1). */
  frozen?: boolean;
}
/**
 * B12 + quyết định 23 + ERD_KetPhoi: phơi hủy → không ai ghi; đã đóng băng → khóa hẳn; đã khởi hành mà không có Re-open đang mở → không ai ghi
 * (kể cả admin gốc và người có edit_after_departure: sau khởi hành chỉ ghi được TRONG một lần Re-open).
 */
export function tripLockError(t: TripLockInput): string | null {
  if (t.tripStatus === 'cancelled') return 'Phơi đã hủy — không đặt / bán vé được.';
  if (t.frozen) return 'Phơi đã kết phơi (đóng băng) — khóa hẳn, không ghi vé hoặc tiền được.';
  if (t.hasManifest && !t.hasOpenReopen) return 'Phơi đã khởi hành, chưa Re-open — không thao tác vé được.';
  return null;
}

/** Giờ khởi hành (cột DATE + TIME lưu theo giờ Việt Nam) → thời điểm tuyệt đối. */
export const departAt = (date: Date, time: Date) => new Date(`${date.toISOString().slice(0, 10)}T${time.toISOString().slice(11, 19)}+07:00`);

/** Khung giờ theo giờ khởi hành: sáng 00–12, chiều 12–18, tối 18–24 (B34). */
export const hourSlot = (hhmm: string) => (Number(hhmm.slice(0, 2)) < 12 ? 'morning' : Number(hhmm.slice(0, 2)) < 18 ? 'afternoon' : 'evening');

/** Hoa hồng đại lý (quyết định 19): làm tròn từng vé. */
export const commissionOf = (totalAmount: number, ratePercent: number | null) => Math.round((totalAmount * (ratePercent ?? 0)) / 100);

/** Đã thu ròng = deposit + payment + transfer_in − refund − transfer_out (B1, B23). */
export type PayKind = 'deposit' | 'payment' | 'refund' | 'transfer_out' | 'transfer_in';
export const netPaid = (rows: { kind: string; amount: number }[]) =>
  rows.reduce((a, p) => a + (p.kind === 'deposit' || p.kind === 'payment' || p.kind === 'transfer_in' ? p.amount : -p.amount), 0);
export const depositSum = (rows: { kind: string; amount: number }[]) => rows.filter((p) => p.kind === 'deposit').reduce((a, p) => a + p.amount, 0);

/**
 * Tiền đi theo vé (ERD_KetPhoi P3): chia số tiền chuyển theo tỷ lệ đã thu ròng từng phương thức của vé nguồn (làm tròn xuống, phần dư ở phương thức lớn nhất).
 * Vé nguồn không có dòng method (dữ liệu cũ) hoặc không thu ròng dương → coi là Tiền mặt.
 */
export function splitByMethod(rows: { kind: string; amount: number; method: string | null }[], amount: number): { method: string; amount: number }[] {
  const net = new Map<string, number>();
  for (const r of rows) {
    const m = r.method ?? 'Tiền mặt';
    net.set(m, (net.get(m) ?? 0) + (r.kind === 'deposit' || r.kind === 'payment' || r.kind === 'transfer_in' ? r.amount : -r.amount));
  }
  const pos = [...net].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = pos.reduce((s, [, v]) => s + v, 0);
  if (!total) return [{ method: 'Tiền mặt', amount }];
  if (pos.length === 1) return [{ method: pos[0][0], amount }];
  const parts = pos.map(([method, v]) => ({ method, amount: Math.floor((amount * v) / total) }));
  parts[0].amount += amount - parts.reduce((s, p) => s + p.amount, 0);
  return parts.filter((p) => p.amount > 0);
}

/** B6: phần tiền chuyển theo tỷ lệ ghế (làm tròn xuống, phần dư ở vé gốc). Vé hold chia CỌC, vé sold chia ĐÃ THU RÒNG; chuyển cả vé thì chuyển hết. */
export function moveShare(status: 'hold' | 'sold', rows: { kind: string; amount: number }[], moved: number, total: number): number {
  const net = netPaid(rows);
  if (moved >= total) return Math.max(0, net);
  const base = status === 'hold' ? Math.min(depositSum(rows), net) : net;
  return Math.max(0, Math.floor((base * moved) / total));
}

/* ---------- Hủy ghế (B9 mục 1–4) ---------- */

export interface PlanTicket {
  id: number;
  status: 'hold' | 'sold';
  group_ticket_id: number | null;
  unit_price: number;
  seatCodes: string[];
  paid: number;
  created_ms: number;
}
export interface CancelPlan {
  tickets: { ticket: PlanTicket; cancelSeats: string[]; remainSeats: number; whole: boolean }[];
  hasSold: boolean;
  /** Cọc chuyển sang vé còn nợ trong nhóm khi hủy hẳn 1 vé. */
  moves: { from: number; to: number; amount: number }[];
  refundMax: number;
}

/** Kế hoạch tiền khi hủy các ghế (cùng công thức với frontend planCancel): vé nhận chỉ là vé HOLD còn nợ, tối đa số còn nợ, ưu tiên vé tạo sớm nhất. */
export function planCancel(all: PlanTicket[], seatOwner: Map<string, number>, codes: string[]): CancelPlan {
  const byId = new Map(all.map((t) => [t.id, t]));
  const picked = new Map<number, string[]>();
  for (const code of codes) {
    const id = seatOwner.get(code);
    if (id == null || !byId.has(id)) continue;
    picked.set(id, [...(picked.get(id) ?? []), code]);
  }
  const plans = [...picked].map(([id, cancelSeats]) => {
    const ticket = byId.get(id)!;
    const remainSeats = ticket.seatCodes.length - cancelSeats.length;
    return { ticket, cancelSeats, remainSeats, whole: remainSeats <= 0 };
  });
  const wholeIds = new Set(plans.filter((p) => p.whole).map((p) => p.ticket.id));
  const room = new Map<number, number>();
  const moves: CancelPlan['moves'] = [];
  let refundMax = 0;
  for (const p of plans) {
    const paid = Math.max(0, p.ticket.paid);
    if (!p.whole) {
      refundMax += Math.max(0, paid - p.ticket.unit_price * p.remainSeats);
      continue;
    }
    let left = paid;
    const mates = p.ticket.group_ticket_id == null ? [] : all.filter((x) => x.group_ticket_id === p.ticket.group_ticket_id);
    const receivers = mates.filter((x) => x.id !== p.ticket.id && !wholeIds.has(x.id) && x.status === 'hold').sort((a, b) => a.created_ms - b.created_ms || a.id - b.id);
    for (const r of receivers) {
      if (left <= 0) break;
      const cap = room.get(r.id) ?? Math.max(0, r.unit_price * r.seatCodes.length - r.paid);
      const amount = Math.min(cap, left);
      if (amount <= 0) continue;
      moves.push({ from: p.ticket.id, to: r.id, amount });
      room.set(r.id, cap - amount);
      left -= amount;
    }
    refundMax += left;
  }
  return { tickets: plans, hasSold: plans.some((p) => p.ticket.status === 'sold'), moves, refundMax };
}

/** Số ms từ `now` tới lần chạy kế tiếp lúc `hour`:00 giờ Việt Nam (UTC+7, không có giờ mùa hè) — bộ hẹn giờ dọn lịch sử vé (B33). Luôn > 0. */
export function msUntilNextRun(now: number, hour = 3): number {
  const DAY = 86_400_000;
  const vn = now + 7 * 3_600_000; // đồng hồ VN dưới dạng UTC
  const next = Math.floor(vn / DAY) * DAY + hour * 3_600_000;
  return (next > vn ? next : next + DAY) - vn;
}

/** Bỏ dấu + hạ chữ thường (tìm tên không dấu, B14). */
export const fold = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();

/* ---------- C13 nối tuyến: chặng của vé trên lộ trình phơi ---------- */

/** Chặng [from, to) theo CHỈ SỐ trạm trong route_stops (0 = trạm đầu); null = chiếm cả tuyến (vé không có mã trạm hoặc trạm không nằm trên lộ trình). */
export type Seg = { from: number; to: number } | null;

/** Chặng của vé từ mã trạm đi / đến; `stops` = mã trạm theo thứ tự xe đi (trạm đi, các trạm nhận thêm, trạm đến). */
export function segOf(stops: number[], from: number | null | undefined, to: number | null | undefined): Seg {
  if (from == null || to == null) return null;
  const f = stops.indexOf(from);
  const t = stops.indexOf(to);
  return f < 0 || t < 0 || f >= t ? null : { from: f, to: t };
}

/** C15: trạm đi / đến đều nằm trên lộ trình mà trạm đi không đứng trước trạm đến → thông báo lỗi (sai chiều); ngoài lộ trình hoặc thiếu mã trạm thì không kiểm. */
export function routeOrderError(stops: number[], from: number | null | undefined, to: number | null | undefined): string | null {
  if (from == null || to == null) return null;
  const f = stops.indexOf(from);
  const t = stops.indexOf(to);
  return f >= 0 && t >= 0 && f >= t ? 'Trạm đi phải đứng trước trạm đến trên lộ trình của phơi (đi đúng chiều).' : null;
}

/** Hai chặng chồng nhau? Xuống ở B rồi lên ở B không tính là chồng; chặng null (cả tuyến) chồng với mọi chặng. */
export const segOverlap = (a: Seg, b: Seg) => a == null || b == null || (a.from < b.to && b.from < a.to);

/** YYYY-MM-DD là ngày CÓ THẬT (31/02 và tháng 13 không hợp lệ; Date.parse tự đổi 31/02 sang tháng sau nên không dùng). */
export function isRealDate(s: string): boolean {
  const t = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
}
