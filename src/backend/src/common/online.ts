// Phần dùng chung của đặt vé online (C32, Plan/ERD_ThanhToanOnline): cài đặt online_*, phiên khách ẩn danh (cookie HttpOnly), tài khoản hệ thống,
// trạng thái ghế theo CHẶNG (vé + giữ tạm), giá theo chặng, sự kiện ghế. Dùng chung cho modules/public.ts (xem chuyến / ghế) và modules/online.ts (chọn ghế, đơn, thanh toán)
// — hai module không import chéo nhau (eslint.config.mjs).
import { randomBytes, createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Db } from '../prisma.service';
import { ApiError, invalid } from './api-error';
import { newToken, readCookie, requestMeta } from './auth';
import { segOf, segOverlap } from './booking-rules';
import type { Actor } from './ticket-core';

export const GUEST_COOKIE = 'hn_guest';
export const FIXED_HOLD_MINUTES = 15; // R3/T5: cố định, admin không sửa
export const FIXED_MIN_HOLD_MINUTES = 5;
export const DEFAULT_MAX_SEATS = 10;

const SETTING_KEYS = [
  'site_hotline', 'site_email', 'site_company_name', 'site_slogan', 'online_max_seats', 'online_payment_enabled', 'online_booking_cutoff_minutes', 'online_seat_pick_seconds',
  'online_max_open_orders_per_ip', 'online_max_orders_per_ip_per_hour', 'online_captcha_enabled', 'online_guest_session_hours', 'online_guest_session_retention_days',
  'online_seat_event_retention_days', 'online_api_log_retention_days',
] as const;

export interface OnlineSettings {
  hotline: string; email: string; company_name: string; slogan: string; max_seats: number;
  online_payment_enabled: boolean; online_booking_cutoff_minutes: number; online_hold_minutes: number; online_min_hold_minutes: number;
  online_seat_pick_seconds: number; online_max_open_orders_per_ip: number; online_max_orders_per_ip_per_hour: number; online_captcha_enabled: boolean;
  online_guest_session_hours: number; online_guest_session_retention_days: number; online_seat_event_retention_days: number; online_api_log_retention_days: number;
}

/** Đọc cài đặt (thiếu thì mặc định ERD T5; ngoài khoảng cho phép thì kẹp về khoảng). */
export async function loadOnlineSettings(db: Db): Promise<OnlineSettings> {
  const m = new Map((await db.appSetting.findMany({ where: { key: { in: [...SETTING_KEYS] } } })).map((r) => [r.key, r.value]));
  const num = (k: string, d: number, lo: number, hi: number) => {
    const n = Math.floor(Number(m.get(k)));
    return Math.min(hi, Math.max(lo, Number.isFinite(n) && m.has(k) ? n : d));
  };
  return {
    hotline: m.get('site_hotline') ?? '', email: m.get('site_email') ?? '', company_name: m.get('site_company_name') ?? 'Huệ Nghĩa', slogan: m.get('site_slogan') ?? '',
    max_seats: num('online_max_seats', DEFAULT_MAX_SEATS, 1, 60),
    online_payment_enabled: (m.get('online_payment_enabled') ?? 'true') !== 'false',
    online_booking_cutoff_minutes: num('online_booking_cutoff_minutes', 60, 0, 1440), // C33: mặc định 60 phút
    online_hold_minutes: FIXED_HOLD_MINUTES, online_min_hold_minutes: FIXED_MIN_HOLD_MINUTES,
    online_seat_pick_seconds: num('online_seat_pick_seconds', 300, 30, 1800),
    online_max_open_orders_per_ip: num('online_max_open_orders_per_ip', 3, 1, 50),
    online_max_orders_per_ip_per_hour: num('online_max_orders_per_ip_per_hour', 10, 1, 200),
    online_captcha_enabled: (m.get('online_captcha_enabled') ?? 'true') !== 'false',
    online_guest_session_hours: num('online_guest_session_hours', 24, 1, 720),
    online_guest_session_retention_days: num('online_guest_session_retention_days', 30, 1, 365),
    online_seat_event_retention_days: num('online_seat_event_retention_days', 7, 1, 365),
    online_api_log_retention_days: num('online_api_log_retention_days', 90, 1, 3650),
  };
}

// ---------- phiên khách ẩn danh (R13 a) ----------

export interface Guest { id: bigint; captcha_required: boolean; captcha_passed_at: Date | null; ip: string }
const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');
const uaHash = (ua: string | null) => (ua ? createHash('sha256').update(ua).digest('hex').slice(0, 32) : null);
export const clientIp = (req: Request) => requestMeta(req).ip ?? '0.0.0.0';

/** Phiên khách trong cookie, còn hạn; không có / hết hạn → null. Có phiên thì làm mới last_seen_at (tối đa 1 lần / phút). */
export async function readGuest(db: Db, req: Request): Promise<Guest | null> {
  const token = readCookie(req, GUEST_COOKIE);
  if (!token || token.length > 200) return null;
  const [g] = await db.$queryRaw<{ id: bigint; captcha_required: boolean; captcha_passed_at: Date | null }[]>`
    UPDATE guest_sessions SET last_seen_at = CASE WHEN last_seen_at < now() - interval '1 minute' THEN now() ELSE last_seen_at END
    WHERE token_hash = ${tokenHash(token)} AND expires_at > now() RETURNING id, captcha_required, captcha_passed_at`;
  return g ? { ...g, ip: clientIp(req) } : null;
}

/** Có phiên thì dùng, chưa có thì cấp mới và đặt cookie. Mỗi IP chỉ được cấp 60 phiên mỗi giờ (chặn bot phình bảng). */
export async function ensureGuest(db: Db, req: Request, res: Response, st: Pick<OnlineSettings, 'online_guest_session_hours'>): Promise<Guest> {
  const have = await readGuest(db, req);
  if (have) return have;
  const ip = clientIp(req);
  const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM guest_sessions WHERE client_ip = ${ip}::inet AND created_at > now() - interval '1 hour'`;
  if (n >= 60) throw new ApiError(429, 'RATE_LIMITED', 'Quá nhiều phiên mới từ địa chỉ của bạn, vui lòng thử lại sau ít phút.');
  const token = newToken();
  const expires = new Date(Date.now() + st.online_guest_session_hours * 3_600_000);
  const [g] = await db.$queryRaw<{ id: bigint }[]>`
    INSERT INTO guest_sessions (token_hash, client_ip, user_agent_hash, expires_at) VALUES (${tokenHash(token)}, ${ip}::inet, ${uaHash(requestMeta(req).userAgent)}, ${expires}) RETURNING id`;
  res.cookie(GUEST_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', expires, secure: (process.env.COOKIE_SECURE ?? String(process.env.NODE_ENV === 'production')) === 'true',
  });
  return { id: g.id, captcha_required: false, captcha_passed_at: null, ip };
}

/** API cần phiên (chọn tạm ghế, tạo đơn): không có → 401. */
export async function requireGuest(db: Db, req: Request): Promise<Guest> {
  const g = await readGuest(db, req);
  if (!g) throw new ApiError(401, 'NO_SESSION', 'Phiên đặt vé đã hết hạn hoặc chưa có, vui lòng tải lại trang.');
  return g;
}

// ---------- tài khoản hệ thống + người thao tác (R12, T4) ----------

/** Tài khoản system_online / system_scheduler; thiếu (chưa chạy migration) → 503. */
export async function systemUser(db: Db, username: 'system_online' | 'system_scheduler') {
  const u = await db.user.findFirst({ where: { username, is_system: true }, select: { user_id: true, username: true } });
  if (!u) throw new ApiError(503, 'UNAVAILABLE', 'Hệ thống chưa sẵn sàng nhận đặt vé online.');
  return u;
}

/** Người thao tác cho vé online: tài khoản hệ thống, doanh thu về trạm đi của vé (R12). */
export async function systemActor(db: Db, username: 'system_online' | 'system_scheduler', stationId: bigint): Promise<Actor> {
  const u = await systemUser(db, username);
  return { ctx: { userId: u.user_id, username: u.username, sessionId: '', ip: null, userAgent: null, isAdmin: false, employeeId: null, permissions: [] }, userId: u.user_id, stationId };
}

// ---------- tiện ích ----------

/** SĐT che 4 số giữa (R20): 0912345678 → 0912****78. */
export const maskPhone = (p: string | null | undefined) => (!p ? '' : p.length <= 6 ? `${p.slice(0, 2)}****` : `${p.slice(0, p.length - 6)}****${p.slice(-2)}`);

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // bỏ 0/O, 1/I (R20); 32 ký tự nên x % 32 không lệch
/** Mã đơn khó đoán: 12 ký tự ngẫu nhiên mật mã, không tuần tự, không chứa ngày. */
export function newOrderCode(): string {
  return Array.from(randomBytes(12), (x) => CODE_ALPHABET[x % CODE_ALPHABET.length]).join('');
}

/** Mã trạm theo thứ tự xe đi: trạm đi → trạm nhận thêm (seq) → trạm đến (cùng `route_stops` của phòng vé). */
export async function stopsOf(db: Db, tripId: bigint): Promise<number[]> {
  const t = await db.trip.findUniqueOrThrow({ where: { id: tripId }, select: { from_station_id: true, to_station_id: true } });
  const p = await db.tripPickupStation.findMany({ where: { trip_id: tripId }, orderBy: [{ seq: 'asc' }, { station_id: 'asc' }], select: { station_id: true } });
  return [Number(t.from_station_id), ...p.map((x) => Number(x.station_id)), Number(t.to_station_id)];
}

/** Điểm lên / xuống phải nằm trên lộ trình của phơi, lên đứng trước xuống; sai → 422. Trả chặng [from, to) theo chỉ số trạm. */
export function assertSegment(stops: number[], pickup: number, dropoff: number) {
  const f = stops.indexOf(pickup), t = stops.indexOf(dropoff);
  if (f < 0 || t < 0) throw invalid('VALIDATION_ERROR', 'Điểm đón / điểm trả không thuộc chuyến này.');
  if (f >= t) throw invalid('VALIDATION_ERROR', 'Điểm trả phải đứng sau điểm đón trên lộ trình của chuyến.');
  return { from: f, to: t };
}

export interface SeatRow { seat_code: string; floor_type: string; price: number }

/** Ghế khách thấy được của phơi: dòng gốc, không ẩn, không phải ghế dư (extra). */
export const publicSeats = (db: Db, tripId: bigint) => db.$queryRaw<SeatRow[]>`
  SELECT seat_code, floor_type, price FROM trip_seats WHERE trip_id = ${tripId} AND NOT is_hidden AND NOT is_extra AND floor_type <> 'extra' ORDER BY id`;

/**
 * Trạng thái ghế theo chặng (R2). `taken` = có vé hold / sold chồng chặng, hoặc nhân viên đang giữ cả ghế; `held` = PHIÊN KHÁC đang chọn tạm chồng chặng.
 * Vé nối tuyến A→B và B→C trên cùng ghế không chồng nhau.
 */
export async function seatStates(db: Db, tripId: bigint, pickup: number, dropoff: number, mine: bigint | null) {
  const stops = await stopsOf(db, tripId);
  const want = segOf(stops, pickup, dropoff);
  const tickets = await db.$queryRaw<{ seat_code: string; from_station_id: bigint | null; to_station_id: bigint | null }[]>`
    SELECT s.seat_code, t.from_station_id, t.to_station_id FROM trip_seats s JOIN tickets t ON t.id = s.ticket_id WHERE s.trip_id = ${tripId} AND t.status IN ('hold', 'sold')`;
  const holds = await db.$queryRaw<{ seat_code: string; from_station_id: bigint | null; to_station_id: bigint | null; guest_session_id: bigint | null; holder_type: string }[]>`
    SELECT seat_code, from_station_id, to_station_id, guest_session_id, holder_type FROM seat_holds WHERE trip_id = ${tripId} AND expires_at > now()`;
  const seg = (a: bigint | null, b: bigint | null) => segOf(stops, a == null ? null : Number(a), b == null ? null : Number(b));
  const taken = new Set<string>(), held = new Set<string>();
  for (const t of tickets) if (segOverlap(want, seg(t.from_station_id, t.to_station_id))) taken.add(t.seat_code);
  for (const h of holds) {
    if (!segOverlap(want, seg(h.from_station_id, h.to_station_id))) continue;
    if (h.holder_type === 'staff') taken.add(h.seat_code); // nhân viên giữ cả ghế: khách coi như đã có người
    else if (mine == null || h.guest_session_id !== mine) held.add(h.seat_code);
  }
  return { taken, held, stops, want };
}

export const stationFare = async (db: Db, from: bigint | number, to: bigint | number, typeId: bigint) =>
  (await db.stationPrice.findUnique({ where: { from_station_id_to_station_id_vehicle_type_id: { from_station_id: BigInt(from), to_station_id: BigInt(to), vehicle_type_id: typeId } }, select: { price: true } }))?.price ?? 0;

/**
 * Giá một ghế (R5, backend là nơi tính): chặng đủ cả tuyến → giá của ghế (admin có thể đã sửa tay), thiếu thì giá bảng; chặng ngắn hơn → giá bảng theo cặp trạm
 * (không có thì 0 = chưa bán được); ghế phụ luôn dùng giá riêng của ghế.
 */
export function seatPrice(seat: SeatRow, segmentFare: number, full: boolean): number {
  if (seat.floor_type === 'sub') return seat.price;
  return full ? (seat.price > 0 ? seat.price : segmentFare) : segmentFare;
}

type SeatEventRow = { seat: string; type: 'pick' | 'unpick' | 'hold' | 'release' | 'sold' | 'expire' | 'cancel'; actor: 'staff' | 'customer' | 'system'; ticketId?: bigint | null; from?: number | null; to?: number | null; channel?: string };

/** Ghi sự kiện ghế (cùng giao dịch với thay đổi) và báo realtime: `seat_change` đến máy nhân viên (SSE nội bộ) và máy khách xem chuyến (SSE công khai). */
export async function seatEvents(tx: Db, tripId: bigint, rows: SeatEventRow[]) {
  for (const r of rows) {
    await tx.seatEvent.create({ data: { trip_id: tripId, seat_code: r.seat, from_seq: r.from ?? null, to_seq: r.to ?? null, event_type: r.type, actor_type: r.actor, ticket_id: r.ticketId ?? null, channel: r.channel ?? 'online' } });
  }
  await tx.$executeRaw`SELECT pg_notify('seat_change', ${String(tripId)})`; // gửi lúc commit
}
