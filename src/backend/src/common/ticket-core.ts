// Phần ghi vé dùng chung cho modules/transship.ts (chỉ định xe Rước liền = bán vé, ERD_Trungchuyen B28) — cùng công thức với BookingService
// (modules/booking.ts: ticketNo / customerOf / pay / movePair / snapshot / log). Module không import chéo nhau (eslint.config.mjs) nên phần ghi vé nằm ở đây.
// ponytail: booking.ts còn bản riêng của các hàm này; gộp BookingService về dùng file này khi có dịp sửa module Đặt vé.
import type { Ticket } from '@prisma/client';
import type { Db } from '../prisma.service';
import type { AuthCtx } from './auth';
import { conflict } from './api-error';
import { departAt, netPaid, splitByMethod, ticketNoOf } from './booking-rules';

/** R14: vé online đang chờ khách thanh toán (hold, còn hạn giữ) — nhân viên không sửa / hủy / chuyển; hết hạn thì job tự thu hồi. */
export function onlineHoldGuard(ts: { channel: string; status: string; hold_expires_at: Date | null }[]) {
  if (ts.some((t) => t.channel === 'online' && t.status === 'hold' && t.hold_expires_at != null && t.hold_expires_at.getTime() > Date.now())) {
    throw conflict('ONLINE_HOLD', 'Vé đang chờ khách thanh toán online, chưa sửa / hủy / chuyển được. Đợi khách trả tiền hoặc hết hạn giữ chỗ.');
  }
}

/**
 * Nhân viên bán (thu tiền tại quầy) xong vé online đang chờ: nếu đơn không còn vé hold thì đơn thành `paid`, các lần thanh toán VNPAY còn mở bị hủy.
 * Tiền VNPAY về muộn sau đó đi đường "thu trùng → hoàn tiền" (online.ts applyResult). Khóa đơn TRƯỚC khi khóa vé (thứ tự khóa: đơn → giao dịch → vé → ghế).
 */
export async function lockOnlineOrder(tx: Db, orderId: bigint) {
  await tx.$queryRaw`SELECT id FROM payment_orders WHERE id = ${orderId} FOR UPDATE`;
}
export async function settleOnlineOrderAtCounter(tx: Db, orderId: bigint) {
  const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM tickets WHERE payment_order_id = ${orderId} AND status = 'hold'`;
  if (n > 0) return;
  const done = await tx.$executeRaw`UPDATE payment_orders SET status = 'paid', paid_at = now(), closed_at = now() WHERE id = ${orderId} AND status = 'awaiting_payment'`;
  if (done > 0) await tx.$executeRaw`UPDATE payment_transactions SET status = 'cancelled', checkout_url = NULL WHERE payment_order_id = ${orderId} AND status IN ('created', 'pending')`;
}

export interface Actor {
  ctx: AuthCtx;
  userId: string;
  stationId: bigint;
}

const CHANGE_KEYS = [
  'ticket_no', 'status', 'channel', 'group_ticket_id', 'transferred_from_ticket_id', 'restored_from_cancellation_id', 'customer_id', 'customer_name', 'phone', 'phone_extra', 'guest_type',
  'first_stop', 'last_stop', 'from_station_id', 'to_station_id', 'pickup_stop_id', 'pickup_address', 'dropoff_address', 'has_luggage', 'luggage_note', 'note', 'unit_price', 'is_double_seat',
  'zero_price_reason', 'sold_at', 'agent_id', 'agent_name', 'agent_commission_rate', 'selling_station_id', 'sold_by', 'booked_station_id', 'booked_by', 'sold_phase',
  'reopen_event_id', 'settled_reopen_event_id', 'seat_codes', 'seat_count', 'total_amount', 'paid_amount',
] as const;

// Lấy mã vé kế tiếp từ ticket_no_seq (SGCD-0001…).
export async function nextTicketNo(tx: Db) {
  const [r] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ticket_no_seq') AS n`;
  return ticketNoOf(Number(r.n));
}

/** Khách theo SĐT chính (B14): tìm hoặc tạo, tên = tên khác rỗng gần nhất. */
export async function customerOf(tx: Db, phone: string | null, name: string | null): Promise<bigint | null> {
  if (!phone) return null;
  const [c] = await tx.$queryRaw<{ id: bigint }[]>`
    INSERT INTO customers (customer_code, phone, full_name) VALUES ('KH' || lpad(nextval('customer_code_seq')::text, 4, '0'), ${phone}, ${name}::text)
    ON CONFLICT (phone) DO UPDATE SET full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), customers.full_name) RETURNING id`;
  return c.id;
}

// Ghi một dòng sổ tiền (payment / refund) của vé với trạm + người thu; sổ chỉ thêm, không sửa.
export function pay(tx: Db, a: Actor, ticketId: bigint, kind: 'payment' | 'refund', amount: number, method: string, reopenId: bigint | null, reason: string | null = null) {
  return tx.ticketPayment.create({ data: { ticket_id: ticketId, kind, amount, method, reason, station_id: a.stationId, created_by: a.userId, reopen_event_id: reopenId } });
}

/**
 * Chuyển tiền giữa hai vé bằng cặp transfer_out / transfer_in trong cùng giao dịch (B6, B23, B27). Mỗi cặp mang method của tiền được chuyển
 * (ERD_KetPhoi P3, tiền đi theo vé); vé nguồn thu cả hai phương thức thì chia nhiều cặp theo tỷ lệ. Trả cặp đầu (lớn nhất) để gắn lịch sử.
 */
export async function movePair(tx: Db, a: Actor, from: bigint, to: bigint, amount: number, reopenId: bigint | null) {
  if (amount <= 0) return null;
  const rows = await tx.ticketPayment.findMany({ where: { ticket_id: from }, select: { kind: true, amount: true, method: true } });
  let first: { out: Awaited<ReturnType<Db['ticketPayment']['create']>>; inn: Awaited<ReturnType<Db['ticketPayment']['create']>> } | null = null;
  for (const part of splitByMethod(rows, amount)) {
    const [ids] = await tx.$queryRaw<{ a: bigint; b: bigint }[]>`SELECT nextval(pg_get_serial_sequence('ticket_payments', 'id')) AS a, nextval(pg_get_serial_sequence('ticket_payments', 'id')) AS b`;
    const base = { station_id: a.stationId, created_by: a.userId, reopen_event_id: reopenId, amount: part.amount, method: part.method };
    const out = await tx.ticketPayment.create({ data: { ...base, id: ids.a, ticket_id: from, kind: 'transfer_out', counterpart_payment_id: ids.b } });
    const inn = await tx.ticketPayment.create({ data: { ...base, id: ids.b, ticket_id: to, kind: 'transfer_in', counterpart_payment_id: ids.a } });
    first ??= { out, inn };
  }
  return first;
}

// Ghi nhật ký admin của thao tác vé và trả id để gắn vào bản chụp lịch sử.
export async function logTicket(tx: Db, a: Actor, action: string, entityId: bigint, summary: string, detail: object): Promise<bigint> {
  const { ctx } = a;
  const r = await tx.activityLog.create({
    data: { category: 'admin', event_type: action, entity: 'ticket', entity_id: String(entityId), summary, detail, user_id: ctx.userId, username: ctx.username, session_id: ctx.sessionId, ip: ctx.ip, user_agent: ctx.userAgent },
    select: { id: true },
  });
  return r.id;
}

/** B33: chụp ĐẦY ĐỦ vé SAU khi ghế và tiền đã ghi; version_no = max + 1 dưới khóa dòng vé. */
export async function snapshotTicket(tx: Db, a: Actor, ticketId: bigint, event: string, o: { payment?: bigint | null; log?: bigint | null } = {}) {
  await tx.$queryRaw`SELECT id FROM tickets WHERE id = ${ticketId} FOR UPDATE`;
  const t = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId } });
  const seats = await tx.tripSeat.findMany({ where: { ticket_id: ticketId }, select: { seat_code: true, floor_type: true }, orderBy: { id: 'asc' } });
  const pays = await tx.ticketPayment.findMany({ where: { ticket_id: ticketId }, select: { kind: true, amount: true } });
  const prev = await tx.ticketHistory.findFirst({ where: { ticket_id: ticketId }, orderBy: { version_no: 'desc' } });
  const trip = await tx.trip.findUniqueOrThrow({ where: { id: t.trip_id } });
  const vehicle = trip.vehicle_id == null ? null : await tx.vehicle.findUnique({ where: { id: trip.vehicle_id }, select: { plate: true } });
  const route = trip.route_id == null ? null : await tx.route.findUnique({ where: { id: trip.route_id }, select: { label: true } });
  const { id: _id, created_at: _c, updated_at: _u, hold_expires_at: _h, booked_at: _ba, booked_origin_id: _bo, sold_origin_id: _so, pax_order: _po, payment_order_id: _pi, ...rest } = t as Ticket;
  const snap = { ...rest, seat_codes: seats.map((s) => s.seat_code).join(','), seat_count: seats.length, sub_seat_count: seats.filter((s) => s.floor_type === 'sub').length, total_amount: t.unit_price * seats.length, paid_amount: netPaid(pays) };
  const changed = prev ? CHANGE_KEYS.filter((k) => String((snap as Record<string, unknown>)[k] ?? '') !== String((prev as Record<string, unknown>)[k] ?? '')) : [];
  await tx.ticketHistory.create({
    data: {
      ...snap, ticket_id: ticketId, version_no: (prev?.version_no ?? 0) + 1, event_type: event, reason: null, changed_fields: prev ? changed.join(',') || null : null,
      payment_id: o.payment ?? null, cancellation_id: null, activity_log_id: o.log ?? null,
      trip_depart_at: departAt(trip.trip_date, trip.departure_time), trip_route_name: route?.label ?? trip.name, vehicle_plate: vehicle?.plate ?? null, acted_by: a.userId, acted_station_id: a.stationId,
    },
  });
}
