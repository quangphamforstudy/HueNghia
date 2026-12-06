// Module Đặt vé / bán vé (giai đoạn 1 của Plan/ERD_DatVe) — hợp đồng ở src/frontend/entities/ticket/api/ticketApi.ts.
// Liên kết: phơi + ghế (trips.ts), giá (pricing.ts), mạng lưới (network.ts), nhân sự + quyền (employees / auth), nhật ký (activity_logs).
// Mọi thao tác ghi = MỘT giao dịch: người thao tác lấy từ phiên (không nhận từ client), kiểm khóa quyền theo cờ ticket_permission_enforced (B16, B26),
// kiểm khóa sau khởi hành (B12), khóa dòng theo thứ tự id tăng dần (B19), ghi tiền vào sổ ticket_payment (B23), nhật ký (B18) và bản chụp ticket_history (B33).
// CHECK / trigger ở migration *_booking là lớp phòng thủ thứ hai; ở đây báo lỗi tiếng Việt trước.
import { randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, HttpCode, HttpException, Injectable, Param, Patch, Post, Put, Query, UseInterceptors } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Prisma } from '@prisma/client';
import type { Ticket as TicketRow } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { conflict, forbidden, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, AnyStaff } from '../common/auth';
import { NotifyChangeInterceptor } from '../common/realtime';
import { buildQr, parseQr } from '../common/ticket-qr';
import { visibleStationIds } from '../common/hr-access';
import { IdPipe } from '../common/id.pipe';
import { blankToNull, parseDate } from '../common/rules';
import { fmtTime, tripCode, tripSinks, tripStatus } from '../common/trip-rules';
import {
  ADJUST_DEPOSIT_REASON, BOOK_KEYS, DEFAULT_SUB_SEAT_PRICE, PAY_METHODS, SELL_KEYS, departAt, doubleSeatError, fareFor, fold, infoError, moveShare, netPaid, normalizePhone, planCancel, routeOrderError, priceError,
  ticketNoOf, tripLockError, segOf, segOverlap,
} from '../common/booking-rules';
import type { InfoInput, PlanTicket, Seg } from '../common/booking-rules';
import { assertShuttlePhoneLocked, settleShuttle, shuttleOnCancelAll, shuttleOnTransfer } from '../common/shuttle-core';
import { lockOnlineOrder, movePair, onlineHoldGuard, settleOnlineOrderAtCounter } from '../common/ticket-core';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const seatNatural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }); // A2 < A10
const MAX_SEATS = 60;
const HOLD_SECS = 300; // giữ ghế tạm 5 phút; frontend gia hạn mỗi 2 phút khi còn đang chọn
const num = (v: bigint | null | undefined) => (v == null ? null : Number(v));
const iso = (d: Date | null) => d?.toISOString() ?? null;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const hms = (d: Date) => d.toISOString().slice(11, 19);
/** C27: thông tin phơi trả kèm phản hồi quét / hoàn tác QR lên xe (lơ xe thấy ngay vé thuộc phơi nào). */
const tripOfQr = (t: { name: string; trip_date: Date; departure_time: Date }) => ({ trip_name: t.name, depart_date: ymd(t.trip_date), depart_time: hms(t.departure_time).slice(0, 5) });
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10); // ngày hiện tại theo Asia/Ho_Chi_Minh
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const seatList = (v: string[]) => [...new Set(v.map((s) => s.trim()).filter(Boolean))];
const MAX_REPRINTS = 2; // mỗi vé đã bán in lại tối đa 2 lần
const methods = PAY_METHODS as unknown as string[];

// Bỏ các khóa `keys` khỏi bản sao của object (dùng khi sao vé bỏ id / giờ tạo).
function omit<T extends object, K extends keyof T>(o: T, keys: readonly K[]): Omit<T, K> {
  const c = { ...o };
  for (const k of keys) delete c[k];
  return c;
}

/** Chữ QR của MỘT ghế của vé (thông tin như tờ vé in: mã vé, khách, tuyến, giờ, biển số, trạm, địa chỉ trung chuyển, baga, giá). */
function qrOf(t: { ticket_no: string; customer_name: string | null; phone: string | null; first_stop: string; last_stop: string; guest_type: string; pickup_address: string | null; dropoff_address: string | null; has_luggage: boolean; luggage_note: string | null; unit_price: number }, seat: string, trip: { route: string; date: Date; time: Date; plate: string | null }) {
  return buildQr({
    ticketNo: t.ticket_no, seat, name: t.customer_name, phone: t.phone, route: trip.route, date: trip.date.toISOString().slice(0, 10), time: fmtTime(trip.time).slice(0, 5), plate: trip.plate,
    firstStop: t.first_stop, lastStop: t.last_stop, guestType: t.guest_type, pickupAddress: t.pickup_address, dropoffAddress: t.dropoff_address,
    luggage: t.has_luggage ? (t.luggage_note?.trim() || 'Có') : null, unitPrice: t.unit_price,
  });
}

// ---------- DTO ----------

// Khoản tiền kèm phương thức (cọc / hoàn): số tiền > 0 + Tiền mặt | Chuyển khoản.
class Money {
  @IsInt() @Min(1) @Max(2_000_000_000) amount: number;
  @IsIn(methods) method: string;
}
// Thông tin CHUNG của vé (khách, SĐT, loại khách, trạm đi / đến, địa chỉ đón / trả, hành lý, ghi chú, đại lý); kiểm sâu hơn ở infoError (booking-rules).
class InfoBody {
  @IsOptional() @IsString() @MaxLength(200) customer_name?: string | null;
  @IsOptional() @IsString() @MaxLength(100) phone?: string | null;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsString({ each: true }) phone_extra?: string[];
  @IsString() guest_type: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) from_station_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) to_station_id?: number | null;
  @IsString() @MaxLength(200) first_stop: string;
  @IsString() @MaxLength(200) last_stop: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) pickup_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) dropoff_stop_id?: number | null;
  @IsOptional() @IsString() @MaxLength(500) pickup_address?: string | null;
  @IsOptional() @IsString() @MaxLength(500) dropoff_address?: string | null;
  @IsBoolean() has_luggage: boolean;
  @IsOptional() @IsString() @MaxLength(500) luggage_note?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) agent_id?: number | null;
}
// Thông tin vé + giá: đơn giá 1 ghế, ghế đôi, lý do khi bán 0đ.
class FormBody extends InfoBody {
  @IsInt() @Min(0) @Max(100_000_000) unit_price: number;
  @IsBoolean() is_double_seat: boolean;
  @IsOptional() @IsString() @MaxLength(500) zero_price_reason?: string | null;
}
// Danh sách mã ghế (1..60).
class SeatsBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_SEATS) @IsString({ each: true }) seat_codes: string[];
}
// Body nhả ghế giữ tạm: danh sách ghế cần nhả; bỏ trống = nhả hết ghế đang giữ trên phơi.
class ReleaseBody {
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_SEATS) @IsString({ each: true }) seat_codes?: string[];
}
class QrBody {
  @IsString() @MaxLength(4000) qr_text: string;
}
// Body đặt vé (hold): phơi + ghế + cọc tùy chọn; rebook = đặt lại từ vé hủy.
class BookBody extends FormBody {
  @IsInt() @Min(1) @Max(MAX_ID) trip_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_SEATS) @IsString({ each: true }) seat_codes: string[];
  @IsOptional() @ValidateNested() @Type(() => Money) deposit?: Money | null;
  @IsOptional() @IsBoolean() rebook?: boolean;
}
// Body bán thẳng: phơi + ghế + phương thức thanh toán; thu đủ tiền vé một lần.
class SellNewBody extends FormBody {
  @IsInt() @Min(1) @Max(MAX_ID) trip_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_SEATS) @IsString({ each: true }) seat_codes: string[];
  @IsIn(methods) payment_method: string;
  @IsOptional() @IsBoolean() rebook?: boolean;
}
// Body sửa vé hold: thông tin + giá + tổng cọc mới (+ phương thức) và phạm vi giá (một vé / cả nhóm chưa bán).
class EditBody extends FormBody {
  @IsInt() @Min(0) @Max(2_000_000_000) deposit_amount: number;
  @IsIn(methods) deposit_method: string;
  /** B30: sửa giá chọn CHỈ VÉ NÀY (one) hoặc CẢ NHÓM CHƯA BÁN (group). */
  @IsOptional() @IsIn(['one', 'group']) price_scope?: 'one' | 'group';
  /** C16: thông tin chung áp cho CẢ NHÓM vé đang đặt (group, mặc định) hoặc CHỈ VÉ NÀY (one). */
  @IsOptional() @IsIn(['one', 'group']) info_scope?: 'one' | 'group';
}
// Body bán vé đang hold: ghế muốn bán (bỏ trống = tất cả), phương thức thanh toán, có thể kèm nội dung sửa.
class SellBody {
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_SEATS) @IsString({ each: true }) seat_codes?: string[];
  @IsIn(methods) payment_method: string;
  @IsOptional() @ValidateNested() @Type(() => FormBody) edit?: FormBody | null;
}
// Body hủy ghế: ghế + lý do bắt buộc + khoản hoàn tùy chọn.
class CancelBody extends SeatsBody {
  /** Nối tuyến: ghế có nhiều vé theo chặng thì chỉ gỡ vé này khỏi các ghế (bỏ trống = vé duy nhất của ghế). */
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) ticket_id?: number;
  @IsString() @MaxLength(500) reason: string;
  @IsOptional() @ValidateNested() @Type(() => Money) refund?: Money | null;
}
// Body xác nhận lên xe thủ công (C18).
class BoardingItem {
  @IsInt() @Min(1) @Max(MAX_ID) ticket_id: number;
  @IsString() @MaxLength(20) seat_code: string;
}
class BoardingBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => BoardingItem) items: BoardingItem[];
}
// Body chuyển ghế: phơi đích + ghế đích (cùng số lượng) + phạm vi (một vé / cả nhóm) + lý do.
class TransferBody extends SeatsBody {
  /** Nối tuyến: vé nguồn khi ghế nguồn có nhiều vé theo chặng. */
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) ticket_id?: number;
  @IsInt() @Min(1) @Max(MAX_ID) to_trip_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_SEATS) @IsString({ each: true }) to_seat_codes: string[];
  /** B10 / C8: chuyển CẢ NHÓM (group) hoặc ĐƠN MỘT VÉ trong nhóm (ticket, mặc định). */
  @IsOptional() @IsIn(['ticket', 'group']) scope?: 'ticket' | 'group';
  @IsOptional() @IsString() @MaxLength(500) reason?: string | null;
}
// Body đặt lại ghế đã hủy: phơi đích + ghế đích.
class RestoreBody {
  @IsInt() @Min(1) @Max(MAX_ID) to_trip_id: number;
  @IsString() to_seat_code: string;
}
// Body lưu thứ tự sắp tay hành khách: MỌI vé hold / sold của phơi theo thứ tự mới.
class PaxOrderBody {
  @IsArray() @ArrayMaxSize(500) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) ticket_ids: number[];
}
// Body ghi lý do in lại vé đã bán: các ghế được in lại + lý do bắt buộc.
class ReprintBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_SEATS) @IsString({ each: true }) seat_codes: string[];
  @IsString() @MaxLength(500) reason: string;
}
// Query theo ngày (YYYY-MM-DD).
class DateQuery {
  @IsOptional() @IsString() @MaxLength(10) date?: string;
  // Bộ lọc nâng cao: chỉ giữ phơi có ÍT NHẤT 1 vé hold / sold trùng điểm dừng đón / trả.
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_ID) pickup_stop_id?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_ID) dropoff_stop_id?: number;
}
// Query tìm vé theo từ khóa (tên / SĐT / mã vé).
class SearchQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}
// Query lịch sử vé: từ khóa, ngày, hướng, tuyến, khung giờ, nhân viên, trạm, phân trang.
class HistoryQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(10) date?: string;
  @IsOptional() @IsString() direction_id?: string;
  @IsOptional() @IsString() route_id?: string;
  @IsOptional() @IsIn(['morning', 'afternoon', 'evening']) hour?: string;
  @IsOptional() @IsString() @MaxLength(40) staff_id?: string;
  @IsOptional() @IsString() station_id?: string;
  /** Chỉ cho /history/cancellations: 'sold' = hủy ghế vé ĐÃ BÁN, 'hold' = hủy ghế vé ĐÃ ĐẶT (chưa bán). */
  @IsOptional() @IsIn(['sold', 'hold']) kind?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() page_size?: string;
}

// ---------- kiểu nội bộ ----------

interface Actor {
  ctx: AuthCtx;
  userId: string;
  stationId: bigint;
}
interface Settings {
  requirePhone: boolean;
  requireName: boolean;
  enforced: boolean;
}
type Reopen = { id: bigint } | null;
type Agent = { agent_id: bigint | null; agent_name: string | null; agent_commission_rate: Prisma.Decimal | null };

/** Lỗi DB (trigger / CHECK) → 422 tiếng Việt; tranh chấp đồng thời → 409. */
function dbError(e: unknown): unknown {
  if (e instanceof HttpException) return e;
  const text = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: string }).code;
  if (code === 'P2034' || text.includes('40001') || text.includes('40P01')) return conflict('RETRY', 'Có người thao tác cùng lúc, vui lòng thử lại.');
  if (code === 'P2002') return conflict('DUPLICATE', 'Dữ liệu bị trùng, vui lòng tải lại.');
  if (text.includes('23514') || code === 'P2004') {
    const m = /message: "([^"]+)"/.exec(text) ?? /ERROR:\s*([^\n]+)/.exec(text);
    // Trigger khóa phơi (B12 / đóng băng) từ chối giữa chừng khi phơi vừa đóng Re-open / đóng băng: cùng mã với kiểm tra ở sellableTrip.
    if (m && /chưa Re-open|đóng băng/.test(m[1])) return conflict('TRIP_LOCKED', m[1]);
    return invalid('VALIDATION_ERROR', m?.[1] ?? 'Dữ liệu không hợp lệ.');
  }
  return e;
}

const CHANGE_KEYS = [
  'ticket_no', 'status', 'channel', 'group_ticket_id', 'transferred_from_ticket_id', 'restored_from_cancellation_id', 'customer_id', 'customer_name', 'phone', 'phone_extra', 'guest_type',
  'first_stop', 'last_stop', 'from_station_id', 'to_station_id', 'pickup_stop_id', 'dropoff_stop_id', 'pickup_address', 'dropoff_address', 'has_luggage', 'luggage_note', 'note', 'unit_price', 'is_double_seat',
  'zero_price_reason', 'sold_at', 'agent_id', 'agent_name', 'agent_commission_rate', 'selling_station_id', 'sold_by', 'booked_station_id', 'booked_by', 'sold_phase',
  'reopen_event_id', 'settled_reopen_event_id', 'seat_codes', 'seat_count', 'total_amount', 'paid_amount',
] as const;

/** Thông tin CHUNG áp cho các vé hold cùng nhóm khi sửa (B30). */
const SHARED = ['customer_name', 'phone', 'phone_extra', 'guest_type', 'first_stop', 'last_stop', 'from_station_id', 'to_station_id', 'pickup_stop_id', 'dropoff_stop_id', 'pickup_address', 'dropoff_address', 'has_luggage', 'luggage_note', 'note', 'agent_id'] as const;

// Nghiệp vụ Đặt / bán vé (ERD_DatVe): đặt, bán, sửa, tách vé, hủy, chuyển, đặt lại, ghế phụ; đọc phơi + sơ đồ ghế + lịch sử. Mọi ghi là một giao dịch.
@Injectable()
export class BookingService {
  constructor(private readonly db: PrismaService) {}

  // ---------- nền: giao dịch, người thao tác, cài đặt, quyền ----------

  private async run<T>(ctx: AuthCtx, fn: (tx: Db, a: Actor, st: Settings) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(
        async (tx) => fn(tx, await this.actor(tx, ctx), await this.settings(tx)),
        { timeout: 30_000 },
      );
    } catch (e) {
      throw dbError(e);
    }
  }

  /** Trạm chịu doanh số / ghi tiền: trạm chính của nhân viên; admin gốc = trạm hệ thống "Admin" (B4). */
  private async actor(tx: Db, ctx: AuthCtx): Promise<Actor> {
    let station: bigint | undefined;
    if (ctx.isAdmin) station = (await tx.station.findFirst({ where: { is_system: true }, select: { id: true } }))?.id;
    else if (ctx.employeeId != null) station = (await tx.employeeStation.findFirst({ where: { employee_id: BigInt(ctx.employeeId), is_primary: true, valid_to: null }, select: { station_id: true } }))?.station_id;
    if (station == null) throw forbidden('Tài khoản chưa có trạm làm việc chính, không thao tác vé được.');
    return { ctx, userId: ctx.userId, stationId: station };
  }

  // Đọc cài đặt đặt vé (bắt buộc SĐT / tên, bật kiểm quyền) từ app_settings.
  private async settings(db: Db): Promise<Settings> {
    const m = new Map((await db.appSetting.findMany()).map((r) => [r.key, r.value]));
    return { requirePhone: (m.get('ticket_require_phone') ?? 'true') === 'true', requireName: m.get('ticket_require_name') === 'true', enforced: m.get('ticket_permission_enforced') === 'true' };
  }

  /** B16: khóa quyền chỉ bắt buộc khi cờ bật (HR cấp quyền xong mới bật); admin gốc luôn có. */
  private need(a: Actor, st: Settings, keys: readonly string[]) {
    if (st.enforced && !a.ctx.isAdmin && !keys.some((k) => a.ctx.permissions.includes(k))) throw forbidden(`Bạn không có quyền thực hiện thao tác này (cần ${keys.join(' hoặc ')}).`);
  }
  // Người này có khóa quyền `key` không (cờ kiểm quyền tắt thì ai cũng có; admin gốc luôn có).
  private can(a: Actor, st: Settings, key: string) {
    return !st.enforced || a.ctx.isAdmin || a.ctx.permissions.includes(key);
  }
  // Cổng đọc: khi bật kiểm quyền, người không có khóa đặt / bán / xem vé / xem khách bị 403.
  private async readGate(ctx: AuthCtx) {
    const st = await this.settings(this.db);
    if (st.enforced && !ctx.isAdmin && !['book_ticket', 'sell_ticket', 'view_tickets', 'view_customers', 'freeze_trip', 'assign_depart_reopen', 'edit_after_departure', 'print_transship_ticket'].some((k) => ctx.permissions.includes(k))) throw forbidden();
  }

  // ---------- phơi, ghế, khách, đại lý ----------

  // Đợt Re-open đang mở của phơi (cho phép bán sau khởi hành), null nếu không có.
  private async openReopen(tx: Db, tripId: bigint): Promise<Reopen> {
    return tx.tripReopenEvent.findFirst({ where: { trip_id: tripId, status: 'OPEN' }, select: { id: true } });
  }

  /** Chỉ đặt / bán trên phơi thật (quyết định 23), qua khóa B12. */
  /** `needVehicle`: BÁN vé (thu tiền) cần phơi đã có xe; đặt giữ chỗ (hold) thì không. */
  private async sellableTrip(tx: Db, a: Actor, id: number | bigint, needVehicle = false) {
    const trip = await tx.trip.findFirst({ where: { id: BigInt(id), is_template: false }, include: { manifest: { select: { status: true, frozen_at: true } } } });
    if (!trip) throw notFound('Không tìm thấy phơi xe.');
    const open = await this.openReopen(tx, trip.id);
    const msg = tripLockError({ tripStatus: trip.status === 'cancelled' ? 'cancelled' : 'open', hasManifest: !!trip.manifest, hasOpenReopen: !!open, frozen: !!trip.manifest?.frozen_at });
    if (msg) throw conflict('TRIP_LOCKED', msg);
    if (needVehicle && trip.vehicle_id == null) throw conflict('NO_VEHICLE', 'Phơi chưa có xe — chỉ định xe trước khi bán vé.');
    return { trip, open };
  }
  private phase = (open: Reopen) => ({ sold_phase: open ? 'POST_DEPART' : 'PRE_DEPART', reopen_event_id: open?.id ?? null });

  /** Khóa dòng ghế theo id tăng dần (B19). Ghế nối tuyến có nhiều dòng cùng mã (dòng gốc + dòng phụ is_extra). */
  private async lockSeats(tx: Db, tripId: bigint, codes: string[]) {
    return tx.$queryRaw<{ id: bigint; seat_code: string; floor_type: string; is_hidden: boolean; ticket_id: bigint | null; is_extra: boolean }[]>`
      SELECT id, seat_code, floor_type, is_hidden, ticket_id, is_extra FROM trip_seats WHERE trip_id = ${tripId} AND seat_code = ANY(${codes}::text[]) ORDER BY id FOR UPDATE`;
  }
  /** Mã trạm theo thứ tự xe đi: trạm đi → trạm nhận thêm (seq) → trạm đến (cùng thứ tự `route_stops` của seat-map). */
  private async stopsOf(tx: Db, tripId: bigint): Promise<number[]> {
    const t = await tx.trip.findUniqueOrThrow({ where: { id: tripId }, select: { from_station_id: true, to_station_id: true } });
    const p = await tx.tripPickupStation.findMany({ where: { trip_id: tripId }, orderBy: [{ seq: 'asc' }, { station_id: 'asc' }], select: { station_id: true } });
    return [Number(t.from_station_id), ...p.map((x) => Number(x.station_id)), Number(t.to_station_id)];
  }
  /** C15: sai chiều trên lộ trình phơi → 422. */
  private async assertRouteOrder(tx: Db, tripId: bigint, from: number | null | undefined, to: number | null | undefined) {
    if (from == null || to == null) return;
    const err = routeOrderError(await this.stopsOf(tx, tripId), from, to);
    if (err) throw invalid('VALIDATION_ERROR', err);
  }
  // Khóa dòng các vé theo id tăng dần (B19) để hai giao dịch không khóa chéo nhau.
  private async lockTickets(tx: Db, ids: bigint[]) {
    if (ids.length) await tx.$queryRaw`SELECT id FROM tickets WHERE id = ANY(${ids}::bigint[]) ORDER BY id FOR UPDATE`;
  }

  /**
   * Ghế bán được của phơi (B19: khóa rồi mới gán; ai chậm hơn nhận 409 SEAT_TAKEN). Trả theo đúng thứ tự `codes`.
   * `ends` (nối tuyến, một phần tử chung hoặc theo từng ghế): chặng của vé mới — ghế đã có vé vẫn nhận được nếu chặng không chồng chặng vé nào trên ghế
   * (khi đó tạo dòng phụ is_extra). Không truyền = vé chiếm cả tuyến, ghế phải trống hẳn.
   */
  private async takeEmpty(tx: Db, a: Actor, tripId: bigint, rawCodes: string[], ends?: { from: number | null; to: number | null } | ({ from: number | null; to: number | null } | undefined)[]) {
    const codes = seatList(rawCodes);
    if (!codes.length) throw invalid('VALIDATION_ERROR', 'Chưa chọn ghế.');
    const all = await this.lockSeats(tx, tripId, codes);
    const owners = [...new Set(all.filter((r) => r.ticket_id != null).map((r) => r.ticket_id as bigint))];
    const needSeg = ends != null && owners.length > 0;
    const stops = needSeg ? await this.stopsOf(tx, tripId) : [];
    const segOfTicket = new Map<bigint, Seg>();
    if (needSeg) for (const t of await tx.ticket.findMany({ where: { id: { in: owners } }, select: { id: true, from_station_id: true, to_station_id: true } })) segOfTicket.set(t.id, segOf(stops, num(t.from_station_id), num(t.to_station_id)));
    const seats: { id: bigint; seat_code: string; floor_type: string; is_hidden: boolean; ticket_id: bigint | null }[] = [];
    for (const [i, c] of codes.entries()) {
      const rows = all.filter((r) => r.seat_code === c);
      const base = rows.find((r) => !r.is_extra);
      if (!base || base.is_hidden || base.floor_type === 'extra') throw invalid('VALIDATION_ERROR', `Ghế ${c} không tồn tại.`);
      const taken = rows.filter((r) => r.ticket_id != null);
      if (taken.length) {
        const e = Array.isArray(ends) ? ends[i] : ends;
        const want: Seg = e == null ? null : segOf(stops, e.from, e.to);
        if (e == null || taken.some((r) => segOverlap(want, segOfTicket.get(r.ticket_id as bigint) ?? null))) {
          throw conflict('SEAT_TAKEN', e == null ? `Ghế ${c} vừa có người đặt — chọn ghế khác.` : `Ghế ${c} đã có vé trùng chặng này — chọn chặng hoặc ghế khác.`);
        }
      }
      if (base.ticket_id == null) seats.push(base);
      else {
        const x = await tx.tripSeat.create({ data: { trip_id: tripId, seat_code: c, floor_type: base.floor_type, is_hidden: true, is_extra: true, price: 0 } });
        seats.push({ id: x.id, seat_code: c, floor_type: x.floor_type, is_hidden: true, ticket_id: null });
      }
    }
    // Giữ ghế tạm (realtime): ghế người KHÁC đang giữ chưa hết hạn thì từ chối; ghế của mình hoặc hết hạn thì đặt được và xóa dòng giữ.
    // Khách online chọn tạm theo CHẶNG (C32): chỉ chặn khi chặng của vé mới chồng chặng khách đang chọn.
    const live = await tx.$queryRaw<{ seat_code: string; user_name: string; holder_type: string; from_station_id: bigint | null; to_station_id: bigint | null }[]>`
      SELECT seat_code, user_name, holder_type, from_station_id, to_station_id FROM seat_holds
      WHERE trip_id = ${tripId} AND seat_code = ANY(${codes}::text[]) AND user_id IS DISTINCT FROM ${a.userId}::uuid AND expires_at > now() ORDER BY id`;
    if (live.length) {
      const stopsH = await this.stopsOf(tx, tripId);
      for (const h of live) {
        const e = Array.isArray(ends) ? ends[codes.indexOf(h.seat_code)] : ends;
        if (h.holder_type === 'staff' || e == null || segOverlap(segOf(stopsH, e.from, e.to), segOf(stopsH, num(h.from_station_id), num(h.to_station_id)))) {
          throw conflict('SEAT_HELD', `Ghế ${h.seat_code} đang được ${h.user_name} chọn — chọn ghế khác.`);
        }
      }
    }
    await tx.$executeRaw`DELETE FROM seat_holds WHERE trip_id = ${tripId} AND seat_code = ANY(${codes}::text[]) AND (holder_type = 'staff' OR expires_at <= now())`;
    return seats;
  }
  /** Gán ghế TRỐNG cho vé; nếu `from` có giá trị thì đổi chủ ghế từ vé đó (tách vé / chuyển ghế). */
  private async assign(tx: Db, ids: bigint[], ticketId: bigint, from: bigint | null = null) {
    const r = await tx.tripSeat.updateMany({ where: { id: { in: ids }, ticket_id: from }, data: { ticket_id: ticketId, qr_text: null } });
    if (r.count !== ids.length) throw conflict('SEAT_TAKEN', 'Ghế vừa thay đổi, vui lòng tải lại.');
  }

  /** Khách theo SĐT chính (B14): tìm hoặc tạo, tên = tên khác rỗng gần nhất. Vé không SĐT → null. */
  private async customerOf(tx: Db, phone: string | null, name: string | null): Promise<bigint | null> {
    if (!phone) return null;
    const [c] = await tx.$queryRaw<{ id: bigint }[]>`
      INSERT INTO customers (customer_code, phone, full_name) VALUES ('KH' || lpad(nextval('customer_code_seq')::text, 4, '0'), ${phone}, ${name}::text)
      ON CONFLICT (phone) DO UPDATE SET full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), customers.full_name) RETURNING id`;
    return c.id;
  }

  /** Kiểm hợp lệ thông tin chung (B4) và trả cột ghi. `editing` = sửa vé hold cũ. */
  private async cleanInfo(tx: Db, b: InfoBody, st: Settings, editing?: { phone: string | null; customer_name: string | null }) {
    const err = infoError(b as InfoInput, st, editing);
    if (err) throw invalid('VALIDATION_ERROR', err);
    // Trạm đến là BẮT BUỘC và phải có mã trạm (không cho gõ tay ngoài danh mục): không có thì không tra được giá, Lộ trình / Bộ lọc bỏ sót vé.
    if (b.to_station_id == null) throw invalid('VALIDATION_ERROR', 'Vui lòng chọn trạm đến.');
    const ids = [b.from_station_id, b.to_station_id].filter((x): x is number => x != null);
    if (b.from_station_id != null && b.from_station_id === b.to_station_id) throw invalid('VALIDATION_ERROR', 'Trạm đến phải khác trạm đi.');
    if (ids.length && (await tx.station.count({ where: { id: { in: ids.map(BigInt) }, is_system: false } })) !== ids.length) throw invalid('VALIDATION_ERROR', 'Trạm không tồn tại.');
    // C29: điểm rước chọn từ danh mục phải tồn tại, đang hoạt động và thuộc trạm đi của vé; khách trạm / không chọn → NULL.
    let pickupStopId: bigint | null = null;
    if (b.pickup_stop_id != null && b.guest_type !== 'Khách trạm') {
      const stop = await tx.stopStation.findUnique({ where: { id: BigInt(b.pickup_stop_id) }, select: { active: true, station_id: true } });
      if (!stop || !stop.active) throw invalid('VALIDATION_ERROR', 'Điểm rước không tồn tại hoặc đã ngừng hoạt động.');
      if (b.from_station_id == null || stop.station_id !== BigInt(b.from_station_id)) throw invalid('VALIDATION_ERROR', 'Điểm rước phải thuộc trạm đi của vé.');
      pickupStopId = BigInt(b.pickup_stop_id);
    }
    // Điểm trả (ô "Trung chuyển đến"): cùng quy tắc, thuộc TRẠM ĐẾN của vé.
    let dropoffStopId: bigint | null = null;
    if (b.dropoff_stop_id != null && b.guest_type !== 'Khách trạm') {
      const stop = await tx.stopStation.findUnique({ where: { id: BigInt(b.dropoff_stop_id) }, select: { active: true, station_id: true } });
      if (!stop || !stop.active) throw invalid('VALIDATION_ERROR', 'Điểm trả không tồn tại hoặc đã ngừng hoạt động.');
      if (b.to_station_id == null || stop.station_id !== BigInt(b.to_station_id)) throw invalid('VALIDATION_ERROR', 'Điểm trả phải thuộc trạm đến của vé.');
      dropoffStopId = BigInt(b.dropoff_stop_id);
    }
    const phone = normalizePhone(b.phone) || null;
    const name = blankToNull(b.customer_name);
    return {
      phone,
      name,
      cols: {
        customer_name: name, phone, phone_extra: (b.phone_extra ?? []).map(normalizePhone).filter(Boolean), guest_type: b.guest_type,
        first_stop: b.first_stop.trim(), last_stop: b.last_stop.trim(), from_station_id: b.from_station_id == null ? null : BigInt(b.from_station_id),
        to_station_id: b.to_station_id == null ? null : BigInt(b.to_station_id), pickup_stop_id: pickupStopId, dropoff_stop_id: dropoffStopId, pickup_address: blankToNull(b.pickup_address), dropoff_address: blankToNull(b.dropoff_address),
        has_luggage: b.has_luggage, luggage_note: b.has_luggage ? blankToNull(b.luggage_note) : null, note: blankToNull(b.note),
      },
    };
  }
  /** Đại lý đang dùng + bản chụp tên / tỷ lệ lúc bán (B24). */
  private async agentOf(tx: Db, id: number | null | undefined): Promise<Agent> {
    if (id == null) return { agent_id: null, agent_name: null, agent_commission_rate: null };
    const g = await tx.agent.findUnique({ where: { id: BigInt(id) } });
    if (!g || !g.active) throw invalid('VALIDATION_ERROR', 'Đại lý không tồn tại.');
    return { agent_id: g.id, agent_name: g.name, agent_commission_rate: g.commission_rate };
  }

  /** B4/B16: đơn giá hợp lệ; người không có change_price (khi bật kiểm quyền) không đổi giá bảng và không bán 0đ. */
  private async priceGuard(tx: Db, a: Actor, st: Settings, vehicleTypeId: bigint, f: FormBody, prevPrice?: number) {
    const err = priceError(f.unit_price, f.zero_price_reason);
    if (err) throw invalid('VALIDATION_ERROR', err);
    const fare = f.from_station_id != null && f.to_station_id != null
      ? await tx.stationPrice.findUnique({
          where: { from_station_id_to_station_id_vehicle_type_id: { from_station_id: BigInt(f.from_station_id), to_station_id: BigInt(f.to_station_id), vehicle_type_id: vehicleTypeId } },
          select: { price: true, double_seat_price: true },
        })
      : null;
    // Ghế đôi chỉ có ở loại xe mà bảng giá có giá ghế đôi (vd xe phòng 24 chỗ có, giường 34 chỗ không).
    const dbl = doubleSeatError(fare, f.is_double_seat);
    if (dbl) throw invalid('VALIDATION_ERROR', dbl);
    if (prevPrice === f.unit_price || this.can(a, st, 'change_price')) return;
    if (f.unit_price === 0) throw forbidden('Bạn không có quyền bán giá 0đ (cần quyền change_price).');
    if (fare && f.unit_price !== fareFor(fare, f.is_double_seat)) throw forbidden('Bạn không có quyền đổi giá vé khác bảng giá (cần quyền change_price).');
  }

  // ---------- sổ tiền, nhật ký, lịch sử ----------

  // Ghi một dòng sổ tiền của vé (cọc / thu / hoàn) với trạm + người thu.
  private async pay(tx: Db, a: Actor, ticketId: bigint, kind: 'deposit' | 'payment' | 'refund', amount: number, method: string, open: Reopen, reason: string | null = null, afterSale = false) {
    return tx.ticketPayment.create({
      data: { ticket_id: ticketId, kind, amount, method, reason, station_id: a.stationId, created_by: a.userId, reopen_event_id: open?.id ?? null, after_sale: afterSale },
    });
  }
  /** Chuyển tiền giữa hai vé bằng cặp transfer_out / transfer_in ghi trong cùng giao dịch (B6, B23, B27); dùng chung với Trung chuyển (common/ticket-core.ts). */
  private movePair(tx: Db, a: Actor, from: bigint, to: bigint, amount: number, open: Reopen) {
    return movePair(tx, a, from, to, amount, open?.id ?? null);
  }
  // Ghi nhật ký admin cho thao tác vé (activity_logs); trả id để gắn vào bản chụp lịch sử.
  private async log(tx: Db, a: Actor, action: string, entityId: bigint, summary: string, detail: object): Promise<bigint> {
    const { ctx } = a;
    const r = await tx.activityLog.create({
      data: {
        category: 'admin', event_type: action, entity: 'ticket', entity_id: String(entityId), summary, detail, user_id: ctx.userId, username: ctx.username, session_id: ctx.sessionId, ip: ctx.ip, user_agent: ctx.userAgent,
      },
      select: { id: true },
    });
    return r.id;
  }

  /**
   * B33 fn_snapshot_ticket: chụp ĐẦY ĐỦ vé SAU khi ghế và tiền đã ghi (không dùng trigger vì ghế / tiền đổi mà dòng ticket có thể không đổi).
   * version_no = max + 1 dưới khóa dòng vé (B19); changed_fields = so với bản trước của chính vé.
   */
  private async snapshot(tx: Db, a: Actor, ticketId: bigint, event: string, o: { reason?: string | null; payment?: bigint | null; cancellation?: bigint | null; log?: bigint | null; reprintSeats?: string[] } = {}) {
    await tx.$queryRaw`SELECT id FROM tickets WHERE id = ${ticketId} FOR UPDATE`;
    const t = await tx.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    const seats = await tx.tripSeat.findMany({ where: { ticket_id: ticketId }, select: { id: true, seat_code: true, floor_type: true }, orderBy: { id: 'asc' } });
    const pays = await tx.ticketPayment.findMany({ where: { ticket_id: ticketId }, select: { kind: true, amount: true } });
    const prev = await tx.ticketHistory.findFirst({ where: { ticket_id: ticketId }, orderBy: { version_no: 'desc' } });
    const trip = await tx.trip.findUniqueOrThrow({ where: { id: t.trip_id } });
    const vehicle = trip.vehicle_id == null ? null : await tx.vehicle.findUnique({ where: { id: trip.vehicle_id }, select: { plate: true } });
    const route = trip.route_id == null ? null : await tx.route.findUnique({ where: { id: trip.route_id }, select: { label: true } });
    // B31: mỗi lần vé đổi (đặt, bán, sửa, tách, chuyển, đặt thêm...) ghi lại chữ QR của từng ghế vé đang giữ.
    for (const st of seats) await tx.tripSeat.update({ where: { id: st.id }, data: { qr_text: qrOf(t, st.seat_code, { route: route?.label ?? trip.name, date: trip.trip_date, time: trip.departure_time, plate: vehicle?.plate ?? null }) } });
    const snap = {
      ...omit(t, ['id', 'created_at', 'updated_at', 'hold_expires_at', 'booked_at', 'booked_origin_id', 'sold_origin_id', 'pax_order', 'payment_order_id'] as const), seat_codes: seats.map((s) => s.seat_code).join(','), seat_count: seats.length,
      sub_seat_count: seats.filter((s) => s.floor_type === 'sub').length, total_amount: t.unit_price * seats.length, paid_amount: netPaid(pays),
    };
    // C28: in lại không đổi vé; seat_codes / seat_count của dòng = các ghế được in lại, không tính là thay đổi.
    if (o.reprintSeats) Object.assign(snap, { seat_codes: o.reprintSeats.join(','), seat_count: o.reprintSeats.length, sub_seat_count: 0 });
    const changed = prev && !o.reprintSeats ? CHANGE_KEYS.filter((k) => String((snap as Record<string, unknown>)[k] ?? '') !== String((prev as Record<string, unknown>)[k] ?? '')) : [];
    await tx.ticketHistory.create({
      data: {
        ...snap, ticket_id: ticketId, version_no: (prev?.version_no ?? 0) + 1, event_type: event, reason: o.reason ?? null, changed_fields: prev ? changed.join(',') || null : null,
        payment_id: o.payment ?? null, cancellation_id: o.cancellation ?? null, activity_log_id: o.log ?? null,
        trip_depart_at: departAt(trip.trip_date, trip.departure_time), trip_route_name: route?.label ?? trip.name, vehicle_plate: vehicle?.plate ?? null, acted_by: a.userId, acted_station_id: a.stationId,
      },
    });
  }

  // Lấy mã vé kế tiếp từ dãy ticket_no_seq (dạng SGCD-0001).
  private async ticketNo(tx: Db) {
    const [r] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ticket_no_seq') AS n`;
    return ticketNoOf(Number(r.n));
  }
  /** Tạo vé mới (hold hoặc sold) trên các ghế đã khóa; người thao tác = người đặt = người chịu doanh số (B7). */
  private async createTicket(
    tx: Db, a: Actor, d: { tripId: bigint; open: Reopen; status: 'hold' | 'sold'; seatIds: bigint[]; info: Awaited<ReturnType<BookingService['cleanInfo']>>; agent: Agent; f: FormBody },
  ) {
    const customer_id = await this.customerOf(tx, d.info.phone, d.info.name);
    const t = await tx.ticket.create({
      data: {
        trip_id: d.tripId, ticket_no: await this.ticketNo(tx), status: d.status, customer_id, ...d.info.cols, unit_price: d.f.unit_price, is_double_seat: d.f.is_double_seat,
        zero_price_reason: d.f.unit_price === 0 ? blankToNull(d.f.zero_price_reason) : null, ...d.agent, selling_station_id: a.stationId, sold_by: a.userId, booked_station_id: a.stationId,
        booked_by: a.userId, sold_at: d.status === 'sold' ? new Date() : null, ...this.phase(d.open),
      },
    });
    await this.assign(tx, d.seatIds, t.id);
    return t;
  }
  private out = (t: { id: bigint; ticket_no: string }) => ({ ticket_id: Number(t.id), ticket_no: t.ticket_no });

  /** C16: đặt / bán nhiều ghế = MỖI GHẾ MỘT VÉ, cùng group_ticket_id (vé đầu = chính nó). Trả các vé theo thứ tự ghế. */
  private async createPerSeat(tx: Db, a: Actor, d: { tripId: bigint; open: Reopen; status: 'hold' | 'sold'; seats: { id: bigint; seat_code: string }[]; info: Awaited<ReturnType<BookingService['cleanInfo']>>; agent: Agent; f: FormBody }) {
    const made: (TicketRow & { seat_code: string })[] = [];
    for (const s of d.seats) made.push({ ...(await this.createTicket(tx, a, { ...d, seatIds: [s.id] })), seat_code: s.seat_code });
    if (made.length > 1) {
      await tx.ticket.updateMany({ where: { id: { in: made.map((t) => t.id) } }, data: { group_ticket_id: made[0].id } });
      for (const t of made) t.group_ticket_id = made[0].id;
    }
    return made;
  }
  private outAll = (made: { id: bigint; ticket_no: string; seat_code: string }[]) => ({ ...this.out(made[0]), tickets: made.map((t) => ({ ...this.out(t), seat_codes: [t.seat_code] })) });

  // ---------- ĐẶT / BÁN MỚI ----------

  /** fn_book_ticket / fn_rebook (nút Đặt): vé hold, cọc > 0 ghi deposit (B4). */
  async book(ctx: AuthCtx, b: BookBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, BOOK_KEYS);
      const { trip, open } = await this.sellableTrip(tx, a, b.trip_id);
      const info = await this.cleanInfo(tx, b, st);
      await this.assertRouteOrder(tx, trip.id, b.from_station_id, b.to_station_id);
      await this.priceGuard(tx, a, st, trip.vehicle_type_id, b);
      const seats = await this.takeEmpty(tx, a, trip.id, b.seat_codes, { from: b.from_station_id ?? null, to: b.to_station_id ?? null });
      const total = b.unit_price * seats.length;
      const dep = b.deposit && b.deposit.amount > 0 ? b.deposit : null;
      if (dep && b.agent_id != null) throw invalid('VALIDATION_ERROR', 'Vé đại lý không thu cọc: đại lý tự thu tiền khách.');
      if (dep && dep.amount > total) throw invalid('VALIDATION_ERROR', `Tiền cọc không được vượt tiền vé (${total.toLocaleString('vi-VN')}đ).`);
      const made = await this.createPerSeat(tx, a, { tripId: trip.id, open, status: 'hold', seats, info, agent: await this.agentOf(tx, b.agent_id), f: b });
      // Tổng cọc chia đều theo ghế, phần dư dồn cho vé đầu.
      const base = dep ? Math.floor(dep.amount / made.length) : 0;
      const event = b.rebook ? 'rebook' : 'book';
      for (const [i, t] of made.entries()) {
        const share = dep ? base + (i === 0 ? dep.amount - base * made.length : 0) : 0;
        const p = dep && share > 0 ? await this.pay(tx, a, t.id, 'deposit', share, dep.method, open) : null;
        const log = await this.log(tx, a, event, t.id, `${b.rebook ? 'Đặt lại' : 'Đặt'} vé ${t.ticket_no} (${t.seat_code}) phơi ${trip.name}`, { trip_id: Number(trip.id), seats: [t.seat_code], deposit: share });
        await this.snapshot(tx, a, t.id, event, { payment: p?.id, log });
      }
      return this.outAll(made);
    });
  }

  /** fn_sell_ticket (bán thẳng): vé sold, thu đủ tiền vé bằng một dòng payment (B4). */
  async sellNew(ctx: AuthCtx, b: SellNewBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, SELL_KEYS);
      const { trip, open } = await this.sellableTrip(tx, a, b.trip_id, true);
      const info = await this.cleanInfo(tx, b, st);
      await this.assertRouteOrder(tx, trip.id, b.from_station_id, b.to_station_id);
      await this.priceGuard(tx, a, st, trip.vehicle_type_id, b);
      const seats = await this.takeEmpty(tx, a, trip.id, b.seat_codes, { from: b.from_station_id ?? null, to: b.to_station_id ?? null });
      const made = await this.createPerSeat(tx, a, { tripId: trip.id, open, status: 'sold', seats, info, agent: await this.agentOf(tx, b.agent_id), f: b });
      const event = b.rebook ? 'rebook' : 'sell';
      for (const t of made) {
        const p = b.unit_price > 0 && b.agent_id == null ? await this.pay(tx, a, t.id, 'payment', b.unit_price, b.payment_method, open) : null; // vé đại lý: đại lý tự thu, không có dòng thu (ERD_KetCa O3)
        const log = await this.log(tx, a, event, t.id, `Bán${b.rebook ? ' (đặt lại)' : ''} vé ${t.ticket_no} (${t.seat_code}) phơi ${trip.name}`, { trip_id: Number(trip.id), seats: [t.seat_code], amount: b.unit_price });
        await this.snapshot(tx, a, t.id, event, { payment: p?.id, log });
      }
      return this.outAll(made);
    });
  }

  // ---------- SỬA VÉ HOLD ----------

  // Lấy vé đang hold; vé đã bán chỉ xem → 409 TICKET_SOLD, không có → 404.
  private async mustHold(tx: Db, id: number, forSell = false) {
    const t = await tx.ticket.findFirst({ where: { id: BigInt(id), status: { in: ['hold', 'sold'] } } });
    if (!t) throw notFound('Không tìm thấy vé.');
    if (t.status !== 'hold') throw conflict('TICKET_SOLD', 'Vé đã bán chỉ xem, không sửa được.');
    if (!forSell) onlineHoldGuard([t]); // bán (thu tiền tại quầy) vé web chờ thanh toán thì được; sửa / hủy / chuyển thì chặn (R14)
    return t;
  }

  /**
   * Áp nội dung sửa lên vé hold `t` (B4 (b)(d), B30): thông tin chung áp cho mọi vé HOLD cùng nhóm; tiền (giá, cọc) mỗi vé giữ riêng,
   * trừ khi chọn phạm vi giá "cả nhóm chưa bán". `dep.target` = TỔNG cọc mới (null = không đổi cọc, dùng khi bán kèm sửa).
   */
  private async applyEdit(tx: Db, a: Actor, st: Settings, t: TicketRow, f: FormBody, dep: { target: number; method: string } | null, scope: 'one' | 'group', open: Reopen, event: string, log: bigint | null, infoScope: 'one' | 'group' = 'group') {
    const trip = await tx.trip.findUniqueOrThrow({ where: { id: t.trip_id }, select: { vehicle_type_id: true } });
    const mates = t.group_ticket_id == null || infoScope === 'one' ? [] : await tx.ticket.findMany({ where: { group_ticket_id: t.group_ticket_id, status: 'hold', id: { not: t.id } }, orderBy: { id: 'asc' } });
    const ids = [t.id, ...mates.map((m) => m.id)];
    await this.lockTickets(tx, ids);
    const info = await this.cleanInfo(tx, f, st, { phone: t.phone, customer_name: t.customer_name });
    await this.assertRouteOrder(tx, t.trip_id, f.from_station_id, f.to_station_id);
    for (const v of [t, ...mates]) await assertShuttlePhoneLocked(tx, v, { phone: info.phone, phone_extra: info.cols.phone_extra }); // TC-21 c: vé đã có tài xế khóa SĐT chính
    await this.priceGuard(tx, a, st, trip.vehicle_type_id, f, t.unit_price);
    const counts = new Map((await tx.tripSeat.groupBy({ by: ['ticket_id'], where: { ticket_id: { in: ids } }, _count: { _all: true } })).map((r) => [r.ticket_id as bigint, r._count._all]));
    const pays = await tx.ticketPayment.findMany({ where: { ticket_id: { in: ids } }, orderBy: { id: 'asc' } });
    const of = (id: bigint) => pays.filter((p) => p.ticket_id === id);
    const n = counts.get(t.id) ?? 0;
    const zero = f.unit_price === 0 ? blankToNull(f.zero_price_reason) : null;

    // Tiền của chính vé này (B4): tăng cọc = deposit, giảm cọc = refund "Điều chỉnh cọc khi sửa vé", không giảm quá đã thu ròng.
    // "Cọc hiện tại" của vé HOLD = đã thu ròng (vé hold không có dòng payment; cọc đã qua điều chỉnh / chuyển cặp transfer vẫn đúng), không phải SUM(deposit).
    const net = netPaid(of(t.id));
    const cur = net;
    let payId: bigint | null = null;
    let newNet = net;
    if (dep) {
      if (dep.target > f.unit_price * n) throw invalid('VALIDATION_ERROR', `Tiền cọc không được vượt tiền vé (${(f.unit_price * n).toLocaleString('vi-VN')}đ).`);
      if (dep.target > cur) {
        newNet += dep.target - cur;
        if (newNet > f.unit_price * n) throw invalid('VALIDATION_ERROR', 'Tiền cọc vượt tiền vé.');
        payId = (await this.pay(tx, a, t.id, 'deposit', dep.target - cur, dep.method, open)).id;
      } else if (dep.target < cur) {
        const back = Math.min(cur - dep.target, net);
        newNet -= back;
        if (back > 0) payId = (await this.pay(tx, a, t.id, 'refund', back, dep.method, open, ADJUST_DEPOSIT_REASON)).id;
      }
    }
    if (f.unit_price * n < newNet) throw invalid('VALIDATION_ERROR', 'Tiền vé mới nhỏ hơn số đã thu — giảm cọc trước.');
    const priceMates = scope === 'group' ? mates : [];
    for (const m of priceMates) {
      const paid = netPaid(of(m.id));
      if (f.unit_price * (counts.get(m.id) ?? 0) < paid) throw invalid('VALIDATION_ERROR', `Vé ${m.ticket_no} đã thu ${paid.toLocaleString('vi-VN')}đ, vượt tiền vé mới — giảm cọc vé đó hoặc chọn "chỉ vé này".`);
    }

    const agent = await this.agentOf(tx, f.agent_id);
    const agentFor = (c: { agent_id: bigint | null }) => (c.agent_id === agent.agent_id ? {} : agent); // B24: chỉ chụp lại tỷ lệ cho vé đổi đại lý
    const customer_id = await this.customerOf(tx, info.phone, info.name);
    await tx.ticket.update({
      where: { id: t.id },
      data: { ...info.cols, customer_id, unit_price: f.unit_price, is_double_seat: f.is_double_seat, zero_price_reason: zero, ...agentFor(t), updated_at: new Date() },
    });
    await this.snapshot(tx, a, t.id, event, { payment: payId, log });
    for (const m of mates) {
      const next: Record<string, unknown> = { ...info.cols, agent_id: agent.agent_id };
      const same = SHARED.every((k) => String((m as Record<string, unknown>)[k] ?? '') === String(next[k] ?? ''));
      const priced = priceMates.includes(m);
      if (same && !priced) continue;
      await tx.ticket.update({
        where: { id: m.id },
        data: { ...info.cols, customer_id, ...agentFor(m), ...(priced ? { unit_price: f.unit_price, is_double_seat: f.is_double_seat, zero_price_reason: zero } : {}), updated_at: new Date() },
      });
      await this.snapshot(tx, a, m.id, event, { log });
    }
  }

  /** fn_edit_hold_ticket: CHỈ vé hold; phần chung áp cho các vé hold cùng nhóm (B30). */
  async edit(ctx: AuthCtx, id: number, b: EditBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, BOOK_KEYS);
      const t = await this.mustHold(tx, id);
      const { open } = await this.sellableTrip(tx, a, t.trip_id);
      const log = await this.log(tx, a, 'edit', t.id, `Sửa vé ${t.ticket_no}`, { before: { unit_price: t.unit_price, customer_name: t.customer_name, phone: t.phone }, scope: b.price_scope ?? 'one' });
      await this.applyEdit(tx, a, st, t, b, { target: b.deposit_amount, method: b.deposit_method }, b.price_scope ?? 'one', open, 'edit', log, b.info_scope ?? 'group');
      return null;
    });
  }

  // ---------- BÁN VÉ ĐANG HOLD ----------

  /** fn_sell_ticket trên vé hold: bán ít ghế hơn thì TÁCH vé (B21); bán kèm sửa thì sửa trước (B30). Trả vé đã bán. */
  async sell(ctx: AuthCtx, id: number, b: SellBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, SELL_KEYS);
      let t = await this.mustHold(tx, id, true);
      if (t.payment_order_id != null) await lockOnlineOrder(tx, t.payment_order_id);
      const { open } = await this.sellableTrip(tx, a, t.trip_id, true);
      const log = await this.log(tx, a, 'sell', t.id, `Bán vé ${t.ticket_no}`, { seats: b.seat_codes ?? 'all', edit: !!b.edit });
      if (b.edit) {
        await this.applyEdit(tx, a, st, t, b.edit, null, 'one', open, 'edit', log);
        t = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
      }
      await this.lockTickets(tx, [t.id]);
      t = await this.mustHold(tx, id, true); // đọc lại SAU khi khóa: người bán đồng thời đã bán xong thì vé này không còn là vé đặt (409 TICKET_SOLD), không báo thành công giả
      const mine = await tx.tripSeat.findMany({ where: { ticket_id: t.id }, select: { id: true, seat_code: true }, orderBy: { id: 'asc' } });
      const want = b.seat_codes?.length ? seatList(b.seat_codes) : mine.map((s) => s.seat_code);
      const sellSeats = mine.filter((s) => want.includes(s.seat_code));
      if (!sellSeats.length || sellSeats.length !== want.length) throw invalid('VALIDATION_ERROR', 'Chưa chọn ghế của vé để bán.');
      const pays = await tx.ticketPayment.findMany({ where: { ticket_id: t.id }, orderBy: { id: 'asc' } });
      const now = new Date();
      const settled = open && t.reopen_event_id !== open.id ? { settled_reopen_event_id: open.id } : {}; // vé đặt trước, thu tiền trong lần Re-open (B7)

      if (sellSeats.length === mine.length) {
        const rest = t.unit_price * mine.length - netPaid(pays);
        const p = rest > 0 && t.agent_id == null ? await this.pay(tx, a, t.id, 'payment', rest, b.payment_method, open) : null;
        await tx.ticket.update({ where: { id: t.id }, data: { status: 'sold', sold_at: now, sold_by: a.userId, selling_station_id: a.stationId, ...settled, updated_at: now } });
        await settleShuttle(tx, t.id); // vé sold + chặng đón có tài xế → Đã đón (TC-11)
        await this.snapshot(tx, a, t.id, 'sell', { payment: p?.id, log });
        if (t.payment_order_id != null) await settleOnlineOrderAtCounter(tx, t.payment_order_id);
        return this.out(t);
      }

      // B21: tách vé mới cho phần ghế được bán; cọc chia theo tỷ lệ ghế (làm tròn xuống), nhóm chung với vé gốc.
      const head = t.group_ticket_id ?? t.id;
      if (t.group_ticket_id == null) await tx.ticket.update({ where: { id: t.id }, data: { group_ticket_id: t.id } });
      const nt = await tx.ticket.create({
        data: {
          ...omit(t, ['id', 'ticket_no', 'created_at', 'updated_at', 'status', 'sold_at', 'sold_by', 'selling_station_id', 'settled_reopen_event_id', 'transferred_from_ticket_id', 'restored_from_cancellation_id'] as const),
          group_ticket_id: head, ticket_no: await this.ticketNo(tx), status: 'sold', sold_at: now, sold_by: a.userId, selling_station_id: a.stationId, ...settled,
        },
      });
      await this.assign(tx, sellSeats.map((s) => s.id), nt.id, t.id);
      const share = moveShare('hold', pays, sellSeats.length, mine.length);
      const pair = await this.movePair(tx, a, t.id, nt.id, share, open);
      const rest = t.unit_price * sellSeats.length - share;
      const p = rest > 0 && t.agent_id == null ? await this.pay(tx, a, nt.id, 'payment', rest, b.payment_method, open) : null;
      await this.snapshot(tx, a, nt.id, 'split_sell', { payment: p?.id ?? pair?.inn.id, log });
      await this.snapshot(tx, a, t.id, 'split_sell', { payment: pair?.out.id, log });
      return this.out(nt);
    });
  }

  // ---------- ĐẶT THÊM CHO NHÓM ----------

  /** fn_add_to_group (B8): mỗi lần đặt thêm tạo MỘT VÉ hold MỚI, sao chép khách / chặng / giá / đại lý của vé nguồn; vé nguồn nhận group_ticket_id = chính nó. */
  async groupAdd(ctx: AuthCtx, id: number, b: SeatsBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, BOOK_KEYS);
      const src = await tx.ticket.findFirst({ where: { id: BigInt(id), status: { in: ['hold', 'sold'] } } });
      if (!src) throw notFound('Không tìm thấy vé.');
      const { open } = await this.sellableTrip(tx, a, src.trip_id);
      await this.lockTickets(tx, [src.id]);
      const seats = await this.takeEmpty(tx, a, src.trip_id, b.seat_codes);
      const head = src.group_ticket_id ?? src.id;
      if (src.group_ticket_id == null) await tx.ticket.update({ where: { id: src.id }, data: { group_ticket_id: src.id } });
      const nt = await tx.ticket.create({
        data: {
          ...omit(src, ['id', 'ticket_no', 'created_at', 'updated_at', 'status', 'sold_at', 'sold_by', 'selling_station_id', 'booked_by', 'booked_station_id', 'booked_at', 'booked_origin_id', 'sold_origin_id', 'sold_phase', 'reopen_event_id', 'settled_reopen_event_id', 'transferred_from_ticket_id', 'restored_from_cancellation_id', 'channel', 'hold_expires_at', 'pax_order', 'payment_order_id'] as const),
          group_ticket_id: head, ticket_no: await this.ticketNo(tx), status: 'hold', selling_station_id: a.stationId, sold_by: a.userId, booked_station_id: a.stationId, booked_by: a.userId, ...this.phase(open),
        },
      });
      await this.assign(tx, seats.map((s) => s.id), nt.id);
      const log = await this.log(tx, a, 'add_group', nt.id, `Đặt thêm cho nhóm vé ${src.ticket_no}: ${nt.ticket_no} (${seats.map((s) => s.seat_code).join(', ')})`, { source: Number(src.id), seats: seats.map((s) => s.seat_code) });
      await this.snapshot(tx, a, nt.id, 'add_group', { log });
      if (src.group_ticket_id == null) await this.snapshot(tx, a, src.id, 'add_group', { log });
      return this.out(nt);
    });
  }

  // ---------- HỦY GHẾ ----------

  /** fn_cancel_seats (B9): hủy theo từng ghế; hủy hẳn vé trong nhóm thì dồn tiền sang vé còn nợ; số hoàn do nhân viên nhập, không vượt mức có thể hoàn. */
  async cancelSeats(ctx: AuthCtx, tripId: number, b: CancelBody) {
    return this.run(ctx, async (tx, a, st) => {
      const reason = b.reason.trim();
      if (!reason) throw invalid('VALIDATION_ERROR', 'Vui lòng nhập lý do hủy.');
      const { trip, open } = await this.sellableTrip(tx, a, tripId);
      const codes = seatList(b.seat_codes);
      const locked = (await this.lockSeats(tx, trip.id, codes)).filter((s) => s.ticket_id != null && (b.ticket_id == null || s.ticket_id === BigInt(b.ticket_id)));
      const seats = codes.flatMap((c) => locked.filter((s) => s.seat_code === c).slice(0, 1));
      if (seats.length !== codes.length) throw invalid('VALIDATION_ERROR', 'Có ghế không tồn tại hoặc chưa có vé.');
      if (b.ticket_id == null && codes.some((c) => locked.filter((s) => s.seat_code === c).length > 1)) throw invalid('VALIDATION_ERROR', 'Ghế có nhiều vé theo chặng — chọn vé cần hủy.');
      const picked = [...new Set(seats.map((s) => s.ticket_id as bigint))];
      const heads = await tx.ticket.findMany({ where: { id: { in: picked } }, select: { group_ticket_id: true } });
      const groups = [...new Set(heads.map((h) => h.group_ticket_id).filter((g): g is bigint => g != null))];
      const all = await tx.ticket.findMany({ where: { trip_id: trip.id, status: { in: ['hold', 'sold'] }, OR: [{ id: { in: picked } }, { group_ticket_id: { in: groups } }] }, orderBy: { id: 'asc' } });
      await this.lockTickets(tx, all.map((t) => t.id));
      onlineHoldGuard(all); // R14: vé online chờ thanh toán không hủy tay
      // B16: vé ĐÃ ĐẶT cần book/sell; vé ĐÃ BÁN chỉ cần cancel_sold_ticket (kiểm ngay dưới) — cấp riêng quyền này là đủ, không đòi thêm sell_ticket.
      const cancelsSold = all.some((t) => picked.includes(t.id) && t.status === 'sold');
      if (!cancelsSold) this.need(a, st, BOOK_KEYS);
      // Hủy vé ĐÃ BÁN cần khóa riêng cancel_sold_ticket: luôn bắt buộc (không theo cờ ticket_permission_enforced), admin gốc có sẵn.
      if (!a.ctx.isAdmin && cancelsSold && !a.ctx.permissions.includes('cancel_sold_ticket')) {
        throw forbidden('Bạn không có quyền hủy vé đã bán (cần cancel_sold_ticket).');
      }
      // ERD_KetPhoi P1 / dat-ve C13: trong Re-open, hủy / hoàn vé ĐÃ BÁN cần edit_after_departure (assign_depart_reopen chỉ bán thêm vé mới).
      // Luôn bắt buộc (không theo cờ ticket_permission_enforced), như cancel_sold_ticket: sửa vé sau khi xe đã chạy là việc nhạy cảm; admin gốc có sẵn.
      if (trip.manifest && cancelsSold && !a.ctx.isAdmin && !a.ctx.permissions.includes('edit_after_departure')) {
        throw forbidden('Bạn không có quyền sửa / hủy vé đã bán sau khi phơi khởi hành (cần edit_after_departure).');
      }
      const seatRows = await tx.tripSeat.findMany({ where: { ticket_id: { in: all.map((t) => t.id) } }, select: { seat_code: true, ticket_id: true }, orderBy: { id: 'asc' } });
      const pays = await tx.ticketPayment.findMany({ where: { ticket_id: { in: all.map((t) => t.id) } }, orderBy: { id: 'asc' } });
      const planTickets: PlanTicket[] = all.map((t) => ({
        id: Number(t.id), status: t.status as 'hold' | 'sold', group_ticket_id: num(t.group_ticket_id), unit_price: t.unit_price, seatCodes: seatRows.filter((s) => s.ticket_id === t.id).map((s) => s.seat_code),
        paid: netPaid(pays.filter((p) => p.ticket_id === t.id)), created_ms: t.created_at.getTime(),
      }));
      const plan = planCancel(planTickets, new Map(seats.map((s) => [s.seat_code, Number(s.ticket_id)])), codes);
      const refund = b.refund && b.refund.amount > 0 ? b.refund : null;
      if (refund && cancelsSold) this.need(a, st, SELL_KEYS); // hoàn tiền vé ĐÃ BÁN là việc của người bán vé (như trước khi tách cancel_sold_ticket); hủy không hoàn thì không cần
      if (refund && all.some((t) => picked.includes(t.id) && t.agent_id != null)) throw invalid('VALIDATION_ERROR', 'Vé đại lý không có tiền hoàn trong hệ thống.');
      if (refund && refund.amount > plan.refundMax) throw invalid('VALIDATION_ERROR', `Số tiền hoàn tối đa ${plan.refundMax.toLocaleString('vi-VN')}đ.`);

      const log = await this.log(tx, a, 'cancel_seat', picked[0], `Hủy ghế ${codes.join(', ')} phơi ${trip.name}: ${reason}`, {
        trip_id: Number(trip.id), seats: codes, reason, moves: plan.moves, refund: refund?.amount ?? 0,
      });
      const received = new Map<number, bigint>(); // vé nhận cọc → dòng transfer_in
      const sentOut = new Map<number, bigint>();
      for (const mv of plan.moves) {
        const pair = await this.movePair(tx, a, BigInt(mv.from), BigInt(mv.to), mv.amount, open);
        if (pair) {
          received.set(mv.to, pair.inn.id);
          sentOut.set(mv.from, pair.out.id);
        }
      }
      let refundLeft = refund?.amount ?? 0;
      for (const p of plan.tickets) {
        const t = all.find((x) => Number(x.id) === p.ticket.id)!;
        let lastCancel: bigint | null = null;
        for (const code of p.cancelSeats) {
          lastCancel = (await tx.seatCancellation.create({ data: { ticket_id: t.id, trip_id: trip.id, seat_code: code, prev_status: t.status, unit_price: t.unit_price, reason, cancelled_by: a.userId } })).id;
        }
        const r = await tx.tripSeat.updateMany({ where: { trip_id: trip.id, seat_code: { in: p.cancelSeats }, ticket_id: t.id }, data: { ticket_id: null, qr_text: null } });
        if (r.count !== p.cancelSeats.length) throw conflict('SEAT_TAKEN', 'Ghế vừa thay đổi, vui lòng tải lại.');
        await tx.tripSeat.deleteMany({ where: { trip_id: trip.id, seat_code: { in: p.cancelSeats }, ticket_id: null, is_extra: true } }); // dòng phụ nối tuyến hết vé thì bỏ
        const moved = plan.moves.filter((m) => m.from === p.ticket.id).reduce((s, m) => s + m.amount, 0);
        const canRefund = Math.min(refundLeft, Math.max(0, p.ticket.paid - moved - t.unit_price * p.remainSeats));
        // Hoàn tiền vé ĐÃ BÁN = hoàn sau bán, kết ca của người ghi đếm (ERD_KetCa S3); hoàn cọc vé hold thì nhân viên tự gõ vào ô Chi (O1).
        const rp = canRefund > 0 ? await this.pay(tx, a, t.id, 'refund', canRefund, refund!.method, open, reason, t.status === 'sold') : null;
        refundLeft -= canRefund;
        await tx.ticket.update({ where: { id: t.id }, data: p.whole ? { status: 'cancelled', updated_at: new Date() } : { updated_at: new Date() } });
        if (p.whole) await shuttleOnCancelAll(tx, t.id); // khách Rước liền về hàng chờ (TC-7)
        await this.snapshot(tx, a, t.id, 'cancel_seat', { reason, payment: rp?.id ?? sentOut.get(p.ticket.id), cancellation: lastCancel, log });
      }
      for (const [to, payment] of received) {
        await tx.ticket.update({ where: { id: BigInt(to) }, data: { updated_at: new Date() } });
        await this.snapshot(tx, a, BigInt(to), 'cancel_seat', { reason, payment, log });
      }
      return null;
    });
  }

  // ---------- CHUYỂN GHẾ / VÉ ----------

  /** fn_transfer_seats (B10, B27, C8): ghế khác = vé khác; vé mới mã mới; tiền chia theo tỷ lệ ghế; hai chế độ nhóm (cả nhóm / đơn một vé). */
  async transfer(ctx: AuthCtx, fromTripId: number, b: TransferBody) {
    return this.run(ctx, async (tx, a, st) => {
      const from = await this.sellableTrip(tx, a, fromTripId);
      const to = await this.sellableTrip(tx, a, b.to_trip_id);
      let codes = seatList(b.seat_codes);
      const locked0 = (await this.lockSeats(tx, from.trip.id, codes)).filter((s) => s.ticket_id != null && (b.ticket_id == null || s.ticket_id === BigInt(b.ticket_id)));
      const rows0 = codes.flatMap((c) => locked0.filter((s) => s.seat_code === c).slice(0, 1));
      if (rows0.length !== codes.length) throw invalid('VALIDATION_ERROR', 'Có ghế không tồn tại hoặc chưa có vé.');
      if (b.ticket_id == null && codes.some((c) => locked0.filter((s) => s.seat_code === c).length > 1)) throw invalid('VALIDATION_ERROR', 'Ghế có nhiều vé theo chặng — chọn vé cần chuyển.');
      const codeTicket = new Map(rows0.map((s) => [s.seat_code, s.ticket_id as bigint])); // mã ghế nguồn → vé chuyển
      let srcIds = [...new Set(rows0.map((s) => s.ticket_id as bigint))];
      const wholeGroup = b.scope === 'group';
      if (wholeGroup) {
        // Chuyển CẢ NHÓM: mọi ghế của mọi vé còn hiệu lực trong các nhóm của vé đã chọn.
        const g = (await tx.ticket.findMany({ where: { id: { in: srcIds } }, select: { group_ticket_id: true } })).map((t) => t.group_ticket_id).filter((x): x is bigint => x != null);
        const extra = await tx.ticket.findMany({ where: { trip_id: from.trip.id, status: { in: ['hold', 'sold'] }, group_ticket_id: { in: g } }, select: { id: true } });
        srcIds = [...new Set([...srcIds, ...extra.map((e) => e.id)])];
        const all = await tx.tripSeat.findMany({ where: { ticket_id: { in: srcIds } }, select: { seat_code: true, ticket_id: true }, orderBy: { id: 'asc' } });
        for (const x of all) if (!codeTicket.has(x.seat_code)) codeTicket.set(x.seat_code, x.ticket_id as bigint);
        codes = [...new Set([...codes, ...all.map((s) => s.seat_code)])];
        await this.lockSeats(tx, from.trip.id, codes);
      }
      const srcs = await tx.ticket.findMany({ where: { id: { in: srcIds }, status: { in: ['hold', 'sold'] } }, orderBy: { id: 'asc' } });
      await this.lockTickets(tx, srcs.map((t) => t.id));
      onlineHoldGuard(srcs); // R14
      this.need(a, st, srcs.some((t) => t.status === 'sold') ? SELL_KEYS : BOOK_KEYS);
      if (from.trip.manifest && srcs.some((t) => t.status === 'sold')) this.need(a, st, ['edit_after_departure']); // chuyển vé ĐÃ BÁN trong Re-open (C13)
      const endsOf = codes.map((c) => {
        const t = srcs.find((x) => x.id === codeTicket.get(c));
        return { from: num(t?.from_station_id), to: num(t?.to_station_id) };
      });
      for (const e of endsOf) await this.assertRouteOrder(tx, to.trip.id, e.from, e.to);
      const targets = await this.takeEmpty(tx, a, to.trip.id, b.to_seat_codes, endsOf);
      if (targets.length !== codes.length) throw invalid('VALIDATION_ERROR', 'Số ghế đích phải bằng số ghế nguồn.');
      const seatRows = await tx.tripSeat.findMany({ where: { trip_id: from.trip.id, ticket_id: { in: srcs.map((t) => t.id) } }, select: { id: true, seat_code: true, ticket_id: true }, orderBy: { id: 'asc' } });
      const pairOf = new Map(codes.map((c, i) => [c, targets[i]]));
      const sameTrip = from.trip.id === to.trip.id;
      const reason = blankToNull(b.reason);
      const log = await this.log(tx, a, 'transfer', srcs[0].id, `Chuyển ghế ${codes.join(', ')} → phơi ${to.trip.name} (${targets.map((s) => s.seat_code).join(', ')})`, {
        from_trip: Number(from.trip.id), to_trip: Number(to.trip.id), seats: codes, to_seats: targets.map((s) => s.seat_code), scope: b.scope ?? 'ticket', reason,
      });
      // Sang phơi khác: các vé chuyển cùng nhóm cũ lập MỘT nhóm mới cho mỗi nhóm cũ (C8, C27); chọn ghế lẻ cả nhóm (scope 'ticket') cũng giữ nhóm, không bị rớt.
      const newHeads = new Map<string, bigint>();
      const movedPerGroup = new Map<string, number>();
      for (const t of srcs) if (t.group_ticket_id != null && seatRows.some((s) => s.ticket_id === t.id && codes.includes(s.seat_code))) movedPerGroup.set(String(t.group_ticket_id), (movedPerGroup.get(String(t.group_ticket_id)) ?? 0) + 1);
      const made: { src: TicketRow; nt: TicketRow; pair: Awaited<ReturnType<BookingService['movePair']>> }[] = [];
      for (const src of srcs) {
        const mineSeats = seatRows.filter((s) => s.ticket_id === src.id && codes.includes(s.seat_code));
        if (!mineSeats.length) continue;
        const total = seatRows.filter((s) => s.ticket_id === src.id).length;
        const sold = src.status === 'sold';
        const nt: TicketRow = await tx.ticket.create({
          data: {
            ...omit(src, ['id', 'ticket_no', 'created_at', 'updated_at', 'group_ticket_id', 'transferred_from_ticket_id', 'restored_from_cancellation_id', 'hold_expires_at', 'pax_order', 'payment_order_id'] as const),
            ticket_no: await this.ticketNo(tx), transferred_from_ticket_id: src.id, trip_id: to.trip.id,
            // Cùng phơi: vé mới giữ nhóm; khác phơi: ra khỏi nhóm cũ (nhóm không vượt phơi, B27) — chỉ chuyển CẢ NHÓM mới lập nhóm mới.
            group_ticket_id: sameTrip ? src.group_ticket_id : src.group_ticket_id != null ? (newHeads.get(String(src.group_ticket_id)) ?? null) : null,
            // Vé sold giữ người bán / trạm (doanh thu thuộc người thu tiền); vé hold mang người thao tác MỚI NHẤT (B10).
            selling_station_id: sold ? src.selling_station_id : a.stationId, sold_by: sold ? src.sold_by : a.userId, booked_station_id: sold ? src.booked_station_id : a.stationId, booked_by: sold ? src.booked_by : a.userId,
            // Cùng phơi: giữ sold_phase / reopen; khác phơi: tính lại theo phơi đích, settled về NULL.
            ...(sameTrip ? {} : { ...this.phase(to.open), settled_reopen_event_id: null }),
          },
        });
        if (!sameTrip && src.group_ticket_id != null && !newHeads.has(String(src.group_ticket_id)) && (wholeGroup || (movedPerGroup.get(String(src.group_ticket_id)) ?? 0) > 1)) {
          newHeads.set(String(src.group_ticket_id), nt.id);
          await tx.ticket.update({ where: { id: nt.id }, data: { group_ticket_id: nt.id } });
        }
        const pays = await tx.ticketPayment.findMany({ where: { ticket_id: src.id } });
        await tx.tripSeat.updateMany({ where: { id: { in: mineSeats.map((s) => s.id) } }, data: { ticket_id: null, qr_text: null } });
        await tx.tripSeat.deleteMany({ where: { id: { in: mineSeats.map((s) => s.id) }, is_extra: true } });
        await this.assign(tx, mineSeats.map((s) => pairOf.get(s.seat_code)!.id), nt.id);
        const pair = await this.movePair(tx, a, src.id, nt.id, moveShare(src.status as 'hold' | 'sold', pays, mineSeats.length, total), from.open);
        await tx.ticket.update({ where: { id: src.id }, data: mineSeats.length >= total ? { status: 'transferred', updated_at: new Date() } : { updated_at: new Date() } });
        if (mineSeats.length >= total) await shuttleOnTransfer(tx, src.id, nt.id); // chặng + khách Rước liền đi theo vé mới (B28 d)
        made.push({ src, nt, pair });
      }
      for (const m of made) {
        await this.snapshot(tx, a, m.nt.id, 'transfer', { reason, payment: m.pair?.inn.id, log });
        await this.snapshot(tx, a, m.src.id, 'transfer', { reason, payment: m.pair?.out.id, log });
      }
      return null;
    });
  }

  // ---------- ĐẶT LẠI VÉ HỦY ----------

  /** fn_restore_cancelled (B9, quyết định 27; C24 cho cả vé đã bán nếu có cancel_sold_ticket): vé hold MỚI, mã mới, không mang tiền; một dòng hủy đặt lại vô số lần; nhóm chỉ khi cùng phơi. */
  async restore(ctx: AuthCtx, cancellationId: number, b: RestoreBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, BOOK_KEYS);
      const c = await tx.seatCancellation.findUnique({ where: { id: BigInt(cancellationId) } });
      if (!c) throw notFound('Không tìm thấy ghế hủy.');
      // C24: ghế hủy của vé ĐÃ BÁN chỉ người có cancel_sold_ticket (admin gốc luôn có) mới đặt lại được; kết quả vẫn là vé hold MỚI, không mang tiền.
      if (c.prev_status === 'sold' && !ctx.isAdmin && !ctx.permissions.includes('cancel_sold_ticket')) throw forbidden('Bạn không có quyền đặt lại vé đã bán (cần cancel_sold_ticket).');
      if (c.prev_status !== 'hold' && c.prev_status !== 'sold') throw invalid('VALIDATION_ERROR', 'Chỉ đặt lại được vé của ghế ĐÃ ĐẶT hoặc ĐÃ BÁN.');
      // Khóa dòng hủy để hai người không đặt lại cùng lúc; mỗi dòng chỉ đặt lại MỘT lần (UNIQUE tickets_restored_from_cancellation_uq là chốt cuối).
      await tx.$queryRaw`SELECT id FROM seat_cancellations WHERE id = ${c.id} FOR UPDATE`;
      if (await tx.ticket.findFirst({ where: { restored_from_cancellation_id: c.id }, select: { id: true } })) throw conflict('ALREADY_RESTORED', 'Ghế hủy này đã được đặt lại, không đặt lại lần nữa.');
      const { trip, open } = await this.sellableTrip(tx, a, b.to_trip_id);
      const src = await tx.ticket.findUniqueOrThrow({ where: { id: c.ticket_id } });
      const [seat] = await this.takeEmpty(tx, a, trip.id, [b.to_seat_code]);
      let group: bigint | null = null;
      if (trip.id === src.trip_id) {
        if (src.status === 'hold' || src.status === 'sold') {
          await this.lockTickets(tx, [src.id]);
          group = src.group_ticket_id ?? src.id;
          if (src.group_ticket_id == null) await tx.ticket.update({ where: { id: src.id }, data: { group_ticket_id: src.id } });
        } else if (src.group_ticket_id != null && (await tx.ticket.count({ where: { trip_id: trip.id, group_ticket_id: src.group_ticket_id, status: { in: ['hold', 'sold'] } } })) > 0) group = src.group_ticket_id;
      }
      const nt = await tx.ticket.create({
        data: {
          ...omit(src, ['id', 'ticket_no', 'created_at', 'updated_at', 'status', 'sold_at', 'sold_by', 'selling_station_id', 'booked_by', 'booked_station_id', 'booked_at', 'booked_origin_id', 'sold_origin_id', 'sold_phase', 'reopen_event_id', 'settled_reopen_event_id', 'transferred_from_ticket_id', 'restored_from_cancellation_id', 'channel', 'hold_expires_at', 'group_ticket_id', 'pax_order', 'payment_order_id'] as const),
          trip_id: trip.id, unit_price: c.unit_price, group_ticket_id: group, ticket_no: await this.ticketNo(tx), status: 'hold', restored_from_cancellation_id: c.id,
          selling_station_id: a.stationId, sold_by: a.userId, booked_station_id: a.stationId, booked_by: a.userId, ...this.phase(open),
        },
      });
      await this.assign(tx, [seat.id], nt.id);
      const log = await this.log(tx, a, 'restore', nt.id, `Đặt lại ghế hủy ${c.seat_code} (vé ${src.ticket_no}) → ${nt.ticket_no} ghế ${seat.seat_code}`, { cancellation_id: cancellationId, to_trip: Number(trip.id) });
      await this.snapshot(tx, a, nt.id, 'restore', { log, cancellation: c.id });
      return this.out(nt);
    });
  }

  // ---------- GHẾ PHỤ ----------

  // ---------- QUÉT QR LÊN XE (B36) ----------

  /** Đọc QR → dòng ghế đang giữ đúng vé đó (khóa dòng); lỗi rõ ràng nếu QR giả, vé hủy / ghế đã đổi chủ, phơi hủy. */
  private async seatOfQr(tx: Db, qrText: string) {
    const q = parseQr(qrText);
    if (!q) throw invalid('INVALID_QR', 'Mã QR không hợp lệ hoặc không phải vé của nhà xe.');
    const t = await tx.ticket.findFirst({ where: { ticket_no: String(q.ticketNo) }, include: { trip: true } });
    if (!t) throw notFound('Không tìm thấy vé của mã QR này.');
    const [seat] = await tx.$queryRaw<{ id: bigint; boarded_at: Date | null }[]>`
      SELECT id, boarded_at FROM trip_seats WHERE trip_id = ${t.trip_id} AND seat_code = ${String(q.seat)} AND ticket_id = ${t.id} FOR UPDATE`;
    if (!seat || t.status === 'cancelled') throw conflict('SEAT_NOT_HELD', 'Vé đã hủy hoặc ghế đã đổi chủ — QR này không còn dùng được.');
    if (t.trip.status === 'cancelled') throw conflict('TRIP_CANCELLED', 'Phơi đã hủy.');
    return { t, seat, seatCode: String(q.seat) };
  }

  /** POST /booking/boarding/scan: tài xế / phụ xe của phơi (hoặc admin gốc, có khóa scan_boarding) quét xác nhận khách lên xe. Quét lặp → 409 ALREADY_BOARDED. */
  async scanBoarding(ctx: AuthCtx, b: QrBody) {
    return this.run(ctx, async (tx, a) => {
      if (!ctx.isAdmin && !ctx.permissions.includes('scan_boarding')) throw forbidden('Bạn không có quyền quét QR lên xe (cần scan_boarding).');
      const { t, seat, seatCode } = await this.seatOfQr(tx, b.qr_text);
      if (!ctx.isAdmin) {
        const me = ctx.employeeId == null ? null : BigInt(ctx.employeeId);
        if (me == null || (t.trip.driver_id !== me && t.trip.helper_id !== me)) throw forbidden('Chỉ tài xế hoặc phụ xe của phơi này mới quét được vé.');
      }
      if (seat.boarded_at) throw conflict('ALREADY_BOARDED', `Ghế ${seatCode} đã quét lên xe lúc ${seat.boarded_at.toISOString()}.`);
      const now = new Date();
      await tx.tripSeat.update({ where: { id: seat.id }, data: { boarded_at: now, boarded_by: a.userId } });
      await this.log(tx, a, 'boarding_scan', t.id, `Quét lên xe: vé ${t.ticket_no} ghế ${seatCode}`, { trip_id: Number(t.trip_id), seat: seatCode });
      return { ticket_id: Number(t.id), ticket_no: t.ticket_no, trip_id: Number(t.trip_id), seat_code: seatCode, customer_name: t.customer_name, ...tripOfQr(t.trip), boarded_at: now.toISOString() };
    });
  }

  /** POST /booking/trips/:id/boarding (C18): nhân viên bán vé (sell_ticket) xác nhận khách đã lên xe khi không quét được QR. Chỉ vé sold; đã lên xe thì bỏ qua. */
  async confirmBoarding(ctx: AuthCtx, tripId: number, b: BoardingBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, SELL_KEYS);
      const trip = await tx.trip.findFirst({ where: { id: BigInt(tripId), is_template: false }, select: { id: true, status: true } });
      if (!trip) throw notFound('Không tìm thấy phơi xe.');
      if (trip.status === 'cancelled') throw conflict('TRIP_CANCELLED', 'Phơi đã hủy.');
      const now = new Date();
      let done = 0;
      for (const it of b.items) {
        const [seat] = await tx.$queryRaw<{ id: bigint; boarded_at: Date | null }[]>`
          SELECT s.id, s.boarded_at FROM trip_seats s JOIN tickets t ON t.id = s.ticket_id
          WHERE s.trip_id = ${trip.id} AND s.seat_code = ${it.seat_code} AND s.ticket_id = ${BigInt(it.ticket_id)} AND t.status = 'sold' FOR UPDATE OF s`;
        if (!seat) throw invalid('VALIDATION_ERROR', `Ghế ${it.seat_code} không có vé đã bán (vé ${it.ticket_id}).`);
        if (seat.boarded_at) continue;
        await tx.tripSeat.update({ where: { id: seat.id }, data: { boarded_at: now, boarded_by: a.userId, boarded_manual: true } });
        await this.log(tx, a, 'boarding_manual', BigInt(it.ticket_id), `Xác nhận lên xe (thủ công): ghế ${it.seat_code}`, { trip_id: tripId, seat: it.seat_code });
        done++;
      }
      return { confirmed: done };
    });
  }

  /** POST /booking/boarding/undo: hoàn tác "đã lên xe" (khóa undo_boarding). */
  async undoBoarding(ctx: AuthCtx, b: QrBody) {
    return this.run(ctx, async (tx, a) => {
      if (!ctx.isAdmin && !ctx.permissions.includes('undo_boarding')) throw forbidden('Bạn không có quyền hoàn tác lên xe (cần undo_boarding).');
      const { t, seat, seatCode } = await this.seatOfQr(tx, b.qr_text);
      if (!seat.boarded_at) throw conflict('NOT_BOARDED', `Ghế ${seatCode} chưa quét lên xe.`);
      await tx.tripSeat.update({ where: { id: seat.id }, data: { boarded_at: null, boarded_by: null, boarded_manual: false } });
      await this.log(tx, a, 'boarding_undo', t.id, `Hoàn tác lên xe: vé ${t.ticket_no} ghế ${seatCode}`, { trip_id: Number(t.trip_id), seat: seatCode });
      return { ticket_id: Number(t.id), ticket_no: t.ticket_no, trip_id: Number(t.trip_id), seat_code: seatCode, customer_name: t.customer_name, ...tripOfQr(t.trip), boarded_at: null };
    });
  }


  /** fn_add_sub_seat (B35, C19): quyền như đặt vé thường; mã S(max + 1), giá mặc định 280000. */
  async addSubSeat(ctx: AuthCtx, tripId: number) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, BOOK_KEYS);
      const { trip } = await this.sellableTrip(tx, a, tripId);
      await tx.$queryRaw`SELECT id FROM trips WHERE id = ${trip.id} FOR UPDATE`;
      const subs = await tx.tripSeat.findMany({ where: { trip_id: trip.id, floor_type: 'sub' }, select: { seat_code: true } });
      const code = `S${Math.max(0, ...subs.map((s) => Number(s.seat_code.slice(1)))) + 1}`;
      await tx.tripSeat.create({ data: { trip_id: trip.id, seat_code: code, floor_type: 'sub', price: DEFAULT_SUB_SEAT_PRICE } });
      await tx.activityLog.create({
        data: { category: 'admin', event_type: 'add_sub_seat', entity: 'trip', entity_id: String(trip.id), summary: `Thêm ghế phụ ${code} phơi ${trip.name}`, user_id: a.userId, username: a.ctx.username, session_id: a.ctx.sessionId, ip: a.ctx.ip, user_agent: a.ctx.userAgent },
      });
      return { seat_code: code };
    });
  }

  // ---------- ĐỌC ----------

  // Tên hiển thị của danh sách user_id (tên nhân viên, rồi tên hiển thị, rồi tên đăng nhập).
  private async names(db: Db, ids: string[]) {
    const uniq = [...new Set(ids)];
    const rows = uniq.length ? await db.user.findMany({ where: { user_id: { in: uniq } }, select: { user_id: true, username: true, display_name: true, employee: { select: { full_name: true } } } }) : [];
    return new Map(rows.map((u) => [u.user_id, u.employee?.full_name ?? u.display_name ?? u.username]));
  }

  /** Mã nhân viên (employees.employee_code) của các user_id; admin gốc không có nhân viên → không có mã. */
  private async codes(db: Db, ids: string[]) {
    const uniq = [...new Set(ids)];
    const rows = uniq.length ? await db.$queryRaw<{ user_id: string; employee_code: string }[]>`SELECT u.user_id::text AS user_id, e.employee_code FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.user_id = ANY(${uniq}::uuid[])` : [];
    return new Map(rows.map((r) => [r.user_id, r.employee_code]));
  }

  // Danh sách phơi thật theo điều kiện kèm hướng, tuyến, loại xe, biển số, tài xế, phụ xe, số ghế và trạng thái đặt / bán được.
  private async tripRows(ctx: AuthCtx, where: Prisma.TripWhereInput) {
    const trips = await this.db.trip.findMany({ where: { ...where, is_template: false }, include: { manifest: { select: { status: true, frozen_at: true } } }, orderBy: [{ trip_date: 'asc' }, { departure_time: 'asc' }, { id: 'asc' }] });
    const ids = trips.map((t) => t.id);
    const uniq = (v: (bigint | null)[]) => [...new Set(v.filter((x): x is bigint => x != null))];
    const [dirs, routes, types, vehicles, emps, opens, total, booked, pick] = await Promise.all([
      this.db.direction.findMany({ where: { id: { in: uniq(trips.map((t) => t.direction_id)) } }, select: { id: true, label: true, sort_order: true } }),
      this.db.route.findMany({ where: { id: { in: uniq(trips.map((t) => t.route_id)) } }, select: { id: true, label: true, sort_order: true } }),
      this.db.vehicleType.findMany({ where: { id: { in: uniq(trips.map((t) => t.vehicle_type_id)) } }, select: { id: true, name: true } }),
      this.db.vehicle.findMany({ where: { id: { in: uniq(trips.map((t) => t.vehicle_id)) } }, select: { id: true, plate: true } }),
      this.db.employee.findMany({ where: { id: { in: uniq([...trips.map((t) => t.driver_id), ...trips.map((t) => t.helper_id)]) } }, select: { id: true, full_name: true } }),
      this.db.tripReopenEvent.findMany({ where: { trip_id: { in: ids }, status: 'OPEN' }, select: { trip_id: true } }),
      this.db.tripSeat.groupBy({ by: ['trip_id'], where: { trip_id: { in: ids }, is_hidden: false, floor_type: { not: 'extra' } }, _count: { _all: true } }),
      ids.length ? this.db.$queryRaw<{ trip_id: bigint; n: number }[]>`SELECT trip_id, count(DISTINCT seat_code)::int AS n FROM trip_seats WHERE trip_id = ANY(${ids}::bigint[]) AND ticket_id IS NOT NULL GROUP BY trip_id` : Promise.resolve([]),
      this.db.tripPickupStation.findMany({ where: { trip_id: { in: ids } }, orderBy: [{ seq: 'asc' }, { station_id: 'asc' }], select: { trip_id: true, station_id: true } }),
    ]);
    const pickOf = new Map<bigint, number[]>();
    for (const p of pick) pickOf.set(p.trip_id, [...(pickOf.get(p.trip_id) ?? []), Number(p.station_id)]);
    const dir = new Map(dirs.map((r) => [r.id, r.label])), rou = new Map(routes.map((r) => [r.id, r.label])), typ = new Map(types.map((r) => [r.id, r.name]));
    const veh = new Map(vehicles.map((r) => [r.id, r.plate])), emp = new Map(emps.map((r) => [r.id, r.full_name]));
    const dirSort = new Map(dirs.map((r) => [r.id, r.sort_order])), rouSort = new Map(routes.map((r) => [r.id, r.sort_order])); // thứ tự như trang Admin (sort_order)
    const reopen = new Set(opens.map((o) => o.trip_id));
    const tot = new Map(total.map((r) => [r.trip_id, r._count._all])), bk = new Map(booked.map((r) => [r.trip_id, r.n]));
    const rows = trips.map((t) => ({
      id: Number(t.id), code: tripCode(Number(t.id)), name: t.name, depart_date: ymd(t.trip_date), depart_time: hms(t.departure_time), direction_id: Number(t.direction_id), direction_label: dir.get(t.direction_id) ?? null, direction_sort: dirSort.get(t.direction_id) ?? 0,
      route_sort: (t.route_id == null ? null : rouSort.get(t.route_id)) ?? 0, route_id: num(t.route_id) ?? 0, route_label: (t.route_id == null ? null : rou.get(t.route_id)) ?? null, vehicle_type_id: Number(t.vehicle_type_id), vehicle_type_name: typ.get(t.vehicle_type_id) ?? null,
      vehicle_id: num(t.vehicle_id), driver_id: num(t.driver_id), helper_id: num(t.helper_id),
      plate: (t.vehicle_id == null ? null : veh.get(t.vehicle_id)) ?? null, driver_name: (t.driver_id == null ? null : emp.get(t.driver_id)) ?? null, helper_name: (t.helper_id == null ? null : emp.get(t.helper_id)) ?? null,
      status: tripStatus(t.status, t.manifest?.status ?? null),
      sell_locked: tripLockError({ tripStatus: t.status === 'cancelled' ? 'cancelled' : 'open', hasManifest: !!t.manifest, hasOpenReopen: reopen.has(t.id), frozen: !!t.manifest?.frozen_at }) != null,
      seat_total: tot.get(t.id) ?? 0, seat_booked: bk.get(t.id) ?? 0,
      // Trạm khách LÊN được = trạm đi + trạm nhận thêm; XUỐNG được = trạm nhận thêm + trạm đến (theo thứ tự đi).
      from_station_id: Number(t.from_station_id), to_station_id: Number(t.to_station_id),
      // LUẬT TRẠM (15/11/2026, BACKEND_TODO C15): mọi trạm trên lộ trình đều lên / xuống được, đi đúng chiều: lên = lộ trình trừ trạm cuối, xuống = lộ trình trừ trạm đầu.
      route_station_ids: [Number(t.from_station_id), ...(pickOf.get(t.id) ?? []), Number(t.to_station_id)],
      board_station_ids: [Number(t.from_station_id), ...(pickOf.get(t.id) ?? [])], alight_station_ids: [...(pickOf.get(t.id) ?? []), Number(t.to_station_id)],
    }));
    // Danh sách phơi (Zone 1): phơi đã khởi hành / đã hủy / quá giờ chạy 2 tiếng mà chưa khởi hành xuống CUỐI; trong mỗi nhóm theo ngày, giờ chạy, id (giống frontend sortTripsForList).
    const now = Date.now();
    const sunk = new Map(rows.map((r) => [r.id, tripSinks({ id: r.id, date: r.depart_date, time: r.depart_time, status: r.status }, now)]));
    return rows.sort((a, b) => Number(sunk.get(a.id)) - Number(sunk.get(b.id)) || a.depart_date.localeCompare(b.depart_date) || a.depart_time.localeCompare(b.depart_time) || a.id - b.id);
  }

  /** Phơi thật của một ngày, kể cả đã hủy / đã khởi hành (mặc định hôm nay). */
  async listTrips(ctx: AuthCtx, q: DateQuery) {
    await this.readGate(ctx);
    const d = parseDate(q.date ?? today());
    if (!d) throw invalid('INVALID_DATE', 'Ngày không hợp lệ (dd/mm/yyyy).');
    const rows = await this.tripRows(ctx, { trip_date: d });
    // Bộ lọc nâng cao: điểm trung chuyển đi và đến phải thuộc hai trạm khác nhau (trạm đi ≠ trạm đến).
    if (q.pickup_stop_id != null && q.dropoff_stop_id != null) {
      const stops = await this.db.stopStation.findMany({ where: { id: { in: [BigInt(q.pickup_stop_id), BigInt(q.dropoff_stop_id)] } }, select: { id: true, station_id: true } });
      const st = (id: number) => stops.find((x) => x.id === BigInt(id))?.station_id;
      if (q.pickup_stop_id === q.dropoff_stop_id || (st(q.pickup_stop_id) != null && st(q.pickup_stop_id) === st(q.dropoff_stop_id))) throw invalid('VALIDATION_ERROR', 'Trung chuyển đi và Trung chuyển đến phải thuộc hai trạm khác nhau.');
    }
    if (q.pickup_stop_id == null && q.dropoff_stop_id == null) return rows;
    // Vé khớp điểm dừng, giới hạn theo phạm vi trạm của người gọi (như Lịch sử, B16).
    const scope = await this.scope(ctx);
    const hit = await this.db.ticket.findMany({
      where: {
        trip_id: { in: rows.map((t) => BigInt(t.id)) }, status: { in: ['hold', 'sold'] },
        ...(q.pickup_stop_id == null ? {} : { pickup_stop_id: BigInt(q.pickup_stop_id) }),
        ...(q.dropoff_stop_id == null ? {} : { dropoff_stop_id: BigInt(q.dropoff_stop_id) }),
        ...(scope ? { OR: [{ booked_station_id: { in: scope } }, { selling_station_id: { in: scope } }] } : {}),
      },
      select: { trip_id: true }, distinct: ['trip_id'],
    });
    const keep = new Set(hit.map((x) => Number(x.trip_id)));
    return rows.filter((t) => keep.has(t.id));
  }

  // Sơ đồ ghế một phơi cho màn Đặt vé: ghế (kèm vé giữ), các vé hold / sold với số tiền và tài xế trung chuyển (shuttle_drivers), ghế đã hủy, gợi ý trạm và bảng giá.
  /**
   * Giữ ghế tạm 5 phút khi đang chọn ghế (realtime): thêm / gia hạn các ghế `seat_codes` cho người này (gọi lại = gia hạn).
   * Ghế đã có vé → 409 SEAT_TAKEN; ghế người khác đang giữ chưa hết hạn → 409 SEAT_HELD. Hết hạn xử lý lúc đọc, không cần job dọn.
   */
  async holdSeats(ctx: AuthCtx, id: number, b: SeatsBody) {
    const codes = seatList(b.seat_codes);
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, BOOK_KEYS);
      const tid = BigInt(id);
      const { trip } = await this.sellableTrip(tx, a, id);
      const rows = new Map((await this.lockSeats(tx, trip.id, codes)).map((s) => [s.seat_code, s]));
      for (const c of codes) {
        const s = rows.get(c);
        if (!s || s.is_hidden || s.floor_type === 'extra') throw invalid('VALIDATION_ERROR', `Ghế ${c} không tồn tại.`);
        if (s.ticket_id != null) throw conflict('SEAT_TAKEN', `Ghế ${c} vừa có người đặt — chọn ghế khác.`);
      }
      // Nhân viên giữ CẢ ghế: khách online đang chọn tạm ghế đó (bất kỳ chặng) thì từ chối (C32).
      const [guestHold] = await tx.$queryRaw<{ seat_code: string }[]>`
        SELECT seat_code FROM seat_holds WHERE trip_id = ${tid} AND seat_code = ANY(${codes}::text[]) AND holder_type = 'guest' AND expires_at > now() LIMIT 1`;
      if (guestHold) throw conflict('SEAT_HELD', `Ghế ${guestHold.seat_code} đang được Khách online chọn — chọn ghế khác.`);
      const got = await tx.$queryRaw<{ seat_code: string; expires_at: Date }[]>`
        INSERT INTO seat_holds (trip_id, seat_code, holder_type, user_id, user_name, expires_at)
        SELECT ${tid}::bigint, c, 'staff', ${a.userId}::uuid, ${ctx.username}, now() + make_interval(secs => ${HOLD_SECS}::int) FROM unnest(${codes}::text[]) c
        ON CONFLICT (trip_id, seat_code) WHERE holder_type = 'staff' DO UPDATE SET user_id = EXCLUDED.user_id, user_name = EXCLUDED.user_name, expires_at = EXCLUDED.expires_at
          WHERE seat_holds.user_id = EXCLUDED.user_id OR seat_holds.expires_at <= now()
        RETURNING seat_code, expires_at`;
      if (got.length !== codes.length) {
        const mine = new Set(got.map((g) => g.seat_code));
        const miss = codes.find((c) => !mine.has(c))!;
        const [by] = await tx.$queryRaw<{ user_name: string }[]>`SELECT user_name FROM seat_holds WHERE trip_id = ${tid} AND seat_code = ${miss} AND holder_type = 'staff'`;
        throw conflict('SEAT_HELD', `Ghế ${miss} đang được ${by?.user_name ?? 'người khác'} chọn — chọn ghế khác.`);
      }
      return { seat_codes: codes, expires_at: iso(got[0].expires_at) };
    });
  }

  /** Nhả ghế đang giữ của chính người này: `seat_codes` bỏ trống = nhả hết ghế đang giữ trên phơi. Không đụng ghế người khác giữ. */
  async releaseSeats(ctx: AuthCtx, id: number, b: ReleaseBody) {
    const codes = b.seat_codes ? seatList(b.seat_codes) : null;
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, BOOK_KEYS);
      const released = await tx.$executeRaw`
        DELETE FROM seat_holds WHERE trip_id = ${BigInt(id)} AND user_id = ${a.userId}::uuid AND (${codes}::text[] IS NULL OR seat_code = ANY(${codes}::text[]))`;
      return { released };
    });
  }

  /** Lưu thứ tự sắp tay hành khách: mảng = mọi vé hold / sold của phơi; vé không có trong mảng → null; id lạ → 422. */
  async setPaxOrder(ctx: AuthCtx, id: number, b: PaxOrderBody) {
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, [...BOOK_KEYS, ...SELL_KEYS]);
      const live = await tx.ticket.findMany({ where: { trip_id: BigInt(id), status: { in: ['hold', 'sold'] } }, select: { id: true } });
      const ids = [...new Set(b.ticket_ids)];
      const known = new Set(live.map((t) => Number(t.id)));
      if (ids.some((x) => !known.has(x))) throw invalid('VALIDATION_ERROR', 'Có vé không thuộc phơi này.');
      await tx.ticket.updateMany({ where: { trip_id: BigInt(id), status: { in: ['hold', 'sold'] } }, data: { pax_order: null } });
      for (const [i, tid] of ids.entries()) await tx.ticket.update({ where: { id: BigInt(tid) }, data: { pax_order: i + 1 } });
      return null;
    });
  }

  /** Ghi lý do in lại vé đã bán: mỗi vé sold có ghế trong `seat_codes` một dòng; mỗi vé in lại tối đa MAX_REPRINTS lần. */
  async logReprints(ctx: AuthCtx, id: number, b: ReprintBody) {
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do in lại vé.');
    const vis = await visibleStationIds(this.db, ctx);
    return this.run(ctx, async (tx, a, st) => {
      this.need(a, st, [...BOOK_KEYS, ...SELL_KEYS, 'view_tickets']);
      const trip = await tx.trip.findFirst({ where: { id: BigInt(id), is_template: false }, select: { id: true } });
      if (!trip) throw notFound('Không tìm thấy phơi xe.');
      const codes = seatList(b.seat_codes);
      const seats = await tx.tripSeat.findMany({ where: { trip_id: trip.id, seat_code: { in: codes }, ticket_id: { not: null } }, select: { seat_code: true, ticket_id: true }, orderBy: { id: 'asc' } });
      const by = new Map<bigint, string[]>();
      for (const s of seats) by.set(s.ticket_id as bigint, [...(by.get(s.ticket_id as bigint) ?? []), s.seat_code]);
      const sold = await tx.ticket.findMany({ where: { id: { in: [...by.keys()] }, status: 'sold' }, orderBy: { id: 'asc' } });
      if (vis && sold.some((t) => !vis.has(Number(t.booked_station_id)) && !vis.has(Number(t.selling_station_id)))) throw forbidden('Vé thuộc trạm bạn không xem được.');
      for (const t of sold) {
        const used = await tx.ticketReprint.count({ where: { ticket_id: t.id } });
        if (used >= MAX_REPRINTS) throw invalid('REPRINT_LIMIT', `Vé ${t.ticket_no} đã in lại ${MAX_REPRINTS} lần, không in lại thêm được.`);
      }
      const batch_id = randomUUID(); // C22: một lần gọi = một lần in; seat-map.reprints[].batch_id để frontend gom đúng
      for (const t of sold) {
        const mine = by.get(t.id) ?? [];
        await tx.ticketReprint.create({ data: { ticket_id: t.id, trip_id: trip.id, seat_codes: mine, reason, printed_by: a.userId, printed_station_id: a.stationId, batch_id } });
        const log = await this.log(tx, a, 'ticket_reprint', t.id, `In lại vé ${t.ticket_no} (${mine.join(', ')}): ${reason}`, { trip_id: Number(trip.id), seats: mine, reason });
        await this.snapshot(tx, a, t.id, 'reprint', { reason, log, reprintSeats: mine });
      }
      return null;
    });
  }

  async seatMap(ctx: AuthCtx, id: number) {
    await this.readGate(ctx);
    const [trip] = await this.tripRows(ctx, { id: BigInt(id) });
    if (!trip) throw notFound('Không tìm thấy phơi xe.');
    const t = await this.db.trip.findUniqueOrThrow({ where: { id: BigInt(id) } });
    const type = await this.db.vehicleType.findUnique({ where: { id: t.vehicle_type_id }, select: { default_layout_id: true, layout: { select: { cols_per_row: true } } } });
    const layout = type?.default_layout_id == null ? [] : await this.db.layoutSeat.findMany({ where: { layout_id: type.default_layout_id } });
    const lay = new Map(layout.map((s) => [s.seat_code, s]));
    const seatRows = await this.db.tripSeat.findMany({ where: { trip_id: t.id }, orderBy: { id: 'asc' } });
    const tickets = await this.db.ticket.findMany({ where: { trip_id: t.id, status: { in: ['hold', 'sold'] } }, orderBy: { id: 'asc' } });
    // Nối tuyến (C13): mỗi ghế (dòng gốc) kèm MỌI vé trên ghế đó theo chặng [from_seq, to_seq) trên route_stops; null = cả tuyến. ticket_id = vé đầu tiên (tương thích).
    const stopSeq = await this.stopsOf(this.db, t.id);
    const qrTrip = { route: trip.route_label ?? t.name, date: t.trip_date, time: t.departure_time, plate: trip.plate ?? null };
    const boarders = await this.names(this.db, seatRows.flatMap((r) => (r.boarded_by ? [r.boarded_by] : [])));
    const tkById = new Map(tickets.map((x) => [x.id, x]));
    const onSeat = (code: string) =>
      seatRows
        .filter((r) => r.seat_code === code && r.ticket_id != null && tkById.has(r.ticket_id))
        .map((r) => {
          const k = tkById.get(r.ticket_id as bigint)!;
          const g = segOf(stopSeq, num(k.from_station_id), num(k.to_station_id));
          return {
            ticket_id: Number(k.id), from_seq: g?.from ?? null, to_seq: g?.to ?? null,
            // QR tính lại mỗi lần đọc từ dữ liệu hiện tại (biển số / giờ phơi đổi thì tờ in lại luôn đúng); qr_text lưu trong DB là bản chụp lúc vé đổi.
            qr_text: qrOf(k, r.seat_code, qrTrip), boarded_at: iso(r.boarded_at), boarded_by_name: r.boarded_by ? (boarders.get(r.boarded_by) ?? '') : null, boarded_manual: r.boarded_manual,
          };
        })
        .sort((x, y) => (x.from_seq ?? 0) - (y.from_seq ?? 0) || x.ticket_id - y.ticket_id);
    const seats = seatRows
      .filter((s) => !s.is_extra)
      .map((s, i) => {
        const tk = onSeat(s.seat_code);
        return {
          seat_code: s.seat_code, label: lay.get(s.seat_code)?.label ?? '', floor_type: s.floor_type, is_hidden: s.is_hidden, sort_order: lay.get(s.seat_code)?.sort_order ?? 1000 + i, price: s.price,
          ticket_id: tk[0]?.ticket_id ?? null, qr_text: tk[0]?.qr_text ?? null, boarded_at: tk[0]?.boarded_at ?? null, boarded_by_name: tk[0]?.boarded_by_name ?? null, boarded_manual: tk[0]?.boarded_manual ?? false, tickets: tk,
        };
      });
    const order = new Map(seats.map((s) => [s.seat_code, s.sort_order]));
    const tids = tickets.map((x) => x.id);
    const totals = tids.length
      ? await this.db.$queryRaw<{ ticket_id: bigint; total_amount: number; deposit_amount: number; paid_amount: number; remaining_amount: number }[]>`
          SELECT ticket_id, total_amount, deposit_amount, paid_amount, remaining_amount FROM v_ticket WHERE ticket_id = ANY(${tids}::bigint[])`
      : [];
    const deps = await this.db.ticketPayment.findMany({ where: { ticket_id: { in: tids }, kind: 'deposit' }, orderBy: { id: 'asc' }, select: { ticket_id: true, method: true } });
    const names = await this.names(this.db, tickets.flatMap((x) => [x.booked_by, x.sold_by]));
    const tcodes = await this.codes(this.db, tickets.flatMap((x) => [x.booked_by, x.sold_by]));
    const tot = new Map(totals.map((r) => [r.ticket_id, r]));
    // A5: số dòng lịch sử của vé, tính cả các vé trước nó trong chuỗi (chuyển / đặt lại từ ghế hủy), như GET /booking/tickets/:id/timeline.
    const hist = tids.length
      ? await this.db.$queryRaw<{ root: bigint; n: number }[]>`
          WITH RECURSIVE ch(root, cur, depth) AS (
            SELECT id, id, 0 FROM tickets WHERE id = ANY(${tids}::bigint[])
            UNION ALL
            SELECT ch.root, COALESCE(t.transferred_from_ticket_id, c.ticket_id), ch.depth + 1
            FROM ch JOIN tickets t ON t.id = ch.cur LEFT JOIN seat_cancellations c ON c.id = t.restored_from_cancellation_id
            WHERE ch.depth < 50 AND COALESCE(t.transferred_from_ticket_id, c.ticket_id) IS NOT NULL)
          SELECT ch.root, count(h.id)::int AS n FROM ch JOIN ticket_history h ON h.ticket_id = ch.cur GROUP BY ch.root`
      : [];
    const histN = new Map(hist.map((r) => [r.root, r.n]));
    const depMethod = new Map(deps.map((d) => [d.ticket_id, d.method])); // dòng cọc gần nhất ghi đè
    const mine = new Map<bigint, string[]>();
    for (const s of seatRows) if (s.ticket_id != null) mine.set(s.ticket_id, [...(mine.get(s.ticket_id) ?? []), s.seat_code]);
    // TC-21 c / TC-16 a: danh sách dẫn xuất tài xế trung chuyển của vé (chặng có driver_id), form Sửa vé khóa SĐT chính và hộp hủy / chuyển cảnh báo.
    const shuttle = tids.length ? await this.db.shuttleAssignment.findMany({ where: { ticket_id: { in: tids }, driver_id: { not: null } }, orderBy: { id: 'asc' } }) : [];
    const drivers = new Map((await this.db.employee.findMany({ where: { id: { in: shuttle.map((s) => s.driver_id as bigint) } }, select: { id: true, full_name: true, phone_number: true } })).map((e) => [e.id, e]));
    // C17: chặng trung chuyển nào đã in vé (ticket_printed_at) — tag TC trên sơ đồ ghế đổi màu.
    const printed = tids.length ? await this.db.shuttleAssignment.findMany({ where: { ticket_id: { in: tids }, ticket_printed_at: { not: null } }, select: { ticket_id: true, leg: true } }) : [];
    const ticketRows = tickets.map((x) => {
      const v = tot.get(x.id);
      return {
        shuttle_printed_legs: ['pickup', 'dropoff'].filter((l) => printed.some((p) => p.ticket_id === x.id && p.leg === l)),
        ticket_id: Number(x.id), ticket_no: x.ticket_no, status: x.status, channel: x.channel, payment_order_id: num(x.payment_order_id), hold_expires_at: iso(x.hold_expires_at), online_pending: x.channel === 'online' && x.status === 'hold' && x.hold_expires_at != null && x.hold_expires_at.getTime() > Date.now(), group_ticket_id: num(x.group_ticket_id), customer_name: x.customer_name, phone: x.phone, phone_extra: x.phone_extra, guest_type: x.guest_type,
        first_stop: x.first_stop, last_stop: x.last_stop, from_station_id: num(x.from_station_id), to_station_id: num(x.to_station_id), pickup_stop_id: num(x.pickup_stop_id), dropoff_stop_id: num(x.dropoff_stop_id), pickup_address: x.pickup_address, dropoff_address: x.dropoff_address,
        has_luggage: x.has_luggage, luggage_note: x.luggage_note, note: x.note, unit_price: x.unit_price, is_double_seat: x.is_double_seat, zero_price_reason: x.zero_price_reason, agent_id: num(x.agent_id), agent_name: x.agent_name,
        seat_codes: (mine.get(x.id) ?? []).sort((p, q) => (order.get(p) ?? 0) - (order.get(q) ?? 0)),
        // Vé hold: "Cọc" hiển thị = đã thu ròng (đúng sau điều chỉnh cọc / chia cọc bằng cặp transfer); vé sold: SUM(deposit) của v_ticket (B1).
        deposit_amount: x.status === 'hold' ? Math.max(0, v?.paid_amount ?? 0) : (v?.deposit_amount ?? 0), deposit_method: depMethod.get(x.id) ?? null,
        paid_amount: v?.paid_amount ?? 0, total_amount: v?.total_amount ?? 0, remaining_amount: v?.remaining_amount ?? 0, booked_by_name: names.get(x.booked_by) ?? '', booked_by_code: tcodes.get(x.booked_by) ?? '', sold_by_name: x.status === 'sold' ? (names.get(x.sold_by) ?? '') : '', sold_by_code: x.status === 'sold' ? (tcodes.get(x.sold_by) ?? '') : '',
        history_count: histN.get(x.id) ?? 0, pax_order: x.pax_order, created_at: iso(x.created_at), updated_at: iso(x.updated_at),
        shuttle_drivers: shuttle.filter((s) => s.ticket_id === x.id).map((s) => ({ leg: s.leg, driver_name: drivers.get(s.driver_id as bigint)?.full_name ?? '', driver_phone: drivers.get(s.driver_id as bigint)?.phone_number ?? '', done: s.status === 'done' })),
      };
    });

    // Mọi dòng hủy của phơi đều giữ trong danh sách Ghế hủy (đặt lại không làm mất dòng; mỗi dòng đặt lại MỘT lần, restored_ticket_no ≠ null = đã đặt lại).
    const cancels = await this.db.seatCancellation.findMany({ where: { trip_id: t.id }, orderBy: { id: 'asc' }, include: { ticket: true } });
    const refunds = cancels.length
      ? await this.db.$queryRaw<{ cancellation_id: bigint; amount: number }[]>`
          SELECT h.cancellation_id, p.amount FROM ticket_history h JOIN ticket_payments p ON p.id = h.payment_id
          WHERE h.cancellation_id = ANY(${cancels.map((c) => c.id)}::bigint[]) AND p.kind = 'refund'`
      : [];
    const refundOf = new Map(refunds.map((r) => [r.cancellation_id, r.amount]));
    const cnames = await this.names(this.db, cancels.map((c) => c.cancelled_by));
    const cids = cancels.map((c) => c.id);
    // Mã nhân viên người hủy + mã vé MỚI đã đặt lại từ dòng hủy (mỗi dòng chỉ đặt lại MỘT lần).
    const codes = cancels.length ? await this.db.$queryRaw<{ user_id: string; employee_code: string | null }[]>`SELECT u.user_id::text AS user_id, e.employee_code FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.user_id = ANY(${[...new Set(cancels.map((c) => c.cancelled_by))]}::uuid[])` : [];
    const codeOf = new Map(codes.map((x) => [x.user_id, x.employee_code ?? '']));
    const restored = cids.length ? await this.db.ticket.findMany({ where: { restored_from_cancellation_id: { in: cids } }, select: { restored_from_cancellation_id: true, ticket_no: true }, orderBy: { id: 'asc' } }) : [];
    const restoredOf = new Map(restored.map((x) => [x.restored_from_cancellation_id, x.ticket_no]));
    const cancellations = cancels.map((c) => ({
      cancellation_id: Number(c.id), ticket_id: Number(c.ticket_id), ticket_no: c.ticket.ticket_no, seat_code: c.seat_code, prev_status: c.prev_status, unit_price: c.unit_price, reason: c.reason, cancelled_at: iso(c.cancelled_at),
      cancelled_by_name: cnames.get(c.cancelled_by) ?? '', cancelled_by_code: codeOf.get(c.cancelled_by) ?? '', restored_ticket_no: restoredOf.get(c.id) ?? null, customer_name: c.ticket.customer_name, phone: c.ticket.phone, first_stop: c.ticket.first_stop, last_stop: c.ticket.last_stop, guest_type: c.ticket.guest_type, pickup_address: c.ticket.pickup_address, dropoff_address: c.ticket.dropoff_address, note: c.ticket.note, refund_amount: refundOf.get(c.id) ?? 0,
    }));

    // Gợi ý trạm đi / đến: trạm của tuyến + trạm đi / đến / nhận thêm của phơi. Trạm ĐẾN gồm cả trạm đến lẫn trạm có thể nhận (route_pickup_stations + trip_pickup_stations), như trạm đi.
    const route = t.route_id == null ? null : await this.db.route.findUnique({ where: { id: t.route_id }, include: { from: true, to: true, pickup: true } });
    const pickups = await this.db.tripPickupStation.findMany({ where: { trip_id: t.id }, orderBy: [{ seq: 'asc' }, { station_id: 'asc' }] });
    // C15 LUẬT TRẠM: lên = lộ trình trừ trạm cuối, xuống = lộ trình trừ trạm đầu (mọi trạm trên lộ trình đều lên / xuống được, đúng chiều).
    const stopIds = [t.from_station_id, ...pickups.map((p) => p.station_id), t.to_station_id];
    const fromIds = [...new Set(stopIds.slice(0, -1))];
    const toIds = [...new Set(stopIds.slice(1))];
    const stations = new Map((await this.db.station.findMany({ where: { id: { in: [...fromIds, ...toIds] }, is_system: false }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    const pick = (ids: bigint[]) => ids.filter((x) => stations.has(x)).map((x) => ({ id: Number(x), name: stations.get(x)! }));
    // Lộ trình đã sắp thứ tự đi: trạm đi → trạm nhận thêm (seq) → trạm đến. Trạm hệ thống (is_system) không có tên → vẫn lấy tên từ bảng stations.
    const stopNames = new Map((await this.db.station.findMany({ where: { id: { in: stopIds } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const route_stops = stopIds.map((sid, i) => ({ station_id: Number(sid), name: stopNames.get(sid) ?? '', kind: i === 0 ? 'start' : i === stopIds.length - 1 ? 'end' : 'pickup' }));
    const fares = await this.db.stationPrice.findMany({ where: { vehicle_type_id: t.vehicle_type_id, from_station_id: { in: fromIds }, to_station_id: { in: toIds } } });
    const holdRows = await this.db.$queryRaw<{ seat_code: string; user_id: string | null; user_name: string; expires_at: Date; holder_type: string; from_station_id: bigint | null; to_station_id: bigint | null }[]>`
      SELECT seat_code, user_id::text AS user_id, user_name, expires_at, holder_type, from_station_id, to_station_id FROM seat_holds WHERE trip_id = ${t.id} AND expires_at > now() ORDER BY seat_code, id`;
    // `online` = khách đang chọn tạm theo chặng (from/to); nhân viên giữ cả ghế (from/to = null).
    const holds = holdRows.map((h) => ({ seat_code: h.seat_code, mine: h.user_id != null && h.user_id === ctx.userId, by_name: h.user_name, expires_at: iso(h.expires_at), online: h.holder_type === 'guest', from_station_id: num(h.from_station_id), to_station_id: num(h.to_station_id) }));
    // Danh sách In lại vé của phơi, mới nhất trước (thông tin khách lấy từ vé lúc in).
    const rps = await this.db.ticketReprint.findMany({ where: { trip_id: t.id }, orderBy: { id: 'desc' }, include: { ticket: true } });
    const rpNames = await this.names(this.db, rps.map((r) => r.printed_by));
    const rpCodes = rps.length ? await this.db.$queryRaw<{ user_id: string; employee_code: string | null }[]>`SELECT u.user_id::text AS user_id, e.employee_code FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.user_id = ANY(${[...new Set(rps.map((r) => r.printed_by))]}::uuid[])` : [];
    const rpCodeOf = new Map(rpCodes.map((x) => [x.user_id, x.employee_code ?? '']));
    // FE đọc batch_id là SỐ hoặc null: đổi UUID của một lần in thành id nhỏ nhất trong lần in đó (ổn định, chung cho mọi dòng cùng lần in).
    const batchNo = new Map<string, number>();
    for (const r of rps) if (r.batch_id) batchNo.set(r.batch_id, Math.min(batchNo.get(r.batch_id) ?? Infinity, Number(r.id)));
    const reprints = rps.map((r) => ({
      reprint_id: Number(r.id), batch_id: r.batch_id ? (batchNo.get(r.batch_id) as number) : null, ticket_id: Number(r.ticket_id), ticket_no: r.ticket.ticket_no, seat_codes: r.seat_codes, reason: r.reason, printed_at: iso(r.printed_at), printed_by_name: rpNames.get(r.printed_by) ?? '', printed_by_code: rpCodeOf.get(r.printed_by) ?? '',
      customer_name: r.ticket.customer_name, phone: r.ticket.phone, first_stop: r.ticket.first_stop, last_stop: r.ticket.last_stop,
    }));
    return {
      trip, holds, reprints, cols_per_row: type?.layout?.cols_per_row === 3 ? 3 : 2, seats, tickets: ticketRows, cancellations, from_stations: pick(fromIds), to_stations: pick(toIds), route_stops,
      fares: fares.map((f) => ({ from_station_id: Number(f.from_station_id), to_station_id: Number(f.to_station_id), price: f.price, double_seat_price: f.double_seat_price })),
    };
  }

  // Danh sách đại lý đang hoạt động (cho ô chọn đại lý).
  async agents(ctx: AuthCtx) {
    await this.readGate(ctx);
    return (await this.db.agent.findMany({ where: { active: true }, orderBy: { code: 'asc' } })).map((g) => ({ id: Number(g.id), code: g.code, name: g.name, commission_rate: Number(g.commission_rate) }));
  }
  /** Điểm dừng ĐANG HOẠT ĐỘNG của các trạm thật: nguồn gợi ý ô Địa điểm rước / Trung chuyển đến (ERD_DatVe C29). */
  async stopStations(ctx: AuthCtx) {
    await this.readGate(ctx);
    const rows = await this.db.stopStation.findMany({ where: { active: true, station: { is_system: false, active: true } }, orderBy: [{ station_id: 'asc' }, { sort_order: 'asc' }, { id: 'asc' }], select: { id: true, station_id: true, name: true } });
    return rows.map((x) => ({ stop_station_id: Number(x.id), station_id: Number(x.station_id), name: x.name }));
  }
  /** Mọi trạm thật đang hoạt động (ô Trạm đi / đến của Đặt lại vé), sắp theo tỉnh rồi sort_order. */
  async stations(ctx: AuthCtx) {
    await this.readGate(ctx);
    const rows = await this.db.station.findMany({ where: { is_system: false, active: true }, orderBy: [{ region_id: 'asc' }, { sort_order: 'asc' }, { id: 'asc' }], select: { id: true, name: true } });
    return rows.map((x) => ({ id: Number(x.id), name: x.name }));
  }

  /**
   * Lịch sử giai đoạn của một vé (v_ticket_timeline, B33) NỐI cả các vé trước nó: transferred_from_ticket_id (chuyển ghế / phơi) và
   * restored_from_cancellation_id → seat_cancellation.ticket_id (đặt lại vé hủy). Sắp acted_at tăng dần. Cần khóa view_ticket_history (C24).
   */
  async timeline(ctx: AuthCtx, id: number) {
    const st = await this.settings(this.db);
    if (st.enforced && !ctx.isAdmin && !ctx.permissions.includes('view_ticket_history')) throw forbidden('Bạn không có quyền xem lịch sử vé (cần view_ticket_history).');
    const scope = await this.scope(ctx);
    const chain: bigint[] = [];
    for (let cur: bigint | null = BigInt(id); cur != null && !chain.includes(cur) && chain.length < 50; ) {
      const t: { transferred_from_ticket_id: bigint | null; restored_from_cancellation_id: bigint | null; booked_station_id: bigint; selling_station_id: bigint } | null = await this.db.ticket.findUnique({ where: { id: cur }, select: { transferred_from_ticket_id: true, restored_from_cancellation_id: true, booked_station_id: true, selling_station_id: true } });
      if (!t) { if (chain.length === 0) throw notFound('Không tìm thấy vé.'); break; }
      if (chain.length === 0 && scope && !scope.includes(t.booked_station_id) && !scope.includes(t.selling_station_id)) throw forbidden('Bạn không xem được vé của trạm này.');
      chain.push(cur);
      cur = t.transferred_from_ticket_id ?? (t.restored_from_cancellation_id == null ? null : ((await this.db.seatCancellation.findUnique({ where: { id: t.restored_from_cancellation_id }, select: { ticket_id: true } }))?.ticket_id ?? null));
    }
    const rows = await this.db.$queryRaw<Record<string, unknown>[]>`
      SELECT h.id::int AS history_id, h.ticket_id::int AS ticket_id, h.ticket_no, h.version_no, h.event_type, h.status, h.reason, h.changed_fields, h.seat_codes, h.total_amount, h.paid_amount,
             p.amount AS payment_amount, p.method AS payment_method, h.customer_name, h.phone, h.trip_route_name AS trip_name,
             to_char(h.trip_depart_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS depart_date, to_char(h.trip_depart_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'HH24:MI') AS depart_time,
             COALESCE(ae.full_name, au.display_name, au.username::text) AS acted_by_name, (SELECT s.name FROM stations s WHERE s.id = h.acted_station_id) AS acted_station_name,
             h.acted_at, h.from_station_id::int AS from_station_id, h.to_station_id::int AS to_station_id
      FROM ticket_history h JOIN users au ON au.user_id = h.acted_by LEFT JOIN employees ae ON ae.id = au.employee_id LEFT JOIN ticket_payments p ON p.id = h.payment_id
      WHERE h.ticket_id = ANY(${chain}::bigint[]) ORDER BY h.acted_at, h.id`;
    return rows.map((v) => ({ ...v, seat_codes: String(v.seat_codes ?? '').split(',').filter(Boolean), changed_fields: String(v.changed_fields ?? '') }));
  }

  // Cài đặt công khai cho form đặt vé (bắt buộc SĐT / tên, có kiểm quyền không).
  async publicSettings(ctx: AuthCtx) {
    await this.readGate(ctx);
    const s = await this.settings(this.db);
    return { require_phone: s.requirePhone, require_name: s.requireName };
  }

  /**
   * Gợi ý tự điền khi nhập SĐT ở form đặt vé: khách quá khứ (vé hold / sold / đã hủy) có SĐT chính chứa chuỗi gõ (>= 3 số).
   * Mỗi SĐT một dòng = lần đặt GẦN NHẤT (tên, trạm đi / đến, loại khách), tối đa 8 dòng, mới nhất trước.
   */
  async customerSuggest(ctx: AuthCtx, q: SearchQuery) {
    await this.readGate(ctx);
    const digits = String(q.q ?? '').replace(/\D/g, '');
    if (digits.length < 3) return [];
    return this.db.$queryRaw<{ phone: string; customer_name: string | null; from_station_id: number | null; to_station_id: number | null; first_stop: string; last_stop: string; guest_type: string }[]>`
      SELECT phone, customer_name, from_station_id::int AS from_station_id, to_station_id::int AS to_station_id, first_stop, last_stop, guest_type FROM (
        SELECT DISTINCT ON (t.phone) t.phone, t.customer_name, t.from_station_id, t.to_station_id, t.first_stop, t.last_stop, t.guest_type, t.created_at
        FROM tickets t WHERE t.phone LIKE ${'%' + digits + '%'} ORDER BY t.phone, t.created_at DESC, t.id DESC) x
      ORDER BY created_at DESC LIMIT 8`;
  }

  /** Ô tra cứu: tối đa 20 vé hold / sold khớp SĐT (kể cả phone_extra), mã vé, tên không dấu (B14, B17). */
  async search(ctx: AuthCtx, q: SearchQuery) {
    await this.readGate(ctx);
    const kw = fold(q.q).trim();
    if (kw.length < 2) return [];
    const like = `%${kw.replace(/[\\%_]/g, '\\$&')}%`;
    // C21: tối đa 20 NHÓM (không phải 20 vé): vé cùng nhóm, cùng phơi, trạng thái, khách / chặng / điểm đón trả / ghi chú / baga / đại lý gộp một dòng (vé đầu = ticket_id nhỏ nhất,
    // seat_codes cộng, ticket_nos[] đủ mã vé); vé không thuộc nhóm là dòng riêng. Một nhóm trúng tìm kiếm thì hiện đủ các vé của nhóm khớp (cùng khách nên cùng khớp).
    const hits = await this.db.$queryRaw<{ ticket_id: number; group_ticket_id: number | null; ticket_no: string; ticket_nos: string[]; trip_id: number; trip_name: string; depart_date: string; depart_time: string; customer_name: string | null; phone: string | null; seat_codes: string[]; status: string }[]>`
      WITH g AS (
        SELECT CASE WHEN t.group_ticket_id IS NULL THEN 't' || t.id::text
                    ELSE md5(ROW(t.group_ticket_id, t.trip_id, t.status, t.customer_name, t.phone, t.phone_extra, t.guest_type, t.first_stop, t.last_stop, t.from_station_id, t.to_station_id, t.pickup_address, t.dropoff_address, t.note, t.has_luggage, t.luggage_note, t.agent_id, t.pickup_stop_id, t.dropoff_stop_id)::text) END AS gk,
               array_agg(t.id ORDER BY t.id) AS ids, array_agg(t.ticket_no ORDER BY t.id) AS ticket_nos, max(t.updated_at) AS updated_at
        FROM tickets t
        WHERE t.status IN ('hold', 'sold') AND (
          lower(t.ticket_no) LIKE ${like} OR lower(unaccent(COALESCE(t.customer_name, ''))) LIKE ${like}
          OR COALESCE(t.phone, '') LIKE ${like} OR array_to_string(t.phone_extra, ',') LIKE ${like})
        GROUP BY 1 ORDER BY max(t.updated_at) DESC, min(t.id) DESC LIMIT 20
      )
      SELECT t.id::int AS ticket_id, t.group_ticket_id::int AS group_ticket_id, t.ticket_no, g.ticket_nos, tr.id::int AS trip_id, tr.name AS trip_name, to_char(tr.trip_date, 'YYYY-MM-DD') AS depart_date, to_char(tr.departure_time, 'HH24:MI:SS') AS depart_time,
             t.customer_name, t.phone, t.status,
             COALESCE((SELECT array_agg(s.seat_code ORDER BY s.id) FROM trip_seats s WHERE s.ticket_id = ANY(g.ids)), '{}') AS seat_codes
      FROM g JOIN tickets t ON t.id = g.ids[1] JOIN trips tr ON tr.id = t.trip_id
      ORDER BY g.updated_at DESC, t.id DESC`;
    return hits.map((h) => ({ ...h, seat_codes: [...h.seat_codes].sort(seatNatural) }));
  }

  // ----- LỊCH SỬ (B33, B34): giới hạn theo trạm của người xem, KHÔNG áp is_self -----

  // Tập trạm người gọi xem được (null = mọi trạm).
  private async scope(ctx: AuthCtx): Promise<bigint[] | null> {
    const v = await visibleStationIds(this.db, ctx);
    return v == null ? null : [...v].map(BigInt);
  }
  // Dựng điều kiện lọc lịch sử vé từ query + phạm vi trạm (SQL tham số hóa, không nối chuỗi).
  private histFilters(h: HistoryQuery, scope: bigint[] | null, a: { booked: string; selling: string; staffBook: string; staffSell: string | null; when: string; text: [string, string, string, string] }) {
    const w: Prisma.Sql[] = [];
    const raw = (s: string) => Prisma.raw(s);
    if (scope) w.push(Prisma.sql`(${raw(a.booked)} = ANY(${scope}::bigint[]) OR ${raw(a.selling)} = ANY(${scope}::bigint[]))`);
    if (h.station_id) {
      const sid = Number(h.station_id);
      if (!Number.isInteger(sid)) throw invalid('VALIDATION_ERROR', 'Trạm không hợp lệ.');
      if (scope && !scope.includes(BigInt(sid))) throw forbidden('Bạn không xem được lịch sử của trạm này.');
      w.push(Prisma.sql`(${raw(a.booked)} = ${BigInt(sid)} OR ${raw(a.selling)} = ${BigInt(sid)})`);
    }
    const kw = fold(h.q).trim();
    if (kw) {
      const like = `%${kw.replace(/[\\%_]/g, '\\$&')}%`;
      const [tn, name, phone, extra] = a.text;
      w.push(Prisma.sql`(lower(${raw(tn)}) LIKE ${like} OR lower(unaccent(COALESCE(${raw(name)}, ''))) LIKE ${like} OR COALESCE(${raw(phone)}, '') LIKE ${like} OR array_to_string(${raw(extra)}, ',') LIKE ${like})`);
    }
    const local = Prisma.sql`((${raw(a.when)}) AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
    if (h.date) {
      if (!parseDate(h.date)) throw invalid('INVALID_DATE', 'Ngày không hợp lệ (dd/mm/yyyy).');
      w.push(Prisma.sql`${local}::date = ${h.date}::date`);
    }
    if (h.direction_id) w.push(Prisma.sql`t.direction_id = ${BigInt(Number(h.direction_id) || 0)}`);
    if (h.route_id) w.push(Prisma.sql`t.route_id = ${BigInt(Number(h.route_id) || 0)}`);
    if (h.hour) {
      const [lo, hi] = h.hour === 'morning' ? [0, 12] : h.hour === 'afternoon' ? [12, 18] : [18, 24];
      w.push(Prisma.sql`(EXTRACT(HOUR FROM ${local}) >= ${lo} AND EXTRACT(HOUR FROM ${local}) < ${hi})`);
    }
    if (h.staff_id) {
      if (!UUID.test(h.staff_id)) throw invalid('VALIDATION_ERROR', 'Nhân viên không hợp lệ.');
      w.push(a.staffSell ? Prisma.sql`(${raw(a.staffBook)} = ${h.staff_id}::uuid OR ${raw(a.staffSell)} = ${h.staff_id}::uuid)` : Prisma.sql`${raw(a.staffBook)} = ${h.staff_id}::uuid`);
    }
    return w.length ? Prisma.sql`WHERE ${Prisma.join(w, ' AND ')}` : Prisma.empty;
  }
  // Chuẩn hóa page / page_size của lịch sử (giới hạn kích thước trang).
  private paging(h: HistoryQuery) {
    const size = Math.min(100, Math.max(1, Number(h.page_size) || 15));
    return { size, offset: (Math.max(1, Number(h.page) || 1) - 1) * size };
  }

  /** v_customer_history: bản chụp CUỐI của vé hold / sold, 1 dòng / NHÓM vé (C21; vé đứng riêng = 1 dòng), acted_at giảm dần. */
  async history(ctx: AuthCtx, h: HistoryQuery) {
    const scope = await this.scope(ctx);
    const where = this.histFilters(h, scope, {
      booked: 'h.booked_station_id', selling: 'h.selling_station_id', staffBook: 'h.booked_by', staffSell: "CASE WHEN h.status = 'sold' THEN h.sold_by END", when: 'h.trip_depart_at',
      text: ['h.ticket_no', 'h.customer_name', 'h.phone', 'h.phone_extra'],
    });
    const { size, offset } = this.paging(h);
    // C21: phân trang và đếm total theo NHÓM. Các vé cùng nhóm (group_ticket_id), cùng phơi, cùng trạng thái, cùng khách / chặng / điểm đón trả / ghi chú / baga / đại lý gộp thành MỘT dòng
    // (vé đầu = ticket_id nhỏ nhất, seat_codes + seat_count + total_amount cộng, ticket_nos[] đủ mã vé); vé không thuộc nhóm hoặc khác thông tin là dòng riêng. Nhóm không bao giờ bị cắt giữa hai trang.
    const from = Prisma.sql`FROM v_customer_history h JOIN trips t ON t.id = h.trip_id JOIN tickets tk ON tk.id = h.ticket_id`;
    const gk = Prisma.sql`CASE WHEN tk.group_ticket_id IS NULL THEN 't' || h.ticket_id::text ELSE md5(ROW(tk.group_ticket_id, h.trip_id, h.status, tk.customer_name, tk.phone, tk.phone_extra, tk.guest_type, tk.first_stop, tk.last_stop, tk.from_station_id, tk.to_station_id, tk.pickup_address, tk.dropoff_address, tk.note, tk.has_luggage, tk.luggage_note, tk.agent_id, tk.pickup_stop_id, tk.dropoff_stop_id)::text) END`;
    const [items, total] = await Promise.all([
      this.db.$queryRaw<Record<string, unknown>[]>`
        WITH g AS (
          SELECT ${gk} AS gk, min(h.ticket_id) AS head_id, max(h.acted_at) AS acted_at, sum(h.seat_count)::int AS seat_count, sum(h.sub_seat_count)::int AS sub_seat_count, sum(h.total_amount)::int AS total_amount,
                 array_agg(h.ticket_no ORDER BY h.ticket_id) AS ticket_nos, string_agg(h.seat_codes, ',' ORDER BY h.ticket_id) AS seat_codes
          ${from} ${where} GROUP BY 1 ORDER BY max(h.acted_at) DESC, min(h.ticket_id) DESC LIMIT ${size} OFFSET ${offset}
        )
        SELECT g.head_id::int AS ticket_id, tk.group_ticket_id::int AS group_ticket_id, h.ticket_no, g.ticket_nos, h.status, h.customer_name, h.phone, h.phone_extra, h.guest_type, h.first_stop, h.last_stop, h.pickup_address, h.dropoff_address, h.note, h.zero_price_reason,
               tk.from_station_id::int AS from_station_id, tk.to_station_id::int AS to_station_id, tk.has_luggage, tk.luggage_note, tk.agent_id::int AS agent_id, tk.pickup_stop_id::int AS pickup_stop_id, tk.dropoff_stop_id::int AS dropoff_stop_id,
               g.seat_codes, g.seat_count, g.sub_seat_count, g.total_amount, g.acted_at,
               t.id::int AS trip_id, t.name AS trip_name, r.label AS route_label, to_char(t.trip_date, 'YYYY-MM-DD') AS depart_date, to_char(t.departure_time, 'HH24:MI:SS') AS depart_time,
               v.plate, vt.name AS vehicle_type_name, dr.full_name AS driver_name, hp.full_name AS helper_name,
               COALESCE(be.full_name, bu.display_name, bu.username::text) AS booked_by_name, be.employee_code AS booked_by_code, bs.name AS booked_station_name,
               CASE WHEN h.status = 'sold' THEN COALESCE(se.full_name, su.display_name, su.username::text) END AS sold_by_name, CASE WHEN h.status = 'sold' THEN se.employee_code END AS sold_by_code
        FROM g JOIN v_customer_history h ON h.ticket_id = g.head_id JOIN trips t ON t.id = h.trip_id JOIN tickets tk ON tk.id = h.ticket_id
        LEFT JOIN routes r ON r.id = t.route_id LEFT JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN vehicle_types vt ON vt.id = t.vehicle_type_id
        LEFT JOIN employees dr ON dr.id = t.driver_id LEFT JOIN employees hp ON hp.id = t.helper_id
        JOIN users bu ON bu.user_id = h.booked_by LEFT JOIN employees be ON be.id = bu.employee_id JOIN stations bs ON bs.id = h.booked_station_id
        JOIN users su ON su.user_id = h.sold_by LEFT JOIN employees se ON se.id = su.employee_id
        ORDER BY g.acted_at DESC, g.head_id DESC`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM (SELECT 1 ${from} ${where} GROUP BY ${gk}) x`,
    ]);
    return {
      items: items.map((r) => ({ ...r, seat_codes: String(r.seat_codes ?? '').split(',').filter(Boolean).sort(seatNatural) })), // nhóm gộp nhiều vé: xếp ghế A1, A2, A10
      total: total[0]?.n ?? 0,
    };
  }

  /** Nút "Ghế hủy" của tab Lịch sử: seat_cancellation của MỌI phơi, cùng giới hạn trạm (qua vé gốc); bộ lọc nhân viên khớp người hủy. */
  async historyCancellations(ctx: AuthCtx, h: HistoryQuery) {
    const scope = await this.scope(ctx);
    const where = this.histFilters(h, scope, {
      booked: 'tk.booked_station_id', selling: 'tk.selling_station_id', staffBook: 'c.cancelled_by', staffSell: null, when: "(t.trip_date + t.departure_time) AT TIME ZONE 'Asia/Ho_Chi_Minh'",
      text: ['tk.ticket_no', 'tk.customer_name', 'tk.phone', 'tk.phone_extra'],
    });
    const { size, offset } = this.paging(h);
    const from = Prisma.sql`FROM seat_cancellations c JOIN tickets tk ON tk.id = c.ticket_id JOIN trips t ON t.id = c.trip_id`;
    // kind: sold / hold theo trạng thái vé lúc bị hủy (prev_status), để tách "hủy vé đã bán" khỏi "hủy vé đã đặt".
    const whereK = h.kind ? Prisma.sql`${where} ${where.sql.trim() ? Prisma.sql`AND` : Prisma.sql`WHERE`} c.prev_status = ${h.kind}` : where;
    const [items, total] = await Promise.all([
      this.db.$queryRaw<Record<string, unknown>[]>`
        SELECT c.id::int AS cancellation_id, c.seat_code, c.unit_price, c.reason, c.cancelled_at, c.prev_status,
               COALESCE((SELECT sum(p.amount) FROM ticket_history h JOIN ticket_payments p ON p.id = h.payment_id WHERE h.cancellation_id = c.id AND p.kind = 'refund'), 0)::int AS refund_amount, COALESCE(ce.full_name, cu.display_name, cu.username::text) AS cancelled_by_name, ce.employee_code AS cancelled_by_code,
               tk.ticket_no, tk.customer_name, tk.phone, tk.guest_type, tk.first_stop, tk.last_stop, tk.pickup_address, tk.dropoff_address,
               t.id::int AS trip_id, t.name AS trip_name, r.label AS route_label, to_char(t.trip_date, 'YYYY-MM-DD') AS depart_date, to_char(t.departure_time, 'HH24:MI:SS') AS depart_time
        ${from} LEFT JOIN routes r ON r.id = t.route_id JOIN users cu ON cu.user_id = c.cancelled_by LEFT JOIN employees ce ON ce.id = cu.employee_id
        ${whereK} ORDER BY c.cancelled_at DESC, c.id DESC LIMIT ${size} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${from} ${whereK}`,
    ]);
    return { items, total: total[0]?.n ?? 0 };
  }

  /** Danh sách chọn của bộ lọc, đã giới hạn theo trạm người xem. */
  async historyFilters(ctx: AuthCtx) {
    const scope = await this.scope(ctx);
    const sc = scope ? Prisma.sql`WHERE (h.booked_station_id = ANY(${scope}::bigint[]) OR h.selling_station_id = ANY(${scope}::bigint[]))` : Prisma.empty;
    const [directions, routes, staff, stations] = await Promise.all([
      this.db.direction.findMany({ where: { active: true }, orderBy: { sort_order: 'asc' }, select: { id: true, label: true } }),
      this.db.route.findMany({ where: { active: true }, orderBy: { sort_order: 'asc' }, select: { id: true, label: true, direction_id: true } }),
      this.db.$queryRaw<{ id: string; code: string | null; name: string }[]>`
        SELECT DISTINCT u.user_id::text AS id, e.employee_code AS code, COALESCE(e.full_name, u.display_name, u.username::text) AS name
        FROM v_customer_history h JOIN users u ON u.user_id IN (h.booked_by, CASE WHEN h.status = 'sold' THEN h.sold_by END) LEFT JOIN employees e ON e.id = u.employee_id ${sc} ORDER BY name`,
      this.db.station.findMany({ where: { is_system: false, active: true, ...(scope ? { id: { in: scope } } : {}) }, orderBy: [{ region_id: 'asc' }, { sort_order: 'asc' }], select: { id: true, name: true } }),
    ]);
    return {
      directions: directions.map((d) => ({ id: Number(d.id), label: d.label })),
      routes: routes.map((r) => ({ id: Number(r.id), label: r.label, direction_id: Number(r.direction_id) })),
      staff: staff.map((s) => ({ id: s.id, code: s.code ?? '', name: s.name })),
      stations: stations.map((s) => ({ id: Number(s.id), name: s.name })),
    };
  }
}

// ---------- Controller ----------

const id = () => new IdPipe(MAX_ID);

/**
 * Quyền do service kiểm theo cờ ticket_permission_enforced (B16, B26) nên controller chỉ cần đăng nhập (@AnyStaff).
 * Tab Lịch sử: mọi nhân viên đã đăng nhập và có trạm xem được, giới hạn theo trạm (B34).
 */
@Controller('booking')
@AnyStaff()
@UseInterceptors(NotifyChangeInterceptor)
export class BookingController {
  constructor(private readonly booking: BookingService) {}

  // GET /booking/trips?date= — phơi theo ngày.
  // GET /booking/history/filters — dữ liệu cho bộ lọc lịch sử.
  // GET /booking/trips/:id/seat-map — sơ đồ ghế + vé của một phơi.
  // GET /booking/history/cancellations — lịch sử ghế đã hủy.
  // GET /booking/agents — đại lý.
  // GET /booking/history — lịch sử vé (phân trang, lọc).
  // GET /booking/settings — cài đặt đặt vé công khai.
  // GET /booking/search?q= — tìm vé theo khách / SĐT.
  @Get('trips') trips(@Auth() ctx: AuthCtx, @Query() q: DateQuery) { return this.booking.listTrips(ctx, q); }
  @Get('trips/:id/seat-map') seatMap(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.booking.seatMap(ctx, i); }
  @Get('agents') agents(@Auth() ctx: AuthCtx) { return this.booking.agents(ctx); }
  @Get('stop-stations') stopStations(@Auth() ctx: AuthCtx) { return this.booking.stopStations(ctx); }
  @Get('stations') stations(@Auth() ctx: AuthCtx) { return this.booking.stations(ctx); }
  @Get('tickets/:id/timeline') timeline(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.booking.timeline(ctx, i); }
  @Get('settings') settings(@Auth() ctx: AuthCtx) { return this.booking.publicSettings(ctx); }
  @Get('customer-suggest') customerSuggest(@Auth() ctx: AuthCtx, @Query() q: SearchQuery) { return this.booking.customerSuggest(ctx, q); }
  @Get('search') search(@Auth() ctx: AuthCtx, @Query() q: SearchQuery) { return this.booking.search(ctx, q); }
  @Get('history') history(@Auth() ctx: AuthCtx, @Query() q: HistoryQuery) { return this.booking.history(ctx, q); }
  @Get('history/cancellations') historyCancellations(@Auth() ctx: AuthCtx, @Query() q: HistoryQuery) { return this.booking.historyCancellations(ctx, q); }
  @Get('history/filters') historyFilters(@Auth() ctx: AuthCtx) { return this.booking.historyFilters(ctx); }

  // POST /booking/tickets — đặt vé (hold).
  // POST /booking/trips/:id/sub-seats — thêm ghế phụ.
  // POST /booking/trips/:id/holds — giữ ghế tạm 5 phút khi đang chọn ghế (gọi lại = gia hạn).
  // DELETE /booking/trips/:id/holds — nhả ghế đang giữ (body seat_codes tùy chọn; bỏ trống = nhả hết).
  // POST /booking/tickets/sell — bán thẳng.
  // POST /booking/cancellations/:id/restore — đặt lại ghế đã hủy.
  // PATCH /booking/tickets/:id — sửa vé hold.
  // POST /booking/trips/:id/transfer — chuyển ghế / vé sang phơi khác (chặng trung chuyển đi theo vé mới).
  // POST /booking/tickets/:id/sell — bán vé đang hold (có thể tách vé).
  // POST /booking/trips/:id/cancel-seats — hủy ghế (kéo theo khách Rước liền về hàng chờ nếu hủy hết vé).
  // POST /booking/tickets/:id/group-add — đặt thêm ghế cho nhóm vé.
  @Post('tickets') book(@Auth() ctx: AuthCtx, @Body() b: BookBody) { return this.booking.book(ctx, b); }
  @Post('tickets/sell') sellNew(@Auth() ctx: AuthCtx, @Body() b: SellNewBody) { return this.booking.sellNew(ctx, b); }
  @Patch('tickets/:id') @HttpCode(200) edit(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: EditBody) { return this.booking.edit(ctx, i, b); }
  @Post('tickets/:id/sell') @HttpCode(200) sell(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: SellBody) { return this.booking.sell(ctx, i, b); }
  @Post('tickets/:id/group-add') groupAdd(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: SeatsBody) { return this.booking.groupAdd(ctx, i, b); }
  @Post('trips/:id/cancel-seats') @HttpCode(200) cancel(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: CancelBody) { return this.booking.cancelSeats(ctx, i, b); }
  @Post('trips/:id/transfer') @HttpCode(200) transfer(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: TransferBody) { return this.booking.transfer(ctx, i, b); }
  @Post('cancellations/:id/restore') restore(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: RestoreBody) { return this.booking.restore(ctx, i, b); }
  @Post('trips/:id/holds') @HttpCode(200) hold(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: SeatsBody) { return this.booking.holdSeats(ctx, i, b); }
  @Delete('trips/:id/holds') @HttpCode(200) release(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: ReleaseBody) { return this.booking.releaseSeats(ctx, i, b); }
  @Put('trips/:id/pax-order') @HttpCode(204) paxOrder(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: PaxOrderBody) { return this.booking.setPaxOrder(ctx, i, b); }
  @Post('trips/:id/reprints') @HttpCode(204) reprints(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: ReprintBody) { return this.booking.logReprints(ctx, i, b); }
  @Post('trips/:id/boarding') @HttpCode(200) boarding(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: BoardingBody) { return this.booking.confirmBoarding(ctx, i, b); }
  @Post('boarding/scan') @HttpCode(200) scanBoarding(@Auth() ctx: AuthCtx, @Body() b: QrBody) { return this.booking.scanBoarding(ctx, b); }
  @Post('boarding/undo') @HttpCode(200) undoBoarding(@Auth() ctx: AuthCtx, @Body() b: QrBody) { return this.booking.undoBoarding(ctx, b); }
  @Post('trips/:id/sub-seats') subSeat(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.booking.addSubSeat(ctx, i); }
}
