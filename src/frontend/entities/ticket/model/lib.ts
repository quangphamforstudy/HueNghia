import { isPastDepartTime, TRIP_OVERDUE_MS } from '@/shared/lib';
import type {
  BookingTrip,
  CancelKind,
  CreatedTickets,
  FloorType,
  HistoryRow,
  HourSlot,
  RouteStop,
  SeatCancellation,
  SeatMap,
  SeatTicket,
  ShuttleDriverInfo,
  StationOption,
  StopOption,
  Ticket,
  TicketReprint,
  TripAdvFilter,
  TripFare,
  TripSeat,
} from './types';

/**
 * Người bán / người đặt hiển thị ở Lịch sử / Tìm kiếm vé (ERD_ThanhToanOnline R12, ERD_DatVe B34): vé kênh online có sold_by / booked_by là tài khoản hệ thống
 * (system_online) nên hiện tag "Online" thay cho mã / tên nhân viên; vé thường hiện mã (không có thì tên). Chưa có người (vé còn hold chưa bán) → text rỗng (giao diện hiện "—").
 */
function staffLabel(online: boolean, code: string, name: string): { text: string; online: boolean } {
  if (!code && !name) return { text: '', online: false };
  if (online) return { text: 'Online', online: true };
  return { text: code || name, online: false };
}
export const soldByLabel = (r: Pick<HistoryRow, 'channel' | 'soldByCode' | 'soldByName'>) => staffLabel(r.channel === 'online', r.soldByCode, r.soldByName);
export const bookedByLabel = (r: Pick<HistoryRow, 'channel' | 'bookedByCode' | 'bookedByName'>) => staffLabel(r.channel === 'online', r.bookedByCode, r.bookedByName);

/** Câu báo mã vé sau khi đặt / bán: một vé → "vé X"; N ghế (mỗi ghế một vé) → "3 vé X, Y, Z". */
export const ticketNosText = (r: CreatedTickets): string =>
  r.tickets.length > 1 ? `${r.tickets.length} vé ${r.tickets.map((t) => t.ticketNo).join(', ')}` : `vé ${r.ticketNo}`;

/** Vé của ghế `seatCode` trong kết quả đặt / bán; không có `tickets[]` (backend cũ, vé có sẵn) → vé đầu cho mọi ghế. */
export const createdTicketOf = (r: CreatedTickets, seatCode: string): { ticketId: number; ticketNo: string } =>
  r.tickets.find((t) => t.seatCodes.includes(seatCode)) ?? { ticketId: r.ticketId, ticketNo: r.ticketNo };

/** Trạng thái hiển thị của 1 ô ghế (thẻ ghế): free = vé giá 0đ (hiện xám như "Ghế free" của bản cũ, dữ liệu vẫn hold / sold). */
export type SeatView = 'empty' | 'hold' | 'sold' | 'free' | 'boarded';

/** Xếp A2 trước A10. */
export const seatCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * SĐT chính chuẩn hoá (B14, B29): số đầu trong chuỗi, bỏ khoảng trắng . -, "+84" đầu → "0". Rỗng → ''.
 * Dùng để kiểm "có SĐT" và để tra khách; backend vẫn chuẩn hoá lại khi lưu.
 */
export function normalizePhone(raw: string): string {
  const first = (raw || '').split(',')[0] ?? '';
  const digits = first.replace(/[\s.-]/g, '');
  return digits.startsWith('+84') ? `0${digits.slice(3)}` : digits;
}

/** "Bến xe Long Xuyên" → "BX Long Xuyên" (shortenStopName của bản cũ) — chỉ để hiện gọn trên thẻ ghế. */
export function shortStop(name: string): string {
  if (!name) return '—';
  return name.replace('Trạm ', '').replace('Bến xe ', 'BX ').replace('Văn phòng ', 'VP ');
}

/** Ghép lý do giá 0đ vào ghi chú CHỈ để hiển thị (seatNoteWithReason của bản cũ). */
export function noteWithReason(t: Pick<Ticket, 'note' | 'unitPrice' | 'zeroPriceReason'>): string {
  if (t.unitPrice === 0 && t.zeroPriceReason) return t.note ? `${t.zeroPriceReason} — ${t.note}` : t.zeroPriceReason;
  return t.note;
}

/** Vé khách đặt online còn hạn giữ chỗ, chờ khách trả tiền: nhân viên chỉ bán (thu tại quầy), chưa sửa / hủy / chuyển được. */
export const isOnlinePending = (t: Pick<Ticket, 'onlinePending'>): boolean => t.onlinePending;

/** Câu giải thích vé chờ khách thanh toán online (kèm hạn giữ chỗ nếu có); dùng cho tooltip thẻ ghế và panel vé. */
export function onlinePendingNote(t: Pick<Ticket, 'holdExpiresAt'>, formatTime: (ms: number) => string): string {
  const until = t.holdExpiresAt != null ? ` Hạn giữ chỗ đến ${formatTime(t.holdExpiresAt)}, quá hạn vé tự hủy.` : '';
  return `Khách đặt qua website, đang chờ thanh toán online.${until} Nhân viên chỉ bán được (thu tiền tại quầy); sửa, hủy, chuyển vé chờ khách trả tiền hoặc hết hạn.`;
}

export const seatLabel = (s: Pick<TripSeat, 'label' | 'seatCode'>) => s.label || s.seatCode;

/** Đặt lại được một lần; ghế hủy của vé ĐÃ BÁN chỉ khi `soldAllowed` (người có quyền hủy vé đã bán). */
export const isRestorable = (c: Pick<SeatCancellation, 'prevStatus' | 'restoredTicketNo'>, soldAllowed = false) =>
  !c.restoredTicketNo && (c.prevStatus === 'hold' || (soldAllowed && c.prevStatus === 'sold'));

/** Bộ lọc Loại vé của ghế hủy (value gửi backend `kind`) và nhãn hiển thị. */
export const CANCEL_KIND_OPTIONS: Array<[CancelKind, string]> = [
  ['hold', 'Đã đặt'],
  ['sold', 'Đã bán'],
];

export const isSubSeat = (s: Pick<TripSeat, 'floorType'>) => s.floorType === 'sub';

/* ---------- NỐI TUYẾN: vé theo chặng trên một ghế (BACKEND_TODO C13) ---------- */

/** Chặng [from, to) theo vị trí trạm trong lộ trình phơi (0 = trạm đầu, lastSeq = trạm cuối). */
export interface Segment {
  from: number;
  to: number;
}
/** Chặng thật của một vé trên ghế; null (backend cũ / vé không có mã trạm) = cả tuyến. */
export const segmentOf = (st: Pick<SeatTicket, 'fromSeq' | 'toSeq'>, lastSeq: number): Segment => ({ from: st.fromSeq ?? 0, to: st.toSeq ?? lastSeq });
/** Hai chặng có đoạn chung (chạm đầu mút — xuống B rồi lên ở B — không tính là chung). */
export const segmentsOverlap = (a: Segment, b: Segment) => a.from < b.to && b.from < a.to;
/** Chặng `inner` nằm trọn trong chặng `outer` (vd chặng của vé chuyển nằm trọn trong một chặng còn trống của ghế đích). */
export const segmentWithin = (inner: Segment, outer: Segment) => inner.from >= outer.from && inner.to <= outer.to;
/** Các chặng còn TRỐNG của ghế trên lộ trình (lastSeq = số trạm − 1), theo thứ tự đi. Ghế trống = một chặng cả tuyến. */
export function freeSegments(seat: Pick<TripSeat, 'tickets'>, lastSeq: number): Segment[] {
  const used = seat.tickets.map((t) => segmentOf(t, lastSeq)).sort((a, b) => a.from - b.from);
  const out: Segment[] = [];
  let cur = 0;
  for (const u of used) {
    if (u.from > cur) out.push({ from: cur, to: u.from });
    cur = Math.max(cur, u.to);
  }
  if (cur < lastSeq) out.push({ from: cur, to: lastSeq });
  return out;
}
/** Chặng `seg` đặt được trên ghế: nằm trong lộ trình, đi tới (from < to) và không chồng vé nào của ghế. */
export const canBookSegment = (seat: Pick<TripSeat, 'tickets'>, seg: Segment, lastSeq: number) =>
  seg.from >= 0 && seg.to <= lastSeq && seg.from < seg.to && !seat.tickets.some((t) => segmentsOverlap(segmentOf(t, lastSeq), seg));
/** Ghế vẽ bằng thẻ NHIỀU CHẶNG: có vé nhưng không phủ cả tuyến (còn chặng trống) hoặc có hơn một vé. */
export const isSegmentedSeat = (seat: Pick<TripSeat, 'tickets'>, lastSeq: number) =>
  seat.tickets.length > 1 || (seat.tickets.length === 1 && freeSegments(seat, lastSeq).length > 0);
/**
 * Chặng [trạm đi, trạm đến) của một khách trên lộ trình phơi (nối tuyến, C13). Thiếu mã trạm, trạm không thuộc lộ trình hoặc trạm đến không
 * đứng sau trạm đi → null (không ghép tuyến được, chỉ dùng ghế trống hẳn).
 */
export function segmentFor(stops: readonly Pick<RouteStop, 'stationId'>[], fromStationId: number | null, toStationId: number | null): Segment | null {
  const from = stopSeq(stops, fromStationId);
  const to = stopSeq(stops, toStationId);
  return from != null && to != null && from < to ? { from, to } : null;
}
/**
 * Ghế nhận được vé chặng `seg` không — dùng cho Chỉ định xe khách Rước liền. Bỏ qua vé `ignoreTicketId` (vé hiện tại của khách lúc ĐỔI chỉ
 * định: vé cũ được chuyển sang vé mới nên không tính là chồng). `seg` null (backend chưa nối tuyến / không xác định được chặng) → chỉ ghế
 * không còn vé nào khác.
 */
export function seatFreeFor(seat: Pick<TripSeat, 'tickets'>, seg: Segment | null, lastSeq: number, ignoreTicketId: number | null): boolean {
  const others = seat.tickets.filter((t) => t.ticketId !== ignoreTicketId);
  if (!others.length) return true;
  return seg != null && canBookSegment({ tickets: others }, seg, lastSeq);
}
/** Ghế trống đang được NGƯỜI KHÁC chọn / giữ (holds, chưa hết hạn) — trả lượt giữ đó để báo tên; không có → undefined. */
export const seatHeldByOther = (map: Pick<SeatMap, 'holds'>, seatCode: string, now = Date.now()) =>
  map.holds.find((h) => h.seatCode === seatCode && !h.mine && (h.expiresAt == null || h.expiresAt > now));
/** Vị trí của trạm trong lộ trình; trạm không thuộc lộ trình / chưa có mã → null. */
export const stopSeq = (stops: readonly Pick<RouteStop, 'stationId'>[], stationId: number | null): number | null => {
  if (stationId == null) return null;
  const i = stops.findIndex((s) => s.stationId === stationId);
  return i < 0 ? null : i;
};
/**
 * Các cặp (vé, ghế) có thể xác nhận ĐÃ LÊN XE thủ công trong `codes`: vé ĐÃ BÁN (vé đặt chưa bán không có mã QR lên xe) và chưa lên xe.
 * Ghế nối tuyến có nhiều vé: xét từng vé trong `tickets` (chỉ vé nằm trong lượt chọn). Thứ tự theo `codes`.
 */
export function boardableItems(
  seats: readonly Pick<TripSeat, 'seatCode' | 'tickets' | 'boardedAt'>[],
  tickets: readonly Pick<Ticket, 'id' | 'status'>[],
  codes: readonly string[],
): Array<{ ticketId: number; seatCode: string }> {
  const sold = new Set(tickets.filter((t) => t.status === 'sold').map((t) => t.id));
  const out: Array<{ ticketId: number; seatCode: string }> = [];
  for (const code of codes) {
    const seat = seats.find((s) => s.seatCode === code);
    seat?.tickets.forEach((st, i) => {
      const boarded = st.boardedAt ?? (i === 0 ? seat.boardedAt : null);
      if (sold.has(st.ticketId) && !boarded) out.push({ ticketId: st.ticketId, seatCode: code });
    });
  }
  return out;
}
/** Ghế có chứa vé `ticketId` (ghế nối tuyến có nhiều vé). */
export const seatHasTicket = (seat: Pick<TripSeat, 'tickets'>, ticketId: number) => seat.tickets.some((t) => t.ticketId === ticketId);
/** Chữ QR của vé `ticketId` trên ghế `seatCode` (in lên vé); ghế không còn giữ vé đó / chưa có QR → null. */
export function seatQrText(seats: readonly TripSeat[], seatCode: string, ticketId: number): string | null {
  const seat = seats.find((s) => s.seatCode === seatCode);
  if (!seat) return null;
  const own = seat.tickets.find((t) => t.ticketId === ticketId);
  if (own?.qrText) return own.qrText;
  return seat.ticketId === ticketId ? (seat.qrText ?? null) : null;
}

/** Ghế bán được: không ẩn; ghế dư (extra) chỉ tính khi đang có vé (B1 [SỬA]). */
export const isSellableSeat = (s: TripSeat) => !s.isHidden && (s.floorType !== 'extra' || s.ticketId != null);

export function ticketMap(tickets: Ticket[]): Map<number, Ticket> {
  return new Map(tickets.map((t) => [t.id, t]));
}

export function seatView(seat: TripSeat, tickets: Map<number, Ticket>): SeatView {
  const t = seat.ticketId == null ? undefined : tickets.get(seat.ticketId);
  if (!t) return 'empty';
  if (seat.boardedAt) return 'boarded';
  return t.unitPrice === 0 ? 'free' : t.status;
}

export const seatsOn = (seats: TripSeat[], floor: FloorType) => seats.filter((s) => s.floorType === floor).sort((a, b) => a.sortOrder - b.sortOrder);

/** Khoá nhóm của vé: vé trong nhóm dùng group_ticket_id, vé đứng riêng dùng chính id. */
export const groupKeyOf = (t: Pick<Ticket, 'id' | 'groupTicketId'>) => t.groupTicketId ?? t.id;

/** Các vé cùng nhóm với `t` (gồm cả `t`). */
export const groupMates = (tickets: Ticket[], t: Ticket) => (t.groupTicketId == null ? [t] : tickets.filter((x) => x.groupTicketId === t.groupTicketId));

/**
 * Phạm vi chuyển ghế gửi backend (C8): 'group' khi lượt chọn gồm ĐỦ mọi ghế của mọi vé còn hiệu lực trong (các) nhóm của vé nguồn — sang phơi
 * khác thì các vé mới lập MỘT nhóm mới; ngược lại 'ticket' (chuyển đơn, sang phơi khác vé mới đứng riêng). Chọn đúng một vé nối tuyến
 * (`pinnedTicketId`) luôn là 'ticket'. Vé nguồn không thuộc nhóm nào → 'ticket'.
 */
export function transferScope(map: Pick<SeatMap, 'seats' | 'tickets'>, srcCodes: readonly string[], pinnedTicketId: number | null = null): 'group' | 'ticket' {
  if (pinnedTicketId != null) return 'ticket';
  const chosen = new Set(srcCodes);
  const sourceIds = new Set<number>();
  for (const code of chosen) {
    const id = map.seats.find((s) => s.seatCode === code)?.ticketId;
    if (id != null) sourceIds.add(id);
  }
  const groups = new Set<number>();
  for (const t of map.tickets) if (sourceIds.has(t.id) && t.groupTicketId != null) groups.add(t.groupTicketId);
  if (!groups.size) return 'ticket';
  const mateIds = new Set(map.tickets.filter((t) => t.groupTicketId != null && groups.has(t.groupTicketId)).map((t) => t.id));
  const covered = map.seats.filter((s) => s.tickets.some((x) => mateIds.has(x.ticketId))).every((s) => chosen.has(s.seatCode));
  return covered ? 'group' : 'ticket';
}

/** Số liệu Zone 2 (updateTripStats của bản cũ) nhưng tính theo vé + tiền đã thu thật (B6): không cộng vé hold vào "đã thu". */
export function tripStats(map: Pick<SeatMap, 'seats' | 'tickets'>) {
  const total = map.seats.filter((s) => !s.isHidden && s.floorType !== 'extra').length;
  const booked = map.seats.filter((s) => s.tickets.length > 0).length;
  const live = map.tickets;
  const soldIds = new Set(live.filter((t) => t.status === 'sold').map((t) => t.id));
  const sold = map.seats.filter((s) => s.tickets.some((x) => soldIds.has(x.ticketId))).length;
  const totalAmount = live.reduce((a, t) => a + t.totalAmount, 0);
  const paid = live.reduce((a, t) => a + Math.min(t.paidAmount, t.totalAmount), 0);
  return { total, booked, sold, totalAmount, paid, unpaid: Math.max(0, totalAmount - paid) };
}

/** Giá của cặp trạm khách chọn (B5): ghế đôi dùng giá đôi; giá đôi 0 = loại xe KHÔNG có ghế đôi (không tự nhân đôi giá đơn). null = cặp chưa có giá (nhập tay). */
export function fareOf(fares: TripFare[], from: number | null, to: number | null): TripFare | null {
  if (from == null || to == null || from === to) return null;
  return fares.find((f) => f.fromStationId === from && f.toStationId === to) ?? null;
}
export const doublePrice = (f: TripFare) => f.doubleSeatPrice;
/** Cặp trạm / loại xe này có bán ghế đôi không (bảng giá có giá ghế đôi). */
export const hasDoubleSeat = (f: TripFare | null) => f != null && f.doubleSeatPrice > 0;

/* ---------- Hủy ghế: kế hoạch tiền (B9 mục 1–4) ---------- */

export interface CancelTicketPlan {
  ticket: Ticket;
  cancelSeats: string[];
  remainSeats: number;
  /** Ghế cuối của vé bị hủy → vé thành cancelled. */
  whole: boolean;
}
export interface DepositMove {
  fromTicketId: number;
  toTicketId: number;
  toTicketNo: string;
  amount: number;
}
export interface CancelPlan {
  tickets: CancelTicketPlan[];
  /** Có ghế đã bán trong lượt hủy (quyền sell_ticket, B16). */
  hasSold: boolean;
  /** Cọc chuyển sang vé còn lại trong nhóm khi hủy hẳn 1 vé (B9 mục 4). */
  moves: DepositMove[];
  /** Số có thể hoàn tối đa — mặc định điền vào ô "Số tiền hoàn". */
  refundMax: number;
}

/** Vé đã in vé trung chuyển ở chặng `leg` (hoặc ở bất kỳ chặng nào khi bỏ `leg`). */
export const shuttleTicketPrinted = (t: Pick<Ticket, 'shuttlePrintedLegs'>, leg?: 'pickup' | 'dropoff'): boolean =>
  leg ? t.shuttlePrintedLegs.includes(leg) : t.shuttlePrintedLegs.length > 0;

/**
 * Tài xế trung chuyển cần BÁO khi vé bị hủy / đổi số khách (ERD_Trungchuyen TC-16 a): chặng đón có tài xế mà chưa Đã đón, và chặng trả có
 * tài xế (chặng trả Đã trả ngay khi chỉ định tài xế nên không xét done).
 */
export const driversToNotify = (t: Pick<Ticket, 'shuttleDrivers'>): ShuttleDriverInfo[] => t.shuttleDrivers.filter((d) => d.leg === 'dropoff' || !d.done);

/**
 * Dòng cảnh báo trên hộp xác nhận hủy / chuyển ghế: mỗi vé có tài xế cần báo một dòng, ghi tên + SĐT. `whole` = hủy hẳn vé ("khách đã hủy"),
 * ngược lại hủy bớt / chuyển một phần ghế ("đổi số khách", số khách tài xế phải đón / trả đổi).
 */
export function shuttleWarnings(items: ReadonlyArray<{ ticket: Pick<Ticket, 'ticketNo' | 'shuttleDrivers'>; whole: boolean }>): string[] {
  return items.flatMap(({ ticket, whole }) => {
    const ds = driversToNotify(ticket);
    if (!ds.length) return [];
    const who = ds.map((d) => `${d.leg === 'pickup' ? 'đón' : 'trả'}: ${d.name || 'tài xế'}${d.phone ? ` – ${d.phone}` : ''}`).join('; ');
    return [`Vé ${ticket.ticketNo} đã có tài xế trung chuyển (${who}). ${whole ? 'Hãy báo tài xế khách đã hủy.' : 'Hãy báo tài xế đổi số khách.'}`];
  });
}

/**
 * Kế hoạch tiền khi hủy các ghế `codes` (tsCancelPlan + tsPlanDepositMoves của bản cũ, theo ERD B9):
 *  - hủy hẳn vé: số đã thu trước hết chuyển cho vé CÒN NỢ trong cùng nhóm (vé sold không nhận, mỗi vé nhận tối đa số còn nợ, ưu tiên
 *    vé tạo sớm nhất), phần còn lại có thể hoàn;
 *  - hủy một phần: số đã thu vượt tiền vé còn lại có thể hoàn.
 * Chỉ để hiện trên hộp thoại — backend tính lại và là nơi quyết định (fn_cancel_seats). `pinnedTicketId`: ghế nối tuyến → hủy vé này.
 */
export function planCancel(tickets: Ticket[], seats: TripSeat[], codes: string[], pinnedTicketId: number | null = null): CancelPlan {
  const byId = ticketMap(tickets);
  const picked = new Map<number, string[]>();
  for (const code of codes) {
    const s = seats.find((x) => x.seatCode === code);
    // Nối tuyến: ghế có nhiều vé → hủy đúng vé được chọn (`pinnedTicketId`); không chọn thì vé đầu của ghế (như trước).
    const id = s && pinnedTicketId != null && seatHasTicket(s, pinnedTicketId) ? pinnedTicketId : (s?.ticketId ?? null);
    if (id == null || !byId.has(id)) continue;
    picked.set(id, [...(picked.get(id) ?? []), code]);
  }
  const plans: CancelTicketPlan[] = [...picked].map(([id, cancelSeats]) => {
    const ticket = byId.get(id) as Ticket;
    const remainSeats = ticket.seatCodes.length - cancelSeats.length;
    return { ticket, cancelSeats, remainSeats, whole: remainSeats <= 0 };
  });
  const wholeIds = new Set(plans.filter((p) => p.whole).map((p) => p.ticket.id));
  // Số còn nợ còn nhận được của từng vé nhận cọc (cập nhật dần khi nhận).
  const room = new Map<number, number>();
  const moves: DepositMove[] = [];
  let refundMax = 0;
  for (const p of plans) {
    const paid = Math.max(0, p.ticket.paidAmount);
    if (!p.whole) {
      refundMax += Math.max(0, paid - p.ticket.unitPrice * p.remainSeats);
      continue;
    }
    let left = paid;
    const receivers = groupMates(tickets, p.ticket)
      .filter((x) => x.id !== p.ticket.id && !wholeIds.has(x.id) && x.status === 'hold')
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id - b.id);
    for (const r of receivers) {
      if (left <= 0) break;
      const cap = room.get(r.id) ?? Math.max(0, r.totalAmount - r.paidAmount);
      const amount = Math.min(cap, left);
      if (amount <= 0) continue;
      moves.push({ fromTicketId: p.ticket.id, toTicketId: r.id, toTicketNo: r.ticketNo, amount });
      room.set(r.id, cap - amount);
      left -= amount;
    }
    refundMax += left;
  }
  return { tickets: plans, hasSold: plans.some((p) => p.ticket.status === 'sold'), moves, refundMax };
}

/* ---------- Danh sách hành khách / rước đường (mỗi vé một dòng) ---------- */

export interface PaxRow {
  ticket: Ticket;
  seatCodes: string[];
  /** Các vé gộp trong dòng (mergePaxRows); thiếu = chỉ chính `ticket`. */
  tickets?: Ticket[];
}
/** Mọi vé của một dòng (dòng gộp có nhiều vé). */
export const ticketsOfRow = (r: PaxRow): Ticket[] => r.tickets ?? [r.ticket];

/** Mỗi vé một dòng, sắp theo ghế đầu tiên trên sơ đồ. */
export function paxRows(map: Pick<SeatMap, 'seats' | 'tickets'>): PaxRow[] {
  const order = new Map(map.seats.map((s, i) => [s.seatCode, s.floorType === 'sub' ? 100_000 + i : s.floorType === 'extra' ? 50_000 + i : s.sortOrder]));
  return map.tickets
    .map((t) => ({ ticket: t, seatCodes: [...t.seatCodes].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0) || seatCompare(a, b)) }))
    .sort((a, b) => (order.get(a.seatCodes[0] ?? '') ?? 0) - (order.get(b.seatCodes[0] ?? '') ?? 0));
}

type MergeCore = Pick<
  Ticket,
  'groupTicketId' | 'status' | 'customerName' | 'phone' | 'phoneExtra' | 'guestType' | 'firstStop' | 'lastStop' | 'fromStationId' | 'toStationId' | 'pickupAddress' | 'dropoffAddress' | 'note'
>;

/**
 * PHẦN CHUNG của khoá gộp vé nhóm — mọi màn gộp dòng (Hành khách / Rước đường / Trung chuyển trong phơi, Lịch sử, Tìm kiếm vé) dùng đúng danh sách này:
 * cùng nhóm (group_ticket_id), cùng TRẠNG THÁI (đang đặt / đã bán — vé đã bán và vé đang đặt không gộp chung), cùng khách (tên, SĐT chính + phụ), loại khách,
 * chặng, điểm đón / trả (địa chỉ), ghi chú. KHÔNG xét giá: dòng gộp cộng tiền các vé. Mỗi màn chỉ THÊM trường nó có (vd phơi thêm baga / đại lý / mã điểm dừng,
 * Lịch sử thêm phơi, Trung chuyển Admin thêm tài xế / trạng thái chặng / giờ in / ghi chú).
 */
const mergeCore = (t: MergeCore) => [
  t.groupTicketId,
  t.status,
  t.customerName.trim(),
  t.phone.trim(),
  t.phoneExtra,
  t.guestType,
  t.firstStop.trim(),
  t.lastStop.trim(),
  t.fromStationId,
  t.toStationId,
  t.pickupAddress.trim(),
  t.dropoffAddress.trim(),
  t.note.trim(),
];

/** Khoá gộp ở phơi = phần chung + mã điểm dừng, baga, đại lý. Vé không thuộc nhóm → null (không gộp). */
export function paxMergeKey(t: Ticket): string | null {
  if (t.groupTicketId == null) return null;
  return JSON.stringify([...mergeCore(t), t.pickupStopId, t.dropoffStopId, t.hasLuggage, t.luggageNote.trim(), t.agentId]);
}

/** Vé "ảo" cộng dồn của các vé (vé đầu làm gốc): số ghế gộp, tiền vé / cọc / đã thu / còn nợ CỘNG — dùng cho dòng gộp và form "Tất cả". */
export function combineTickets(tickets: readonly Ticket[]): Ticket {
  const sum = (pick: (t: Ticket) => number) => tickets.reduce((a, t) => a + pick(t), 0);
  return {
    ...tickets[0],
    seatCodes: tickets.flatMap((t) => t.seatCodes).sort(seatCompare),
    totalAmount: sum((t) => t.totalAmount),
    depositAmount: sum((t) => t.depositAmount),
    paidAmount: sum((t) => t.paidAmount),
    remainingAmount: sum((t) => t.remainingAmount),
  };
}

/** Các vé ĐANG ĐẶT (hold) cùng nhóm với `t` (gồm cả `t`) — đối tượng của "Tất cả" khi sửa thông tin nhóm (vé đã bán chỉ xem, không sửa). Vé không thuộc nhóm → []. */
export const holdGroupMates = (tickets: readonly Ticket[], t: Ticket): Ticket[] =>
  t.groupTicketId == null ? [] : tickets.filter((x) => x.groupTicketId === t.groupTicketId && x.status === 'hold');

/**
 * Gộp các dòng hành khách của vé nhóm có cùng thông tin (paxMergeKey) thành MỘT dòng "Linh — A1, A2, A3", đứng ở vị trí dòng đầu tiên của nó.
 * Dòng gộp: `ticket` = vé đầu (mở panel, mã vé hiển thị) với số ghế gộp và tiền vé / cọc / đã thu / còn nợ CỘNG của mọi vé; `tickets` = mọi vé gộp.
 * Vé không thuộc nhóm hoặc khác thông tin → dòng riêng.
 */
export function mergePaxRows(rows: readonly PaxRow[]): PaxRow[] {
  const out: PaxRow[] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const key = paxMergeKey(r.ticket);
    const i = key == null ? undefined : at.get(key);
    if (key == null || i === undefined) {
      if (key != null) at.set(key, out.length);
      out.push({ ...r, tickets: [...ticketsOfRow(r)] });
      continue;
    }
    const cur = out[i];
    const tickets = [...ticketsOfRow(cur), ...ticketsOfRow(r)];
    const ticket = combineTickets(tickets);
    out[i] = { tickets, seatCodes: ticket.seatCodes, ticket };
  }
  return out;
}

/**
 * Gom các dòng "In lại vé" của CÙNG MỘT lần bấm thành một dòng: backend ghi mỗi vé một dòng nên in lại 3 ghế (3 vé) ra 3 dòng. Có `batchId` (C22) thì
 * gom đúng theo mã lần bấm. Dòng cũ chưa có `batchId` thì gom theo: cùng giây in, cùng người in, cùng lý do và cùng khách / chặng (vé của khách khác
 * không gộp dù in cùng lúc); chưa có giờ in thì không gộp. Ghế nối lại theo thứ tự, mã vé nối bằng ", ".
 */
export function mergeReprints(rows: readonly TicketReprint[]): TicketReprint[] {
  const out: TicketReprint[] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const key =
      r.batchId != null
        ? `batch:${r.batchId}`
        : r.printedAt == null
          ? null
          : JSON.stringify([Math.floor(r.printedAt / 1000), r.printedByCode || r.printedByName, r.reason.trim(), r.customerName.trim(), r.phone.trim(), r.firstStop, r.lastStop]);
    const i = key == null ? undefined : at.get(key);
    if (key == null || i === undefined) {
      if (key != null) at.set(key, out.length);
      out.push(r);
      continue;
    }
    const cur = out[i];
    out[i] = { ...cur, ticketNo: `${cur.ticketNo}, ${r.ticketNo}`, seatCodes: [...cur.seatCodes, ...r.seatCodes].sort(seatCompare) };
  }
  return out;
}

/* ---------- thứ tự danh sách phơi (Zone 1 màn Đặt vé) ---------- */

export { TRIP_OVERDUE_MS };

/** Phơi quá giờ chạy 2 tiếng mà chưa khởi hành (còn open) — hiện nhãn "Chưa chạy" cạnh trạng thái. */
export const tripNotDeparted = (t: Pick<BookingTrip, 'status' | 'departDate' | 'departTime'>, now: number): boolean =>
  t.status === 'open' && isPastDepartTime(t.departDate, t.departTime, now);

/**
 * Phơi xếp xuống CUỐI danh sách: đã khởi hành, đã hủy, hoặc quá giờ chạy 2 tiếng mà chưa khởi hành. Phơi đang Re-open (đã khởi hành nhưng
 * mở lại để bán thêm) vẫn ở trên vì nhân viên đang thao tác.
 */
export const tripSinks = (t: Pick<BookingTrip, 'status' | 'departDate' | 'departTime'>, now: number) =>
  t.status === 'departed' || t.status === 'cancelled' || tripNotDeparted(t, now);

/** Thứ tự danh sách phơi: phơi còn bán theo giờ chạy, rồi tới nhóm xếp cuối (tripSinks), trong nhóm cũng theo giờ chạy. */
export const sortTripsForList = <T extends Pick<BookingTrip, 'status' | 'departDate' | 'departTime'>>(trips: readonly T[], now: number): T[] =>
  [...trips].sort(
    (a, b) => Number(tripSinks(a, now)) - Number(tripSinks(b, now)) || a.departDate.localeCompare(b.departDate) || a.departTime.localeCompare(b.departTime),
  );

/* ---------- danh sách phơi để CHỌN phơi (Đặt lại vé, Chỉ định xe) ---------- */

export const HOUR_SLOT_LABEL: Record<HourSlot, string> = { morning: 'Sáng (00:00 - 12:00)', afternoon: 'Chiều (12:00 - 18:00)', evening: 'Tối (18:00 - 24:00)' };

/** Khung giờ của giờ chạy HH:MM: sáng < 12h, chiều < 18h, còn lại tối. */
export const hourSlotOf = (hhmm: string): HourSlot => {
  const h = Number(hhmm.slice(0, 2));
  return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
};

/** Trạm trong danh sách theo TÊN (không phân biệt hoa thường, bỏ khoảng trắng đầu / cuối); không có → null. */
export const findStationByName = (list: readonly StationOption[], name: string): StationOption | null =>
  list.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? null;

export interface TripPickOptions {
  /** Trạm đi / đến của khách (null = chưa biết, không lọc theo đầu đó). */
  fromId: number | null;
  toId: number | null;
  /** true = hiện cả phơi không đi được giữa hai trạm của khách ("Hiện tất cả phơi"). */
  showAll: boolean;
  /** Chỉ lấy khung giờ này ('' / bỏ trống = mọi giờ). */
  hour?: HourSlot | '';
  /** Tìm theo giờ, tên, biển số, loại xe, tuyến. */
  keyword?: string;
  /** true = bỏ phơi đã khóa bán (Đặt lại vé); false = vẫn hiện, xếp cuối như danh sách Đặt vé (Chỉ định xe). */
  onlySellable?: boolean;
}

/**
 * Danh sách phơi trong hộp CHỌN phơi — dùng chung cho Đặt lại vé (Lịch sử) và Chỉ định xe (Trung chuyển):
 * `base` = phơi của ngày sau khi bỏ phơi hủy / khung giờ / (tùy chọn) phơi khóa bán; `fit` = trong `base` những phơi đi được giữa hai trạm của khách
 * (tripServes); `shown` = phơi đang hiện (fit, hoặc cả base khi showAll) sau khi lọc từ khóa, xếp như Zone 1 màn Đặt vé (sortTripsForList:
 * phơi quá giờ chạy 2 tiếng chưa khởi hành xuống cuối).
 */
export function pickableTrips<T extends BookingTrip>(trips: readonly T[], o: TripPickOptions, now: number): { base: T[]; fit: T[]; shown: T[] } {
  const kw = (o.keyword ?? '').trim().toLowerCase();
  const base = trips.filter((t) => t.status !== 'cancelled' && (!o.onlySellable || !t.sellLocked) && (!o.hour || hourSlotOf(t.departTime) === o.hour));
  const fit = base.filter((t) => tripServes(t, o.fromId, o.toId));
  const pool = o.showAll ? base : fit;
  const matched = kw ? pool.filter((t) => `${t.departTime} ${t.name} ${t.plate} ${t.vehicleTypeName} ${t.routeLabel}`.toLowerCase().includes(kw)) : pool;
  return { base, fit, shown: sortTripsForList(matched, now) };
}

/** Bộ lọc Zone 1 do người dùng chọn: hướng / tuyến (chuỗi id, '' = tất cả) và khung giờ (giờ chạy, null = tất cả). */
export interface TripListView {
  dir: string;
  route: string;
  hour: number | null;
}
export const NO_TRIP_LIST_VIEW: TripListView = { dir: '', route: '', hour: null };

type ListTrip = Pick<BookingTrip, 'directionId' | 'routeId' | 'departTime'> & Parameters<typeof tripServes>[0];

/** Phơi khớp hướng / tuyến và trạm đi / đến của Bộ lọc nâng cao (CHƯA lọc giờ — để biết giờ nào có phơi). */
export const tripsByDirRoute = <T extends ListTrip>(trips: readonly T[], view: Pick<TripListView, 'dir' | 'route'>, adv: Pick<TripAdvFilter, 'fromStationId' | 'toStationId'>): T[] =>
  trips.filter(
    (t) =>
      (!view.dir || String(t.directionId) === view.dir) &&
      (!view.route || String(t.routeId) === view.route) &&
      tripServes(t, adv.fromStationId, adv.toStationId),
  );

/** Danh sách phơi Zone 1 đang HIỆN (đã lọc + sắp xếp) — nguồn duy nhất cho cả Zone 1 lẫn việc chọn phơi đang xem ở Zone 2, 3. */
export const visibleTrips = <T extends ListTrip & Pick<BookingTrip, 'status' | 'departDate'>>(
  trips: readonly T[],
  view: TripListView,
  adv: Pick<TripAdvFilter, 'fromStationId' | 'toStationId'>,
  now: number,
): T[] =>
  sortTripsForList(
    tripsByDirRoute(trips, view, adv).filter((t) => view.hour == null || Number(t.departTime.slice(0, 2)) === view.hour),
    now,
  );

/* ---------- sắp xếp danh sách hành khách (tab Hành khách / Rước đường) ---------- */

export type PaxSort = 'seat' | 'route' | 'booked' | 'name' | 'debt' | 'manual';
export const PAX_SORTS: ReadonlyArray<readonly [PaxSort, string]> = [
  ['seat', 'Vị trí ghế'],
  ['route', 'Lộ trình'],
  ['booked', 'Thời gian đặt'],
  ['name', 'Tên khách (A → Z)'],
  ['debt', 'Còn nợ (nhiều → ít)'],
  ['manual', 'Thứ tự đã kéo thả'],
];

/**
 * Sắp `rows` (đầu vào theo vị trí ghế — thứ tự của paxRows) theo `sort`; sort ổn định nên cùng khóa thì giữ thứ tự ghế.
 * - route: theo trạm đi trên lộ trình (khách lên trước đứng trước), rồi trạm đến; trạm không có trên lộ trình xuống cuối.
 * - booked: vé đặt sớm trước; thiếu giờ đặt xuống cuối. - manual: theo `manualIds` (vé không có trong mảng xuống cuối).
 */
export function sortPaxRows(rows: readonly PaxRow[], sort: PaxSort, stops: readonly RouteStop[], manualIds: readonly number[] = []): PaxRow[] {
  const list = [...rows];
  if (sort === 'seat') return list;
  if (sort === 'manual') {
    const pos = new Map(manualIds.map((id, i) => [id, i]));
    return list.sort((a, b) => (pos.get(a.ticket.id) ?? Infinity) - (pos.get(b.ticket.id) ?? Infinity));
  }
  if (sort === 'booked') return list.sort((a, b) => (a.ticket.createdAt ?? Infinity) - (b.ticket.createdAt ?? Infinity));
  if (sort === 'name') return list.sort((a, b) => a.ticket.customerName.localeCompare(b.ticket.customerName, 'vi'));
  if (sort === 'debt') return list.sort((a, b) => b.ticket.remainingAmount - a.ticket.remainingAmount);
  const byId = new Map(stops.map((s, i) => [s.stationId, i]));
  const byName = new Map(stops.map((s, i) => [s.name.trim().toLowerCase(), i]));
  const at = (id: number | null, name: string) => (id != null ? byId.get(id) : undefined) ?? byName.get(name.trim().toLowerCase()) ?? Infinity;
  const key = (t: Ticket) => [at(t.fromStationId, t.firstStop), at(t.toStationId, t.lastStop)];
  return list.sort((a, b) => {
    const [a1, a2] = key(a.ticket);
    const [b1, b2] = key(b.ticket);
    return a1 === b1 ? (a2 === b2 ? 0 : a2 < b2 ? -1 : 1) : a1 < b1 ? -1 : 1;
  });
}

/** Thứ tự sắp tay đã lưu (ticket.pax_order) của mọi vé; chưa vé nào được sắp → null. Vé chưa có thứ tự (vé mới bán thêm) xuống cuối. */
export function savedPaxOrder(rows: readonly PaxRow[]): number[] | null {
  if (!rows.some((r) => r.ticket.paxOrder != null)) return null;
  return [...rows].sort((a, b) => (a.ticket.paxOrder ?? Infinity) - (b.ticket.paxOrder ?? Infinity)).map((r) => r.ticket.id);
}

/** Kéo `from` thả lên dòng `to`: `from` chiếm chỗ của `to` (kéo xuống → nằm sau `to`, kéo lên → nằm trước `to`). */
export function moveId(ids: readonly number[], from: number, to: number): number[] {
  const i = ids.indexOf(from);
  const j = ids.indexOf(to);
  if (i < 0 || j < 0 || i === j) return [...ids];
  const next = ids.filter((id) => id !== from);
  next.splice(j, 0, from);
  return next;
}

/**
 * Ghép thứ tự mới của một nhóm con (vd khách rước đường) vào thứ tự đầy đủ: các vé của nhóm giữ nguyên các VỊ TRÍ đang chiếm trong `full`,
 * chỉ đổi lần lượt theo `sub`; vé ngoài nhóm không bị dời.
 */
export function mergeSubOrder(full: readonly number[], sub: readonly number[]): number[] {
  const inSub = new Set(sub);
  let k = 0;
  return full.map((id) => (inSub.has(id) ? sub[k++] : id));
}

/* ---------- gợi ý điểm dừng cho ô Địa điểm rước / Trung chuyển (ERD_DatVe C29) ---------- */

const fold = (v: string) => v.trim().toLowerCase();

/** Tên điểm dừng gợi ý cho một trạm: đúng trạm đó; chưa biết trạm (chưa chọn / gõ chưa khớp) thì gợi ý tất cả, không trùng tên. */
export function stopNamesFor(stops: readonly StopOption[], stationId: number | null): string[] {
  return [...new Set(stops.filter((s) => stationId == null || s.stationId === stationId).map((s) => s.name))];
}

/**
 * Chữ trong ô khớp ĐÚNG tên một điểm dừng (không phân biệt hoa thường, bỏ khoảng trắng thừa) của trạm `stationId` thì trả id điểm dừng, ngược lại null
 * (gõ tay không khớp danh mục → ticket.pickup_stop_id để trống, vé vẫn bán được). Chưa biết trạm thì khớp theo tên ở mọi trạm.
 */
export function resolveStopId(stops: readonly StopOption[], stationId: number | null, text: string): number | null {
  const t = fold(text);
  if (!t) return null;
  return stops.find((s) => fold(s.name) === t && (stationId == null || s.stationId === stationId))?.id ?? null;
}

/** Trạm gắn với điểm dừng tên `text` (ưu tiên điểm dừng của trạm `preferStationId`); không có điểm dừng khớp thì null. Dùng để tự điền Trạm đi / Trạm đến. */
export function stationOfStop(stops: readonly StopOption[], text: string, preferStationId: number | null = null): number | null {
  const t = fold(text);
  if (!t) return null;
  const hits = stops.filter((s) => fold(s.name) === t);
  return (hits.find((s) => s.stationId === preferStationId) ?? hits[0])?.stationId ?? null;
}

/* ---------- Lộ trình phơi (Zone 2 "Lộ trình") ---------- */

export interface RouteStopCount {
  stationId: number;
  /** Số ghế khách LÊN ở trạm (vé có trạm đi = trạm này). */
  up: number;
  /** Số ghế khách XUỐNG ở trạm (vé có trạm đến = trạm này). */
  down: number;
  upSeats: string[];
  downSeats: string[];
}

/**
 * Đếm khách lên / xuống ở từng điểm của lộ trình theo vé đang hiệu lực (hold + sold) của phơi: mỗi ghế là một khách.
 * Vé chưa có from / to_station_id thì so theo tên first_stop / last_stop; vẫn không khớp điểm nào thì cộng vào `unmatched`
 * để tổng không bị lệch.
 */
export function routeStopCounts(stops: RouteStop[], tickets: Ticket[]) {
  const fold = (v: string) => v.trim().toLowerCase();
  const rows = new Map<number, RouteStopCount>(stops.map((s) => [s.stationId, { stationId: s.stationId, up: 0, down: 0, upSeats: [], downSeats: [] }]));
  const find = (id: number | null, name: string) => {
    if (id != null && rows.has(id)) return rows.get(id);
    const hit = name ? stops.find((s) => fold(s.name) === fold(name)) : undefined;
    return hit ? rows.get(hit.stationId) : undefined;
  };
  const unmatched = { up: 0, down: 0 };
  for (const t of tickets) {
    const n = t.seatCodes.length;
    const up = find(t.fromStationId, t.firstStop);
    const down = find(t.toStationId, t.lastStop);
    if (up) {
      up.up += n;
      up.upSeats.push(...t.seatCodes);
    } else unmatched.up += n;
    if (down) {
      down.down += n;
      down.downSeats.push(...t.seatCodes);
    } else unmatched.down += n;
  }
  rows.forEach((r) => {
    r.upSeats.sort(seatCompare);
    r.downSeats.sort(seatCompare);
  });
  return { rows: stops.map((s) => rows.get(s.stationId) as RouteStopCount), unmatched };
}

/* ---------- Lọc phơi phù hợp với khách (Chỉ định xe Rước liền, Đặt lại vé, Bộ lọc nâng cao) ---------- */

type ServeTrip = Pick<BookingTrip, 'fromStationId' | 'toStationId' | 'boardStationIds' | 'alightStationIds' | 'routeStationIds'>;

/**
 * Phơi chở được khách đi từ trạm `fromId` tới trạm `toId` — LUẬT chung (15/11/2026): mọi trạm trên lộ trình phơi đều nhận và trả khách,
 * đi ĐÚNG CHIỀU (trạm đi đứng trước trạm đến; trạm cuối không lên, trạm đầu không xuống). Chỉ lọc theo trạm ĐÃ CÓ (null = bỏ qua).
 * Có routeStationIds thì kiểm cả chiều; backend chưa trả lộ trình thì tạm coi trạm của phơi = trạm lên ∪ trạm xuống ∪ hai đầu phơi, chỉ kiểm
 * được hai đầu (chiều giữa các trạm giữa do validateTicket / backend chặn lúc đặt).
 */
export function tripServes(t: ServeTrip, fromId: number | null, toId: number | null): boolean {
  if (fromId != null && fromId === toId) return false;
  const route = t.routeStationIds;
  if (route && route.length >= 2) {
    const i = fromId == null ? -2 : route.indexOf(fromId);
    const j = toId == null ? -2 : route.indexOf(toId);
    if (fromId != null && (i < 0 || i === route.length - 1)) return false;
    if (toId != null && j <= 0) return false;
    return fromId == null || toId == null || i < j;
  }
  const all = new Set([t.fromStationId, ...t.boardStationIds, ...t.alightStationIds, t.toStationId]);
  if (fromId != null && (!all.has(fromId) || fromId === t.toStationId)) return false;
  if (toId != null && (!all.has(toId) || toId === t.fromStationId)) return false;
  return true;
}

/** Mọi số điện thoại của vé: số chính rồi các số phụ (bỏ ô trống, bỏ số trùng). */
export const phonesOf = (t: Pick<Ticket, 'phone' | 'phoneExtra'>): string[] => [...new Set([t.phone, ...t.phoneExtra].map((x) => x.trim()).filter(Boolean))];
