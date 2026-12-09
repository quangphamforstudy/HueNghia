// Module Trung chuyển / Rước liền (giai đoạn 2 của Plan/ERD_Trungchuyen) — hợp đồng ở src/frontend/entities/transship/api/transshipApi.ts.
// Liên kết: vé + ghế + sổ tiền (common/ticket-core.ts, cùng luật với modules/booking.ts), phơi (trips), nhân sự + quyền + trạm xem được (hr-access), nhật ký.
// Mọi thao tác ghi = MỘT giao dịch; người thao tác lấy từ phiên; khóa quyền kiểm Ở ĐÂY (không chỉ ẩn nút); đọc / ghi chỉ chạm dòng thuộc TRẠM XEM ĐƯỢC (TC-21 f).
// ponytail: v_transship_list dựng bằng TypeScript (không phải view SQL), trigger fn_settle_pickup_done thay bằng common/shuttle-core.ts gọi từ booking.ts.
import { Body, Controller, Delete, Get, HttpCode, HttpException, Injectable, Param, Patch, Post, Put, Query, UseInterceptors } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { conflict, forbidden, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, AnyStaff } from '../common/auth';
import { NotifyChangeInterceptor } from '../common/realtime';
import { visibleStationIds } from '../common/hr-access';
import { IdPipe } from '../common/id.pipe';
import { blankToNull, parseDate } from '../common/rules';
import { PAY_METHODS, PHONE_RE, doubleSeatError, fareFor, normalizePhone, priceError, routeOrderError, segOf, segOverlap, tripLockError } from '../common/booking-rules';
import { VIEW_KEYS, guestsOfSeats, legDay, settleLeg } from '../common/transship-rules';
import type { Leg } from '../common/transship-rules';
import { cloneShuttleLegs, settleShuttle, shuttleOnTransfer } from '../common/shuttle-core';
import { Actor, customerOf, logTicket, movePair, nextTicketNo, pay, snapshotTicket } from '../common/ticket-core';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const num = (v: bigint | null | undefined) => (v == null ? null : Number(v));
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10); // ngày hiện tại theo Asia/Ho_Chi_Minh
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const methods = PAY_METHODS as unknown as string[];

// ---------- DTO ----------

// Query danh sách: `date` YYYY-MM-DD, bỏ trống = tất cả ngày (frontend bỏ ngày khi đang tìm kiếm, TC-13).
class RowsQuery {
  @IsOptional() @IsString() @MaxLength(10) date?: string;
}
// Body nhập khách Rước liền: tên, SĐT chính + phụ, số khách, ngày rước, trạm đi / đến + địa chỉ đón (bắt buộc) / trả (tùy chọn), ghi chú.
class PickupFields {
  @IsString() @MaxLength(200) customer_name: string;
  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsString({ each: true }) phone_extra?: string[];
  @IsInt() @Min(1) @Max(60) ticket_count: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) from_station_id?: number | null;
  @IsOptional() @IsString() @MaxLength(500) pickup_address?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) to_station_id?: number | null;
  @IsOptional() @IsString() @MaxLength(500) dropoff_address?: string | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) pickup_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) dropoff_stop_id?: number | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
class PickupBody extends PickupFields {
  @IsString() @MaxLength(100) phone: string;
  @IsOptional() @IsString() @MaxLength(10) pickup_date?: string;
}
// Body sửa khách Rước liền còn chờ: không nhận phone (SĐT chính khóa) và pickup_date (giữ nguyên).
class UpdatePickupBody extends PickupFields {}
// Body chỉ định xe: phơi, ghế, giá, ghế đôi, lý do 0đ, phương thức thanh toán, `expect_ticket_id` (vé khách đang có lúc mở màn, chống hai người cùng chỉ định).
class AssignBody {
  @IsInt() @Min(1) @Max(MAX_ID) trip_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsString({ each: true }) seat_codes: string[];
  @IsInt() @Min(0) @Max(100_000_000) unit_price: number;
  @IsBoolean() is_double_seat: boolean;
  @IsOptional() @IsString() @MaxLength(500) zero_price_reason?: string | null;
  @IsIn(methods) payment_method: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) expect_ticket_id?: number | null;
}
// Một dòng đích của thao tác theo chặng: vé HOẶC khách chờ, và chặng (pickup = đón, dropoff = trả).
class LegTarget {
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) ticket_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) pickup_request_id?: number | null;
  @IsIn(['pickup', 'dropoff']) leg: Leg;
}
// Body gán / đổi / bỏ tài xế + xe hàng loạt (tối đa 200 dòng): `clear_driver` = bỏ tài xế; không có trạng thái vì trạng thái tự cập nhật.
class UpdateLegsBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LegTarget) items: LegTarget[];
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) driver_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) vehicle_id?: number | null;
  @IsBoolean() clear_driver: boolean;
}
// Body In vé trung chuyển (tối đa 200 dòng): chặng đón hoặc trả.
class PrintTicketsBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PrintTarget) items: PrintTarget[];
}
class PrintTarget {
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) ticket_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) pickup_request_id?: number | null;
  @IsIn(['pickup', 'dropoff']) leg: Leg;
}
// Body sửa ghi chú tài xế của một chặng (tối đa 1000 ký tự).
class DriverNoteBody extends LegTarget {
  @IsString() @MaxLength(1000) driver_note: string;
}
// Body sửa ghi chú Phòng vé của một chặng (tối đa 1000 ký tự).
class OfficeNoteBody extends LegTarget {
  @IsString() @MaxLength(1000) office_note: string;
}
// Body In rước: chỉ giờ HH:MM hiện ở đầu trang (TC-24).
class PrintBatchBody {
  @Matches(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, { message: 'label_time' }) label_time: string;
}
// Body nút "Gán": xe trung chuyển gợi ý cho một tài xế (TC-22).
class DriverVehicleBody {
  @IsInt() @Min(1) @Max(MAX_ID) vehicle_id: number;
}

// Đổi lỗi DB (xung đột giao dịch, trùng khóa, vi phạm CHECK / trigger) sang lỗi tiếng Việt 409 / 422; lỗi HTTP có sẵn giữ nguyên.
function dbError(e: unknown): unknown {
  if (e instanceof HttpException) return e;
  const text = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: string }).code;
  if (code === 'P2034' || text.includes('40001') || text.includes('40P01')) return conflict('RETRY', 'Có người thao tác cùng lúc, vui lòng thử lại.');
  if (code === 'P2002') return conflict('DUPLICATE', 'Dữ liệu bị trùng, vui lòng tải lại.');
  if (text.includes('23514') || code === 'P2004') {
    const m = /message: "([^"]+)"/.exec(text) ?? /ERROR:\s*([^\n]+)/.exec(text);
    return invalid('VALIDATION_ERROR', m?.[1] ?? 'Dữ liệu không hợp lệ.');
  }
  return e;
}

type Visible = Set<number> | null;
type Ref = { ticket_id?: number | null; pickup_request_id?: number | null };
/** Dòng đích của một thao tác theo chặng: vé HOẶC khách chờ. */
interface Target {
  ticketId: bigint | null;
  pickupId: bigint | null;
  where: { ticket_id: bigint } | { pickup_request_id: bigint };
  ticketSold: boolean;
  ticketLive: boolean;
  phone: string;
  hasDropoffAddress: boolean;
  stationId: bigint | null;
}

// Nghiệp vụ Trung chuyển / Rước liền: màn danh sách điều phối, nhập khách, chỉ định xe (bán vé), gán tài xế, ghi chú, thông báo Phòng vé, In rước, xe đã Gán.
@Injectable()
export class TransshipService {
  constructor(private readonly db: PrismaService) {}

  // ---------- nền: quyền, phạm vi trạm, giao dịch ----------

  private has = (ctx: AuthCtx, key: string) => ctx.isAdmin || ctx.permissions.includes(key);
  // Kiểm khóa quyền: admin gốc luôn qua; người khác phải có ÍT NHẤT MỘT khóa trong `keys`, nếu không 403.
  private need(ctx: AuthCtx, keys: readonly string[]) {
    if (!ctx.isAdmin && !keys.some((k) => ctx.permissions.includes(k))) throw forbidden(`Bạn không có quyền thực hiện thao tác này (cần ${keys.join(' hoặc ')}).`);
  }
  private inScope = (vis: Visible, stationId: bigint | null) => vis == null || (stationId != null && vis.has(Number(stationId)));
  /** Vé: thấy khi trạm bán / nhập thuộc phạm vi, HOẶC trạm đi / đến của khách thuộc phạm vi (tổng đài trạm đón / trả phải thấy khách của mình dù vé do admin / trạm khác bán). */
  private ticketInScope = (vis: Visible, stationId: bigint | null, t: { from_station_id: bigint | null; to_station_id: bigint | null }) =>
    this.inScope(vis, stationId) || this.inScope(vis, t.from_station_id) || this.inScope(vis, t.to_station_id);

  private async run<T>(ctx: AuthCtx, fn: (tx: Db, a: Actor) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(async (tx) => fn(tx, await this.actor(tx, ctx)), { timeout: 30_000 });
    } catch (e) {
      throw dbError(e);
    }
  }

  /** Trạm chịu doanh số / ghi tiền: trạm chính của nhân viên; admin gốc = trạm hệ thống "Admin" (như BookingService.actor). */
  private async actor(tx: Db, ctx: AuthCtx): Promise<Actor> {
    let station: bigint | undefined;
    if (ctx.isAdmin) station = (await tx.station.findFirst({ where: { is_system: true }, select: { id: true } }))?.id;
    else if (ctx.employeeId != null) station = (await tx.employeeStation.findFirst({ where: { employee_id: BigInt(ctx.employeeId), is_primary: true, valid_to: null }, select: { station_id: true } }))?.station_id;
    if (station == null) throw forbidden('Tài khoản chưa có trạm làm việc chính, không thao tác được.');
    return { ctx, userId: ctx.userId, stationId: station };
  }

  // Ghi nhật ký cho chặng (entity shuttle_assignment): shuttle_set_driver / shuttle_edit_note kèm trước / sau (TC-21 b).
  private async logShuttle(tx: Db, ctx: AuthCtx, event: string, assignmentId: bigint, summary: string, detail: object) {
    await tx.activityLog.create({
      data: { category: 'admin', event_type: event, entity: 'shuttle_assignment', entity_id: String(assignmentId), summary, detail, user_id: ctx.userId, username: ctx.username, session_id: ctx.sessionId, ip: ctx.ip, user_agent: ctx.userAgent },
    });
  }

  /** Tìm dòng đích (vé hoặc khách chờ), kiểm phạm vi trạm (TC-21 f). */
  private async target(tx: Db, vis: Visible, t: Ref & { leg: Leg }): Promise<Target> {
    if (t.ticket_id != null) {
      const id = BigInt(t.ticket_id);
      const tk = await tx.ticket.findUnique({ where: { id } });
      if (!tk) throw notFound('Không tìm thấy vé trung chuyển.');
      const pr = await this.pickupOfTicket(tx, id, tk.group_ticket_id);
      const stationId = pr?.station_id ?? tk.selling_station_id;
      if (!this.ticketInScope(vis, stationId, tk)) throw forbidden('Dòng này thuộc trạm bạn không xem được.');
      const hasDropoffAddress = !!tk.dropoff_address?.trim();
      if (t.leg === 'dropoff' && !hasDropoffAddress) throw invalid('VALIDATION_ERROR', 'Vé này không có điểm trả.');
      // Chặng đón chỉ có với vé Trung chuyển (hoặc vé sinh từ Rước liền); chặng trả có với mọi loại khách có địa chỉ trả.
      if (t.leg === 'pickup' && tk.guest_type !== 'Trung chuyển' && !pr) throw invalid('VALIDATION_ERROR', 'Vé này không có chặng đón.');
      if (tk.guest_type !== 'Trung chuyển' && !hasDropoffAddress) throw notFound('Không tìm thấy vé trung chuyển.');
      return { ticketId: id, pickupId: null, where: { ticket_id: id }, ticketSold: tk.status === 'sold', ticketLive: tk.status === 'hold' || tk.status === 'sold', phone: tk.phone ?? '', hasDropoffAddress, stationId };
    }
    if (t.pickup_request_id == null) throw invalid('VALIDATION_ERROR', 'Thiếu vé hoặc khách chờ.');
    if (t.leg === 'dropoff') throw invalid('VALIDATION_ERROR', 'Khách chờ chưa có vé nên chưa có chặng trả.');
    const id = BigInt(t.pickup_request_id);
    const pr = await tx.pickupRequest.findUnique({ where: { id } });
    if (!pr || pr.ticket_id != null) throw notFound('Không tìm thấy khách chờ.');
    if (!this.inScope(vis, pr.station_id)) throw forbidden('Dòng này thuộc trạm bạn không xem được.');
    return { ticketId: null, pickupId: id, where: { pickup_request_id: id }, ticketSold: false, ticketLive: true, phone: pr.phone, hasDropoffAddress: false, stationId: pr.station_id };
  }

  /** Khách Rước liền của vé: pickup_request trỏ thẳng vé này, hoặc (C20, mỗi ghế một vé) trỏ một vé khác cùng nhóm đang hiệu lực. */
  private async pickupOfTicket(tx: Db, ticketId: bigint, groupId: bigint | null) {
    const own = await tx.pickupRequest.findUnique({ where: { ticket_id: ticketId }, select: { station_id: true } });
    if (own || groupId == null) return own;
    const mates = await tx.ticket.findMany({ where: { group_ticket_id: groupId, status: { in: ['hold', 'sold'] } }, select: { id: true } });
    return tx.pickupRequest.findFirst({ where: { ticket_id: { in: mates.map((m) => m.id) } }, select: { station_id: true } });
  }

  // Lấy dòng shuttle_assignment của (vé hoặc khách chờ, chặng); chưa có thì tạo dòng waiting mới.
  private async ensureRow(tx: Db, tg: Target, leg: Leg, userId: string) {
    const found = await tx.shuttleAssignment.findFirst({ where: { ...tg.where, leg } });
    return found ?? tx.shuttleAssignment.create({ data: { ...tg.where, leg, updated_by: userId } });
  }

  // ---------- ĐỌC ----------

  /** v_transship_list (TC-18): mỗi khách MỘT dòng — vé Trung chuyển (kể cả vé sinh từ Rước liền) + khách Rước liền còn chờ. */
  async rows(ctx: AuthCtx, q: RowsQuery) {
    this.need(ctx, VIEW_KEYS);
    const vis = await visibleStationIds(this.db, ctx);
    // Chưa gán trạm / khu vực nào thì không thấy khách nào: báo rõ thay vì trả danh sách rỗng im lặng.
    if (vis && vis.size === 0) throw forbidden('Tài khoản chưa được gán trạm hoặc khu vực nên không xem được khách trung chuyển. Nhờ quản trị gán trạm cho nhân viên.');
    const date = q.date && DATE_RE.test(q.date) && parseDate(q.date) ? q.date : ''; // ngày sai (vd 2026-13-45) bị bỏ qua như không lọc ngày
    const shift = (n: number) => new Date(Date.parse(date) + n * 86_400_000);

    // (1) Chọn VÉ ứng viên: vé Trung chuyển còn hiệu lực hoặc đã hủy (để hiện nhãn "Vé đã hủy", TC-16 b). Có ngày thì chỉ lấy vé có phơi trong ±2 ngày
    //     hoặc có chặng hoàn tất quanh ngày đó (ngày chặng đón đã done tính theo completed_at, TC-13); bộ lọc chính xác làm ở cuối hàm.
    // Vé Trung chuyển HOẶC vé bất kỳ loại khách có địa chỉ trả (vd Rước đường có điểm trả) — chặng trả không phụ thuộc loại khách.
    const where: Prisma.TicketWhereInput = { OR: [{ guest_type: 'Trung chuyển' }, { dropoff_address: { notIn: [''] } }], status: { in: ['hold', 'sold', 'cancelled'] } };
    if (date) {
      const done = await this.db.shuttleAssignment.findMany({ where: { ticket_id: { not: null }, completed_at: { gte: shift(-2), lt: shift(3) } }, select: { ticket_id: true } });
      where.AND = [{ OR: [{ trip: { trip_date: { gte: shift(-2), lte: shift(2) } } }, { id: { in: done.map((d) => d.ticket_id as bigint) } }] }];
    }
    // ponytail: bỏ ngày (đang tìm kiếm) thì lấy 2000 vé mới nhất; thêm phân trang khi dữ liệu lớn hơn.
    const tickets = await this.db.ticket.findMany({ where, include: { trip: true }, orderBy: { id: 'desc' }, take: date ? undefined : 2000 });
    const tids = tickets.map((t) => t.id);
    // (2) Khách Rước liền còn chờ (chưa có vé) và các khách đã được chỉ định xe của những vé ở trên (để gắn pickup_request_id vào dòng vé).
    const waiting = await this.db.pickupRequest.findMany({ where: { ticket_id: null, ...(date ? { pickup_date: new Date(date) } : {}) }, orderBy: { id: 'desc' }, take: date ? undefined : 2000 });
    // C20: khách Rước liền nhiều vé (mỗi ghế một vé cùng nhóm): pickup_request chỉ trỏ MỘT vé của nhóm, các vé còn lại lấy khách đó qua group_ticket_id để dòng nào cũng có pickup_request_id.
    const gids = [...new Set(tickets.flatMap((t) => (t.group_ticket_id == null ? [] : [t.group_ticket_id])))];
    const mates = gids.length ? await this.db.ticket.findMany({ where: { group_ticket_id: { in: gids }, status: { in: ['hold', 'sold'] } }, select: { id: true, group_ticket_id: true } }) : [];
    const linked = await this.db.pickupRequest.findMany({ where: { ticket_id: { in: [...tids, ...mates.map((m) => m.id)] } } });
    const groupOfTicket = new Map(mates.map((m) => [m.id, m.group_ticket_id as bigint]));
    const prOfGroup = new Map(linked.flatMap((p) => { const g = groupOfTicket.get(p.ticket_id as bigint); return g == null ? [] : [[g, p] as const]; }));
    const prOfTicket = new Map(tickets.flatMap((t) => { const p = linked.find((x) => x.ticket_id === t.id) ?? (t.group_ticket_id == null ? undefined : prOfGroup.get(t.group_ticket_id)); return p ? [[t.id, p] as const] : []; }));

    // (3) Nạp gộp dữ liệu phụ cho cả danh sách (không truy vấn từng dòng): chặng, ghế, tài xế, xe, tên trạm, lần sửa ghi chú gần nhất.
    const assigns = await this.db.shuttleAssignment.findMany({ where: { OR: [{ ticket_id: { in: tids } }, { pickup_request_id: { in: waiting.map((w) => w.id) } }] } });
    const seats = await this.db.tripSeat.findMany({ where: { ticket_id: { in: tids } }, select: { ticket_id: true, seat_code: true }, orderBy: { id: 'asc' } });
    const [emps, vehicles, stations, edits] = await Promise.all([
      this.db.employee.findMany({ where: { id: { in: assigns.map((a) => a.driver_id).filter((x): x is bigint => x != null) } }, select: { id: true, full_name: true, phone_number: true } }),
      this.db.vehicle.findMany({ where: { id: { in: assigns.map((a) => a.vehicle_id).filter((x): x is bigint => x != null) } }, select: { id: true, plate: true, type: { select: { name: true } } } }),
      this.db.station.findMany({ select: { id: true, name: true } }),
      this.db.activityLog.findMany({ where: { event_type: 'shuttle_edit_note', entity: 'shuttle_assignment', entity_id: { in: assigns.map((a) => String(a.id)) } }, orderBy: { id: 'desc' }, select: { entity_id: true, detail: true, occurred_at: true, username: true } }),
    ]);
    const empOf = new Map(emps.map((e) => [e.id, e]));
    const vehOf = new Map(vehicles.map((v) => [v.id, v]));
    const stationName = new Map(stations.map((s) => [s.id, s.name]));
    const noteEdit = new Map<string, { at: string; by: string }>(); // `${assignmentId}:${column}` → lần sửa gần nhất (v_note_last_edit)
    for (const e of edits) {
      const col = (e.detail as { column?: string } | null)?.column;
      const k = `${e.entity_id}:${col}`;
      if (col && !noteEdit.has(k)) noteEdit.set(k, { at: e.occurred_at.toISOString(), by: e.username ?? '' });
    }
    const seatsOf = new Map<bigint, string[]>();
    for (const s of seats) seatsOf.set(s.ticket_id as bigint, [...(seatsOf.get(s.ticket_id as bigint) ?? []), s.seat_code]);

    // (4) Dựng JSON một chặng theo hợp đồng frontend; chưa có dòng shuttle_assignment thì trả chặng rỗng trạng thái waiting.
    const legJson = (a: (typeof assigns)[number] | undefined) => {
      const e = a?.driver_id == null ? undefined : empOf.get(a.driver_id);
      const v = a?.vehicle_id == null ? undefined : vehOf.get(a.vehicle_id);
      return {
        status: a?.status ?? 'waiting', driver_id: num(a?.driver_id), driver_name: e?.full_name ?? null, driver_phone: e?.phone_number ?? null, vehicle_id: num(a?.vehicle_id), plate: v?.plate ?? null,
        vehicle_type_name: v?.type.name ?? null, started_at: iso(a?.started_at), completed_at: iso(a?.completed_at), ticket_printed_at: iso(a?.ticket_printed_at), driver_note: a?.driver_note ?? null,
        office_note: a?.office_note ?? null, driver_note_edit: a ? (noteEdit.get(`${a.id}:driver_note`) ?? null) : null, office_note_edit: a ? (noteEdit.get(`${a.id}:office_note`) ?? null) : null,
      };
    };
    const dayArgs = (leg: Leg, a: (typeof assigns)[number] | undefined, o: { ticketId: bigint | null; pickupDate: string; tripDate: string; departHHMM: string; hasDropoffAddress: boolean }) =>
      legDay(leg, { ...o, status: (a?.status ?? 'waiting') as 'waiting' | 'enroute' | 'done', completedAt: a?.completed_at ?? null });

    // (5) Mỗi VÉ một dòng (key T:id), bỏ dòng ngoài trạm xem được và vé hủy không còn việc cho tài xế.
    const out: Record<string, unknown>[] = [];
    for (const t of tickets) {
      const pr = prOfTicket.get(t.id);
      if (!this.ticketInScope(vis, pr?.station_id ?? t.selling_station_id, t)) continue;
      const mine = assigns.filter((a) => a.ticket_id === t.id);
      const pickup = mine.find((a) => a.leg === 'pickup');
      const dropoff = mine.find((a) => a.leg === 'dropoff');
      // TC-16 b: vé đã hủy chỉ còn hiện khi còn chặng có tài xế chưa xong
      if (t.status === 'cancelled' && !mine.some((a) => a.driver_id != null && a.status !== 'done')) continue;
      if (t.channel === 'online' && t.status === 'hold') continue; // đơn web chưa thanh toán: chưa điều xe, chờ thanh toán xong mới hiện (còn giữ chỗ 15 phút, có thể hết hạn)
      const isTransship = t.guest_type === 'Trung chuyển';
      const hasDropoff = !!t.dropoff_address?.trim();
      if (!isTransship && !hasDropoff && !pr) continue; // không có việc cho tài xế (địa chỉ trả rỗng)
      const codes = seatsOf.get(t.id) ?? [];
      const hhmm = t.trip.departure_time.toISOString().slice(11, 16);
      const base = { ticketId: t.id as bigint | null, pickupDate: pr ? ymd(pr.pickup_date) : '', tripDate: ymd(t.trip.trip_date), departHHMM: hhmm, hasDropoffAddress: !!t.dropoff_address?.trim() };
      out.push({
        key: `T:${t.id}`, ticket_id: num(t.id), group_ticket_id: num(t.group_ticket_id), ticket_no: t.ticket_no, ticket_status: t.status === 'transferred' ? 'sold' : t.status, guest_type: t.guest_type, pickup_request_id: num(pr?.id), customer_name: t.customer_name ?? '', phone: t.phone ?? '',
        phone_extra: t.phone_extra, guest_count: codes.length ? guestsOfSeats(codes.length, t.is_double_seat) : (pr?.ticket_count ?? 1), seat_codes: codes, trip_id: num(t.trip_id), trip_name: t.trip.name,
        depart_date: ymd(t.trip.trip_date), depart_time: hhmm, from_place: (t.from_station_id != null ? stationName.get(t.from_station_id) : null) ?? t.first_stop, to_place: (t.to_station_id != null ? stationName.get(t.to_station_id) : null) ?? t.last_stop,
        from_station_id: num(t.from_station_id), to_station_id: num(t.to_station_id), pickup_stop_id: num(t.pickup_stop_id ?? pr?.pickup_stop_id ?? null), dropoff_stop_id: num(t.dropoff_stop_id ?? pr?.dropoff_stop_id ?? null), pickup_address: t.pickup_address ?? '', dropoff_address: t.dropoff_address, note: t.note, unit_price: t.unit_price, is_double_seat: t.is_double_seat,
        created_at: iso(pr?.created_at ?? t.created_at), sold_at: iso(t.sold_at), pickup_day: isTransship || pr ? dayArgs('pickup', pickup, base) : '', dropoff_day: dayArgs('dropoff', dropoff, base), pickup: legJson(pickup), dropoff: legJson(dropoff),
      });
    }
    // (6) Mỗi khách Rước liền còn chờ một dòng (key P:id), chặng trả luôn rỗng vì chưa có vé.
    for (const w of waiting) {
      if (!this.inScope(vis, w.station_id)) continue;
      const pickup = assigns.find((a) => a.pickup_request_id === w.id && a.leg === 'pickup');
      out.push({
        key: `P:${w.id}`, ticket_id: null, group_ticket_id: null, ticket_no: null, ticket_status: null, guest_type: 'Trung chuyển', pickup_request_id: num(w.id), customer_name: w.customer_name, phone: w.phone, phone_extra: w.phone_extra, guest_count: w.ticket_count, seat_codes: [],
        trip_id: null, trip_name: null, depart_date: null, depart_time: null, from_place: (w.from_station_id != null ? stationName.get(w.from_station_id) : null) ?? null, to_place: (w.to_station_id != null ? stationName.get(w.to_station_id) : null) ?? null,
        from_station_id: num(w.from_station_id), to_station_id: num(w.to_station_id), pickup_stop_id: num(w.pickup_stop_id), dropoff_stop_id: num(w.dropoff_stop_id), pickup_address: w.pickup_address ?? '', dropoff_address: w.dropoff_address, note: w.note, unit_price: 0, is_double_seat: false,
        created_at: iso(w.created_at), sold_at: null, pickup_day: dayArgs('pickup', pickup, { ticketId: null, pickupDate: ymd(w.pickup_date), tripDate: '', departHHMM: '', hasDropoffAddress: false }), dropoff_day: '', pickup: legJson(pickup), dropoff: legJson(undefined),
      });
    }
    // (7) Lọc ngày thực tế của chặng: giữ dòng nếu chặng đón HOẶC chặng trả rơi đúng ngày (không có ngày = trả tất cả, dùng khi tìm kiếm).
    return date ? out.filter((r) => r.pickup_day === date || (r.dropoff_day !== '' && r.dropoff_day === date)) : out;
  }

  /** v_print_banner (TC-20 dạng 3): đợt In rước chưa ẩn MỚI NHẤT trong các trạm xem được, không lọc ngày. */
  async printBanner(ctx: AuthCtx) {
    this.need(ctx, VIEW_KEYS);
    const vis = await visibleStationIds(this.db, ctx);
    const where: Prisma.PickupPrintBatchWhereInput = { dismissed_at: null, ...(vis ? { OR: [{ station_id: null }, { station_id: { in: [...vis].map(BigInt) } }] } : {}) };
    const b = await this.db.pickupPrintBatch.findFirst({ where, orderBy: [{ printed_at: 'desc' }, { id: 'desc' }] });
    return b ? { print_batch_id: num(b.id), printed_at: iso(b.printed_at), label_time: b.label_time } : null;
  }

  /** v_shuttle_notice (TC-20 dạng 1): chỉ người có transship_assign thấy; bỏ thông báo đã đóng, của chính mình, ngoài trạm xem được. */
  async notices(ctx: AuthCtx) {
    this.need(ctx, VIEW_KEYS);
    if (!this.has(ctx, 'transship_assign')) return [];
    const vis = await visibleStationIds(this.db, ctx);
    const list = await this.db.shuttleNotice.findMany({ where: { created_by: { not: ctx.userId } }, orderBy: { id: 'desc' }, take: 300 });
    const closed = new Set((await this.db.shuttleNoticeDismissal.findMany({ where: { user_id: ctx.userId, notice_id: { in: list.map((n) => n.id) } } })).map((d) => d.notice_id));
    const out: { notice_id: number; row_key: string; leg: string; phone: string | null; note_snapshot: string; created_at: string | null }[] = [];
    // Nạp gộp (không truy vấn từng thông báo): khách chờ, vé và khách Rước liền của các vé được thông báo trỏ tới.
    const open = list.filter((n) => !closed.has(n.id));
    const prIds = open.flatMap((n) => (n.pickup_request_id == null ? [] : [n.pickup_request_id]));
    const tkIds = open.flatMap((n) => (n.ticket_id == null ? [] : [n.ticket_id]));
    const prs = new Map((await this.db.pickupRequest.findMany({ where: { id: { in: prIds } } })).map((p) => [p.id, p]));
    const tks = new Map((await this.db.ticket.findMany({ where: { id: { in: tkIds } }, select: { id: true, status: true, selling_station_id: true } })).map((t) => [t.id, t]));
    const prByTicket = new Map((await this.db.pickupRequest.findMany({ where: { ticket_id: { in: tkIds } }, select: { ticket_id: true, station_id: true } })).map((p) => [p.ticket_id as bigint, p]));
    for (const n of open) {
      let key: string;
      let station: bigint | null;
      if (n.pickup_request_id != null) {
        const pr = prs.get(n.pickup_request_id);
        if (!pr) continue;
        station = pr.station_id;
        key = pr.ticket_id != null ? `T:${pr.ticket_id}` : `P:${pr.id}`; // khách chờ đã thành vé → nhảy theo vé (TC-20)
      } else {
        let t = tks.get(n.ticket_id as bigint);
        let pr = prByTicket.get(n.ticket_id as bigint);
        while (t?.status === 'transferred') {
          // vé đã chuyển / đổi chỉ định: lần theo vé mới (hiếm nên truy vấn từng bước)
          const next = await this.db.ticket.findFirst({ where: { transferred_from_ticket_id: t.id }, select: { id: true, status: true, selling_station_id: true } });
          if (!next) break;
          t = next;
          pr = (await this.db.pickupRequest.findUnique({ where: { ticket_id: t.id }, select: { ticket_id: true, station_id: true } })) ?? undefined;
        }
        if (!t) continue;
        station = pr?.station_id ?? t.selling_station_id;
        key = `T:${t.id}`;
      }
      if (this.inScope(vis, station)) out.push({ notice_id: Number(n.id), row_key: key, leg: n.leg, phone: n.phone, note_snapshot: n.note_snapshot, created_at: iso(n.created_at) });
    }
    return out;
  }

  // Danh sách chọn của màn: tài xế trung chuyển đang làm, xe scope shuttle đang dùng, trạm đang dùng (không có trạm hệ thống), xe đã Gán cho tài xế.
  async options(ctx: AuthCtx) {
    this.need(ctx, VIEW_KEYS);
    const [drivers, vehicles, stations, prefs] = await Promise.all([
      this.db.employee.findMany({ where: { type: { code: 'shuttle_driver' }, status_code: 'working' }, orderBy: { employee_code: 'asc' } }),
      this.db.vehicle.findMany({ where: { is_active: true, type: { scope: 'shuttle' } }, include: { type: { select: { id: true, name: true } } }, orderBy: { plate: 'asc' } }),
      this.db.station.findMany({ where: { active: true, is_system: false }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { id: true, name: true } }),
      this.db.shuttleDriverVehicle.findMany(),
    ]);
    return {
      drivers: drivers.map((d) => ({ id: Number(d.id), code: d.employee_code, name: d.full_name, phone: d.phone_number, license: d.license })),
      vehicles: vehicles.map((v) => ({ id: Number(v.id), plate: v.plate, vehicle_type_id: num(v.vehicle_type_id), vehicle_type_name: v.type.name, default_driver_id: num(v.default_driver_id) })),
      stations: stations.map((s) => ({ id: Number(s.id), name: s.name })),
      driver_vehicles: prefs.map((p) => ({ driver_id: Number(p.driver_id), vehicle_id: Number(p.vehicle_id) })),
    };
  }

  // ---------- GHI: khách Rước liền ----------

  /** Kiểm chung của nhập mới và sửa khách Rước liền (TC-8, TC-12, C29): tên, trạm đi / đến, điểm đón, SĐT phụ, điểm dừng. */
  private async pickupFields(tx: Db, b: PickupFields, phone: string) {
    const name = b.customer_name.trim();
    if (!name) throw invalid('VALIDATION_ERROR', 'Nhập họ tên khách.');
    if (b.from_station_id == null || b.to_station_id == null) throw invalid('VALIDATION_ERROR', 'Chọn trạm đi và trạm đến của khách.');
    if (b.from_station_id === b.to_station_id) throw invalid('VALIDATION_ERROR', 'Trạm đến phải khác trạm đi.');
    const pickup_address = blankToNull(b.pickup_address);
    if (!pickup_address) throw invalid('VALIDATION_ERROR', 'Nhập địa chỉ đón.');
    const ids = [BigInt(b.from_station_id), BigInt(b.to_station_id)];
    if ((await tx.station.count({ where: { id: { in: ids }, is_system: false, active: true } })) !== 2) throw invalid('VALIDATION_ERROR', 'Trạm không tồn tại.');
    const extra = [...new Set((b.phone_extra ?? []).map(normalizePhone).filter((p) => p && p !== phone))];
    if (extra.some((p) => !PHONE_RE.test(p))) throw invalid('VALIDATION_ERROR', 'SĐT phụ không hợp lệ.');
    // C29: điểm dừng phải đang hoạt động và thuộc ĐÚNG trạm đi (đón) / trạm đến (trả); không khớp → 422. Gõ tay ngoài danh mục thì null.
    const stopOf = async (stopId: number | null | undefined, station: bigint, label: string) => {
      if (stopId == null) return null;
      const st = await tx.stopStation.findUnique({ where: { id: BigInt(stopId) }, select: { active: true, station_id: true } });
      if (!st || !st.active || st.station_id !== station) throw invalid('VALIDATION_ERROR', `Điểm dừng ${label} không hợp lệ.`);
      return BigInt(stopId);
    };
    return {
      customer_name: name, phone_extra: extra, ticket_count: b.ticket_count, from_station_id: ids[0], to_station_id: ids[1], pickup_address, dropoff_address: blankToNull(b.dropoff_address),
      pickup_stop_id: await stopOf(b.pickup_stop_id, ids[0], 'đón'), dropoff_stop_id: await stopOf(b.dropoff_stop_id, ids[1], 'trả'), note: blankToNull(b.note),
    };
  }

  /** fn_save_pickup_request (transship_pickup): trạm đi / đến + điểm đón bắt buộc (TC-8, TC-12); không sinh thông báo (TC-20). */
  async createPickup(ctx: AuthCtx, b: PickupBody) {
    this.need(ctx, ['transship_pickup']);
    return this.run(ctx, async (tx, a) => {
      const phone = normalizePhone(b.phone);
      if (!b.customer_name.trim()) throw invalid('VALIDATION_ERROR', 'Nhập họ tên khách.');
      if (!PHONE_RE.test(phone)) throw invalid('VALIDATION_ERROR', 'Số điện thoại không hợp lệ.');
      if (b.pickup_date && !(DATE_RE.test(b.pickup_date) && parseDate(b.pickup_date))) throw invalid('VALIDATION_ERROR', 'Ngày rước không hợp lệ.');
      const data = await this.pickupFields(tx, b, phone);
      const pr = await tx.pickupRequest.create({ data: { ...data, phone, station_id: a.stationId, created_by: a.userId, pickup_date: new Date(b.pickup_date || today()) } }); // TC-9: mặc định hôm nay
      return { pickup_request_id: Number(pr.id) };
    });
  }

  /** Sửa khách Rước liền (nút "Chi tiết", transship_pickup) khi CHƯA IN vé trung chuyển. SĐT chính + ngày rước giữ nguyên; SĐT phụ chỉ được thêm, không bớt (TC-21). Đã chỉ định xe thì sửa luôn cả vé (không đổi trạm đi / đến). */
  async updatePickup(ctx: AuthCtx, pickupId: number, b: UpdatePickupBody) {
    this.need(ctx, ['transship_pickup']);
    const vis = await visibleStationIds(this.db, ctx);
    return this.run(ctx, async (tx, a) => {
      const id = BigInt(pickupId);
      await tx.$queryRaw`SELECT pickup_request_id FROM pickup_requests WHERE pickup_request_id = ${id} FOR UPDATE`;
      const pr = await tx.pickupRequest.findUnique({ where: { id } });
      if (!pr) throw notFound('Không tìm thấy khách chờ.');
      if (!this.inScope(vis, pr.station_id)) throw forbidden('Khách này thuộc trạm bạn không xem được.');
      const data = await this.pickupFields(tx, b, pr.phone);
      // Đã chỉ định xe (có vé): vẫn sửa được tên, SĐT phụ, địa chỉ đón / trả, ghi chú cho tới khi IN vé trung chuyển; trạm đi / đến gắn với giá nên khóa, số khách theo ghế đã gán.
      const tk = pr.ticket_id == null ? null : await tx.ticket.findUniqueOrThrow({ where: { id: pr.ticket_id } });
      // C20: khách nhiều vé (mỗi ghế một vé cùng nhóm): sửa áp cho MỌI vé còn hiệu lực của nhóm (vé đầu đứng trước).
      const grp = !tk ? [] : tk.group_ticket_id == null ? [tk] : await tx.ticket.findMany({ where: { group_ticket_id: tk.group_ticket_id, trip_id: tk.trip_id, status: { in: ['hold', 'sold'] } }, orderBy: { id: 'asc' } });
      if (tk) {
        if (tk.status !== 'sold' && tk.status !== 'hold') throw conflict('PICKUP_CHANGED', 'Vé của khách này đã hủy hoặc đã đổi — tải lại danh sách.');
        if (await tx.shuttleAssignment.findFirst({ where: { ticket_id: { in: grp.map((g) => g.id) }, ticket_printed_at: { not: null } }, select: { id: true } })) throw conflict('PICKUP_PRINTED', 'Vé trung chuyển đã in — không sửa thông tin khách được nữa.');
        await this.sellableTrip(tx, ctx, tk.trip_id);
        data.ticket_count = pr.ticket_count; // số khách của vé là số ghế đã gán: bỏ qua giá trị gửi lên
        if (data.from_station_id !== pr.from_station_id || data.to_station_id !== pr.to_station_id) throw invalid('VALIDATION_ERROR', 'Khách đã chỉ định xe — không đổi trạm đi, trạm đến (đổi chỉ định xe hoặc sửa vé ở màn Đặt vé).');
      }
      const dropped = pr.phone_extra.filter((p) => !data.phone_extra.includes(p));
      if (dropped.length) throw invalid('VALIDATION_ERROR', `Không được xóa SĐT phụ đã lưu: ${dropped.join(', ')}.`);
      await tx.pickupRequest.update({ where: { id }, data });
      for (const g of grp) {
        await tx.ticket.update({ where: { id: g.id }, data: { customer_name: data.customer_name, phone_extra: data.phone_extra, pickup_address: data.pickup_address, dropoff_address: data.dropoff_address, pickup_stop_id: data.pickup_stop_id, dropoff_stop_id: data.dropoff_stop_id, note: data.note, updated_at: new Date() } });
        const log = await logTicket(tx, a, 'edit', g.id, `Sửa thông tin khách Rước liền trên vé ${g.ticket_no}`, { pickup_request_id: Number(id) });
        await snapshotTicket(tx, a, g.id, 'edit', { log });
      }
      await tx.activityLog.create({
        data: { category: 'admin', event_type: 'pickup_edit', entity: 'pickup_request', entity_id: String(id), summary: `Sửa khách Rước liền ${data.customer_name} (${pr.phone})`, detail: { before: { customer_name: pr.customer_name, ticket_count: pr.ticket_count, pickup_address: pr.pickup_address, dropoff_address: pr.dropoff_address, note: pr.note }, after: { customer_name: data.customer_name, ticket_count: data.ticket_count, pickup_address: data.pickup_address, dropoff_address: data.dropoff_address, note: data.note } }, user_id: a.ctx.userId, username: a.ctx.username, session_id: a.ctx.sessionId, ip: a.ctx.ip, user_agent: a.ctx.userAgent },
      });
      return null;
    });
  }

  /** Phơi bán được (như BookingService.sellableTrip, B12): phơi thật, chưa hủy, chưa khởi hành (hoặc đang Re-open), chưa đóng băng. */
  private async sellableTrip(tx: Db, ctx: AuthCtx, id: bigint, needVehicle = false) {
    const trip = await tx.trip.findFirst({ where: { id, is_template: false }, include: { manifest: { select: { status: true, frozen_at: true } } } });
    if (!trip) throw notFound('Không tìm thấy phơi xe.');
    const open = await tx.tripReopenEvent.findFirst({ where: { trip_id: id, status: 'OPEN' }, select: { id: true } });
    const msg = tripLockError({ tripStatus: trip.status === 'cancelled' ? 'cancelled' : 'open', hasManifest: !!trip.manifest, hasOpenReopen: !!open, frozen: !!trip.manifest?.frozen_at });
    if (msg) throw conflict('TRIP_LOCKED', msg);
    if (needVehicle && trip.vehicle_id == null) throw conflict('NO_VEHICLE', 'Phơi chưa có xe — chỉ định xe trước khi bán vé.');
    return { trip, open };
  }

  /** fn_assign_pickup (sell_ticket): chỉ định / đổi chỉ định xe = bán vé sold cho khách Rước liền (B11, B28, TC-14, TC-15). */
  async assignPickup(ctx: AuthCtx, pickupId: number, b: AssignBody) {
    this.need(ctx, ['sell_ticket']);
    const vis = await visibleStationIds(this.db, ctx);
    return this.run(ctx, async (tx, a) => {
      // TC-14: khóa khách chờ TRƯỚC khi khóa phơi, rồi đọc lại.
      const locked = await tx.$queryRaw<{ pickup_request_id: bigint }[]>`SELECT pickup_request_id FROM pickup_requests WHERE pickup_request_id = ${BigInt(pickupId)} FOR UPDATE`;
      if (!locked.length) throw notFound('Không tìm thấy khách chờ.');
      const pr = await tx.pickupRequest.findUniqueOrThrow({ where: { id: BigInt(pickupId) } });
      if (!this.inScope(vis, pr.station_id)) throw forbidden('Khách này thuộc trạm bạn không xem được.');
      // C20: khách có nhiều vé (mỗi ghế một vé) → `expect_ticket_id` là vé đầu (pickup_request.ticket_id) HOẶC một vé cùng nhóm với nó (dòng của ghế lẻ ở trang Trung chuyển).
      const expect = b.expect_ticket_id ?? null;
      let expectOk = num(pr.ticket_id) === expect;
      if (!expectOk && expect != null && pr.ticket_id != null) {
        const e = await tx.ticket.findUnique({ where: { id: BigInt(expect) }, select: { group_ticket_id: true } });
        const cur = await tx.ticket.findUnique({ where: { id: pr.ticket_id }, select: { group_ticket_id: true } });
        expectOk = e?.group_ticket_id != null && e.group_ticket_id === cur?.group_ticket_id;
      }
      if (!expectOk) throw conflict('PICKUP_CHANGED', 'Khách vừa được người khác chỉ định xe. Hãy tải lại danh sách.');
      if (pr.from_station_id == null || pr.to_station_id == null) throw invalid('VALIDATION_ERROR', 'Khách chưa có trạm đi / đến, nhập lại khách mới (TC-8).');
      const old = pr.ticket_id == null ? null : await tx.ticket.findUniqueOrThrow({ where: { id: pr.ticket_id } });
      if (old && old.status !== 'sold') throw invalid('VALIDATION_ERROR', 'Vé hiện tại của khách không còn hiệu lực, tải lại danh sách.');
      // Đổi chỉ định = thay CẢ NHÓM vé đã bán của khách (vé đầu đứng trước); vé cũ nhiều ghế / không có nhóm thì chỉ một vé.
      const mates = old?.group_ticket_id == null ? [] : await tx.ticket.findMany({ where: { group_ticket_id: old.group_ticket_id, trip_id: old.trip_id, status: 'sold', id: { not: old.id } }, orderBy: { id: 'asc' } });
      const olds = old ? [old, ...mates] : [];
      const oldIds = new Set(olds.map((o) => o.id));
      if (olds.length) await tx.$queryRaw`SELECT id FROM tickets WHERE id = ANY(${olds.map((o) => o.id)}::bigint[]) ORDER BY id FOR UPDATE`;

      // Khóa phơi cũ và mới theo thứ tự id tăng dần (B12, TC-14).
      const tripIds = [...new Set([BigInt(b.trip_id), ...(old ? [old.trip_id] : [])])].sort((x, y) => (x < y ? -1 : 1));
      await tx.$queryRaw`SELECT id FROM trips WHERE id = ANY(${tripIds}::bigint[]) ORDER BY id FOR UPDATE`;
      const { trip, open } = await this.sellableTrip(tx, ctx, BigInt(b.trip_id), true); // chỉ định xe = bán vé → phơi phải có xe
      const oldOpen = old ? (await this.sellableTrip(tx, ctx, old.trip_id)).open : null;
      // ERD_KetPhoi P1: chỉ định lần đầu vào phơi Re-open chỉ cần sell_ticket; ĐỔI chỉ định vé đã bán khi phơi cũ hoặc mới đang Re-open cần thêm edit_after_departure.
      if (old && (open || oldOpen)) this.need(ctx, ['edit_after_departure']);

      const codes = [...new Set(b.seat_codes.map((s) => s.trim()).filter(Boolean))];
      if (guestsOfSeats(codes.length, b.is_double_seat) !== pr.ticket_count) throw invalid('VALIDATION_ERROR', `Khách đi ${pr.ticket_count} người nhưng đang chọn ${guestsOfSeats(codes.length, b.is_double_seat)} chỗ.`); // TC-15
      const err = priceError(b.unit_price, b.zero_price_reason);
      if (err) throw invalid('VALIDATION_ERROR', err);
      const fare = await tx.stationPrice.findUnique({
        where: { from_station_id_to_station_id_vehicle_type_id: { from_station_id: pr.from_station_id, to_station_id: pr.to_station_id, vehicle_type_id: trip.vehicle_type_id } },
        select: { price: true, double_seat_price: true },
      });
      const dbl = doubleSeatError(fare, b.is_double_seat);
      if (dbl) throw invalid('VALIDATION_ERROR', dbl);
      if (!this.has(ctx, 'change_price')) {
        if (b.unit_price === 0) throw forbidden('Bạn không có quyền bán giá 0đ (cần quyền change_price).');
        if (fare && b.unit_price !== fareFor(fare, b.is_double_seat)) throw forbidden('Bạn không có quyền đổi giá vé khác bảng giá (cần quyền change_price).');
      }

      // Ghế đích: trống, là ghế của chính vé cũ, hoặc (NỐI TUYẾN, C13) đã có vé ở chặng KHÁC không chồng chặng của khách → tạo dòng phụ. Kiểm TRƯỚC khi dọn ghế cũ (B19).
      const rowsAll = await tx.$queryRaw<{ id: bigint; seat_code: string; floor_type: string; is_hidden: boolean; ticket_id: bigint | null; is_extra: boolean }[]>`
        SELECT id, seat_code, floor_type, is_hidden, ticket_id, is_extra FROM trip_seats WHERE trip_id = ${trip.id} AND seat_code = ANY(${codes}::text[]) ORDER BY id FOR UPDATE`;
      const tp = await tx.trip.findUniqueOrThrow({ where: { id: trip.id }, select: { from_station_id: true, to_station_id: true } });
      const mid = await tx.tripPickupStation.findMany({ where: { trip_id: trip.id }, orderBy: [{ seq: 'asc' }, { station_id: 'asc' }], select: { station_id: true } });
      const stops = [Number(tp.from_station_id), ...mid.map((x) => Number(x.station_id)), Number(tp.to_station_id)];
      const e = routeOrderError(stops, Number(pr.from_station_id), Number(pr.to_station_id)); // C15: đúng chiều trên lộ trình phơi
      if (e) throw invalid('VALIDATION_ERROR', e);
      const want = segOf(stops, Number(pr.from_station_id), Number(pr.to_station_id));
      const ownerIds = [...new Set(rowsAll.filter((r) => r.ticket_id != null && !oldIds.has(r.ticket_id)).map((r) => r.ticket_id as bigint))];
      const segOfTicket = new Map((await tx.ticket.findMany({ where: { id: { in: ownerIds } }, select: { id: true, from_station_id: true, to_station_id: true } })).map((t) => [t.id, segOf(stops, num(t.from_station_id), num(t.to_station_id))]));
      const seats: { id: bigint }[] = [];
      for (const c of codes) {
        const rows = rowsAll.filter((r) => r.seat_code === c);
        const base = rows.find((r) => !r.is_extra);
        if (!base || base.is_hidden || base.floor_type === 'extra') throw invalid('VALIDATION_ERROR', `Ghế ${c} không tồn tại.`);
        if (rows.some((r) => r.ticket_id != null && !oldIds.has(r.ticket_id) && segOverlap(want, segOfTicket.get(r.ticket_id) ?? null))) throw conflict('SEAT_TAKEN', `Ghế ${c} vừa có người đặt ở chặng này — chọn ghế khác.`);
        if (base.ticket_id == null || oldIds.has(base.ticket_id)) seats.push(base);
        else seats.push(await tx.tripSeat.create({ data: { trip_id: trip.id, seat_code: c, floor_type: base.floor_type, is_hidden: true, is_extra: true, price: 0 }, select: { id: true } }));
      }
      // Giữ ghế tạm (realtime): ghế người KHÁC đang giữ chưa hết hạn thì từ chối; còn lại xóa dòng giữ khi gán.
      // Khách online chọn tạm theo CHẶNG (C32): chỉ chặn khi chặng khách chồng chặng đang được chọn.
      const live = await tx.$queryRaw<{ seat_code: string; user_name: string; holder_type: string; from_station_id: bigint | null; to_station_id: bigint | null }[]>`
        SELECT seat_code, user_name, holder_type, from_station_id, to_station_id FROM seat_holds
        WHERE trip_id = ${trip.id} AND seat_code = ANY(${codes}::text[]) AND user_id IS DISTINCT FROM ${a.userId}::uuid AND expires_at > now() ORDER BY id`;
      for (const h of live) {
        if (h.holder_type === 'staff' || segOverlap(want, segOf(stops, num(h.from_station_id), num(h.to_station_id)))) throw conflict('SEAT_HELD', `Ghế ${h.seat_code} đang được ${h.user_name} chọn — chọn ghế khác.`);
      }
      await tx.$executeRaw`DELETE FROM seat_holds WHERE trip_id = ${trip.id} AND seat_code = ANY(${codes}::text[]) AND (holder_type = 'staff' OR expires_at <= now())`;

      const [fromSt, toSt] = await Promise.all([tx.station.findUniqueOrThrow({ where: { id: pr.from_station_id } }), tx.station.findUniqueOrThrow({ where: { id: pr.to_station_id } })]);
      // C29: địa chỉ đón trùng tên một điểm dừng đang hoạt động của trạm đi thì lưu luôn khóa ngoại (thống kê Khu vực hay rước khách).
      const stop = pr.pickup_stop_id != null ? { id: pr.pickup_stop_id } : pr.pickup_address ? await tx.stopStation.findFirst({ where: { station_id: pr.from_station_id, active: true, name: pr.pickup_address.trim() }, select: { id: true } }) : null;
      // C20: MỖI GHẾ MỘT VÉ cùng group_ticket_id (vé đầu = chính nó), cùng thông tin khách / chặng / điểm đón (chép từ pickup_request) và cùng giá; ghế đôi vẫn tính 2 khách cho vé đó.
      const customer_id = await customerOf(tx, pr.phone, pr.customer_name);
      const made: { id: bigint; ticket_no: string; seat_code: string }[] = [];
      for (let i = 0; i < seats.length; i++) {
        const from = olds[i] ?? olds[0] ?? null; // vé cũ tương ứng (theo thứ tự) để truy vết; nhiều ghế hơn trước thì lấy vé đầu
        const nt = await tx.ticket.create({
          data: {
            trip_id: trip.id, ticket_no: await nextTicketNo(tx), status: 'sold', channel: 'pickup', customer_id, customer_name: pr.customer_name, phone: pr.phone,
            phone_extra: pr.phone_extra, guest_type: 'Trung chuyển', first_stop: fromSt.name, last_stop: toSt.name, from_station_id: pr.from_station_id, to_station_id: pr.to_station_id, pickup_stop_id: stop?.id ?? null, dropoff_stop_id: pr.dropoff_stop_id ?? null, pickup_address: pr.pickup_address,
            dropoff_address: pr.dropoff_address, note: pr.note, unit_price: b.unit_price, is_double_seat: b.is_double_seat, zero_price_reason: b.unit_price === 0 ? blankToNull(b.zero_price_reason) : null,
            sold_at: new Date(), selling_station_id: a.stationId, sold_by: a.userId, booked_station_id: a.stationId, booked_by: a.userId,
            sold_phase: open ? 'POST_DEPART' : 'PRE_DEPART', reopen_event_id: open?.id ?? null, transferred_from_ticket_id: from?.id ?? null,
          },
        });
        made.push({ id: nt.id, ticket_no: nt.ticket_no, seat_code: codes[i] });
      }
      if (made.length > 1) await tx.ticket.updateMany({ where: { id: { in: made.map((t) => t.id) } }, data: { group_ticket_id: made[0].id } });
      if (olds.length) {
        await tx.tripSeat.deleteMany({ where: { ticket_id: { in: olds.map((o) => o.id) }, is_extra: true } });
        await tx.tripSeat.updateMany({ where: { ticket_id: { in: olds.map((o) => o.id) } }, data: { ticket_id: null, qr_text: null } });
      }
      for (let i = 0; i < seats.length; i++) {
        const got = await tx.tripSeat.updateMany({ where: { id: seats[i].id, ticket_id: null }, data: { ticket_id: made[i].id, qr_text: null } });
        if (got.count !== 1) throw conflict('SEAT_TAKEN', 'Ghế vừa thay đổi, vui lòng tải lại.');
      }

      // Tiền (B23): mỗi vé mới thu đủ giá vé; đổi chỉ định thì số đã thu của CẢ NHÓM vé cũ chuyển sang các vé mới (chia đều theo ghế, dư dồn vé đầu) rồi bù / hoàn chênh lệch từng vé.
      const paid: number[] = [];
      for (const o of olds) {
        const pays = await tx.ticketPayment.findMany({ where: { ticket_id: o.id }, select: { kind: true, amount: true } });
        paid.push(Math.max(0, pays.reduce((s, p) => s + (['deposit', 'payment', 'transfer_in'].includes(p.kind) ? p.amount : -p.amount), 0)));
      }
      const moved = paid.reduce((s, x) => s + x, 0);
      const even = Math.floor(moved / made.length);
      const share = made.map((_, j) => even + (j === 0 ? moved - even * made.length : 0));
      const pairIn = new Map<bigint, bigint>(); // vé mới → dòng transfer_in đầu tiên (gắn lịch sử)
      let oi = 0;
      for (const [j, nt] of made.entries()) {
        let need = share[j];
        while (need > 0 && oi < olds.length) {
          const take = Math.min(need, paid[oi]);
          if (take > 0) {
            const pair = await movePair(tx, a, olds[oi].id, nt.id, take, open?.id ?? null);
            if (pair && !pairIn.has(nt.id)) pairIn.set(nt.id, pair.inn.id);
            paid[oi] -= take;
            need -= take;
          }
          if (paid[oi] === 0) oi++;
        }
      }
      const total = b.unit_price * seats.length;
      const payOf = new Map<bigint, bigint | null>();
      for (const [j, nt] of made.entries()) {
        const diff = b.unit_price - share[j];
        const p = diff > 0 ? await pay(tx, a, nt.id, 'payment', diff, b.payment_method, open?.id ?? null) : diff < 0 ? await pay(tx, a, nt.id, 'refund', -diff, b.payment_method, open?.id ?? null, 'Đổi chỉ định xe Rước liền') : null;
        payOf.set(nt.id, p?.id ?? pairIn.get(nt.id) ?? null);
      }

      if (olds.length) {
        for (const [i, o] of olds.entries()) {
          await tx.ticket.update({ where: { id: o.id }, data: { status: 'transferred', updated_at: new Date() } });
          if (made[i]) await shuttleOnTransfer(tx, o.id, made[i].id); // vé đầu mang theo khách Rước liền (pickup_request.ticket_id), các vé sau mang theo dòng chặng
        }
        for (const nt of made.slice(olds.length)) await cloneShuttleLegs(tx, made[0].id, nt.id, a.userId); // nhiều ghế hơn trước: vé thêm đi cùng tài xế với vé đầu
      } else {
        await tx.shuttleAssignment.updateMany({ where: { pickup_request_id: pr.id }, data: { ticket_id: made[0].id, pickup_request_id: null } });
        await tx.pickupRequest.update({ where: { id: pr.id }, data: { ticket_id: made[0].id } });
        await settleShuttle(tx, made[0].id); // vé sold + chặng đón có tài xế → Đã đón ngay (TC-11)
        for (const nt of made.slice(1)) await cloneShuttleLegs(tx, made[0].id, nt.id, a.userId); // tài xế đã gán cho khách chờ áp cho mọi vé của nhóm (chép SAU khi vé đầu đã tính trạng thái để giờ đón giống nhau)
      }
      const log = await logTicket(tx, a, 'assign_pickup', made[0].id, `Chỉ định xe Rước liền ${pr.customer_name}: vé ${made.map((t) => t.ticket_no).join(', ')} (${codes.join(', ')}) phơi ${trip.name}`, { pickup_request_id: Number(pr.id), trip_id: Number(trip.id), seats: codes, amount: total, from_ticket: num(old?.id), from_tickets: olds.map((o) => Number(o.id)) });
      for (const nt of made) await snapshotTicket(tx, a, nt.id, 'assign_pickup', { payment: payOf.get(nt.id) ?? null, log });
      for (const o of olds) await snapshotTicket(tx, a, o.id, 'assign_pickup', { log });
      return { ticket_id: Number(made[0].id), ticket_no: made[0].ticket_no, tickets: made.map((t) => ({ ticket_id: Number(t.id), ticket_no: t.ticket_no, seat_codes: [t.seat_code] })) };
    });
  }

  // ---------- GHI: chặng ----------

  /** fn_update_shuttle (transship_assign): gán / đổi / bỏ tài xế và xe hàng loạt; trạng thái TỰ CẬP NHẬT (TC-21 d). */
  async updateLegs(ctx: AuthCtx, b: UpdateLegsBody) {
    this.need(ctx, ['transship_assign']);
    const vis = await visibleStationIds(this.db, ctx);
    return this.run(ctx, async (tx, a) => {
      if (!b.clear_driver && b.driver_id == null && b.vehicle_id == null) throw invalid('VALIDATION_ERROR', 'Chọn tài xế hoặc xe để cập nhật.');
      if (b.driver_id != null && !(await tx.employee.count({ where: { id: BigInt(b.driver_id), type: { code: 'shuttle_driver' }, status_code: 'working' } }))) throw invalid('VALIDATION_ERROR', 'Tài xế không hợp lệ.');
      if (b.vehicle_id != null && !(await tx.vehicle.count({ where: { id: BigInt(b.vehicle_id), is_active: true, type: { scope: 'shuttle' } } }))) throw invalid('VALIDATION_ERROR', 'Xe không hợp lệ.');
      const now = new Date();
      for (const it of b.items) {
        const tg = await this.target(tx, vis, it);
        if (!tg.ticketLive && !b.clear_driver) throw invalid('VALIDATION_ERROR', 'Vé đã hủy, không gán tài xế được.');
        const row = await this.ensureRow(tx, tg, it.leg, a.userId);
        if (b.clear_driver && row.status === 'done') throw invalid('VALIDATION_ERROR', 'Chặng đã hoàn tất — chỉ đổi được sang tài xế khác, không bỏ được tài xế.');
        const driver_id = b.clear_driver ? null : b.driver_id != null ? BigInt(b.driver_id) : row.driver_id;
        const vehicle_id = b.clear_driver ? null : b.vehicle_id != null ? BigInt(b.vehicle_id) : row.vehicle_id;
        const s = settleLeg(it.leg, { status: row.status as 'waiting', driver_id, started_at: row.started_at, completed_at: row.completed_at }, tg.ticketSold, now);
        await tx.shuttleAssignment.update({
          where: { id: row.id },
          data: { driver_id, vehicle_id, ...s, updated_at: now, updated_by: a.userId },
        });
        if (driver_id !== row.driver_id || vehicle_id !== row.vehicle_id) {
          await this.logShuttle(tx, ctx, 'shuttle_set_driver', row.id, `${b.clear_driver ? 'Bỏ' : 'Gán / đổi'} tài xế chặng ${it.leg === 'pickup' ? 'đón' : 'trả'}`, {
            leg: it.leg, before: { driver_id: num(row.driver_id), vehicle_id: num(row.vehicle_id) }, after: { driver_id: num(driver_id), vehicle_id: num(vehicle_id) },
          });
        }
      }
      return null;
    });
  }

  /** print_transship_ticket: ghi giờ bấm "In vé trung chuyển" vào cột "In lúc" (chặng đón hoặc trả); in lại thì ghi đè; vé hủy bỏ qua. */
  async printTickets(ctx: AuthCtx, b: PrintTicketsBody) {
    this.need(ctx, ['print_transship_ticket']);
    const vis = await visibleStationIds(this.db, ctx);
    return this.run(ctx, async (tx, a) => {
      const now = new Date();
      for (const it of b.items) {
        const tg = await this.target(tx, vis, it);
        if (!tg.ticketLive) continue;
        const row = await this.ensureRow(tx, tg, it.leg, a.userId);
        await tx.shuttleAssignment.update({ where: { id: row.id }, data: { ticket_printed_at: now, updated_at: now, updated_by: a.userId } });
        await this.logShuttle(tx, ctx, 'shuttle_print_ticket', row.id, `In vé trung chuyển (chặng ${it.leg === 'pickup' ? 'đón' : 'trả'})`, { leg: it.leg, printed_at: now.toISOString() });
      }
      return null;
    });
  }

  // Sửa một ghi chú của chặng (driver_note cần transship_assign; office_note cần quyền vào màn): ghi nhật ký giờ sửa; office_note do người KHÔNG có transship_assign ghi thì sinh thông báo cho điều hành (TC-20).
  private async setNote(ctx: AuthCtx, t: Ref & { leg: Leg }, col: 'driver_note' | 'office_note', value: string) {
    this.need(ctx, col === 'driver_note' ? ['transship_assign'] : VIEW_KEYS);
    const vis = await visibleStationIds(this.db, ctx);
    return this.run(ctx, async (tx, a) => {
      const tg = await this.target(tx, vis, t);
      const row = await this.ensureRow(tx, tg, t.leg, a.userId);
      const next = blankToNull(value);
      if ((row[col] ?? null) === next) return null;
      await tx.shuttleAssignment.update({ where: { id: row.id }, data: { [col]: next, updated_at: new Date(), updated_by: a.userId } });
      await this.logShuttle(tx, ctx, 'shuttle_edit_note', row.id, `Sửa ${col === 'driver_note' ? 'ghi chú tài xế' : 'ghi chú Phòng vé'}`, { column: col, leg: t.leg, before: row[col], after: next });
      // TC-20 dạng 1: nhân viên tổng đài / Phòng vé (KHÔNG có transship_assign) ghi note → thông báo cho điều hành; điều hành ghi thì không (dạng 2).
      if (col === 'office_note' && next && !this.has(ctx, 'transship_assign')) {
        await tx.shuttleNotice.create({ data: { ...(tg.ticketId != null ? { ticket_id: tg.ticketId } : { pickup_request_id: tg.pickupId }), leg: t.leg, phone: tg.phone, note_snapshot: next, station_id: a.stationId, created_by: a.userId } });
      }
      return null;
    });
  }
  driverNote = (ctx: AuthCtx, b: DriverNoteBody) => this.setNote(ctx, b, 'driver_note', b.driver_note);
  officeNote = (ctx: AuthCtx, b: OfficeNoteBody) => this.setNote(ctx, b, 'office_note', b.office_note);

  // ---------- GHI: xe đã Gán, thông báo, In rước ----------

  /** TC-22: nút "Gán" — upsert xe gợi ý của tài xế (dùng chung mọi người, không hết hạn). */
  async setDriverVehicle(ctx: AuthCtx, driverId: number, b: DriverVehicleBody) {
    this.need(ctx, ['transship_assign']);
    return this.run(ctx, async (tx, a) => {
      if (!(await tx.employee.count({ where: { id: BigInt(driverId), type: { code: 'shuttle_driver' }, status_code: 'working' } }))) throw invalid('VALIDATION_ERROR', 'Tài xế không hợp lệ.');
      if (!(await tx.vehicle.count({ where: { id: BigInt(b.vehicle_id), is_active: true, type: { scope: 'shuttle' } } }))) throw invalid('VALIDATION_ERROR', 'Xe không hợp lệ.');
      const data = { vehicle_id: BigInt(b.vehicle_id), updated_by: a.userId, updated_at: new Date() };
      await tx.shuttleDriverVehicle.upsert({ where: { driver_id: BigInt(driverId) }, create: { driver_id: BigInt(driverId), ...data }, update: data });
      return null;
    });
  }
  // "Bỏ ghi nhớ": xóa xe đã Gán của tài xế; tài xế quay về xe mặc định ở Quản lý xe.
  async clearDriverVehicle(ctx: AuthCtx, driverId: number) {
    this.need(ctx, ['transship_assign']);
    await this.db.shuttleDriverVehicle.deleteMany({ where: { driver_id: BigInt(driverId) } });
    return null;
  }

  // Người gọi đóng một thông báo của riêng mình (shuttle_notice_dismissals); thông báo không bị xóa, người khác vẫn thấy.
  async dismissNotice(ctx: AuthCtx, id: number) {
    this.need(ctx, ['transship_assign']);
    if (!(await this.db.shuttleNotice.count({ where: { id: BigInt(id) } }))) throw notFound('Không tìm thấy thông báo.');
    await this.db.shuttleNoticeDismissal.createMany({ data: [{ notice_id: BigInt(id), user_id: ctx.userId }], skipDuplicates: true });
    return null;
  }

  /** fn_save_print_batch (print_transship_list, TC-24): chỉ ghi giờ HH:MM hiện ở đầu trang, không gắn khách. */
  async savePrintBatch(ctx: AuthCtx, b: PrintBatchBody) {
    this.need(ctx, ['print_transship_list']);
    return this.run(ctx, async (tx, a) => {
      const r = await tx.pickupPrintBatch.create({ data: { print_date: new Date(today()), label_time: b.label_time, station_id: a.stationId, created_by: a.userId } });
      return { print_batch_id: Number(r.id) };
    });
  }
  // Ẩn đợt In rước với MỌI người (đặt dismissed_at / dismissed_by); không xóa dòng.
  async dismissPrintBatch(ctx: AuthCtx, id: number) {
    this.need(ctx, ['print_transship_list']);
    const r = await this.db.pickupPrintBatch.updateMany({ where: { id: BigInt(id), dismissed_at: null }, data: { dismissed_at: new Date(), dismissed_by: ctx.userId } });
    if (!r.count && !(await this.db.pickupPrintBatch.count({ where: { id: BigInt(id) } }))) throw notFound('Không tìm thấy đợt In rước.');
    return null;
  }
}

const id = () => new IdPipe(MAX_ID);

/** Quyền do service kiểm theo ma trận ERD_Trungchuyen nên controller chỉ cần đăng nhập (@AnyStaff). */
@Controller('transship')
@AnyStaff()
@UseInterceptors(NotifyChangeInterceptor)
export class TransshipController {
  constructor(private readonly s: TransshipService) {}

  // GET /transship/rows?date= — danh sách điều phối (mỗi khách một dòng).
  // GET /transship/options — tài xế, xe, trạm, xe đã Gán.
  // GET /transship/print-banner — giờ In rước mới nhất chưa ẩn.
  // GET /transship/notices — thông báo ghi chú Phòng vé cho điều hành.
  @Get('rows') rows(@Auth() ctx: AuthCtx, @Query() q: RowsQuery) { return this.s.rows(ctx, q); }
  @Get('print-banner') banner(@Auth() ctx: AuthCtx) { return this.s.printBanner(ctx); }
  @Get('notices') notices(@Auth() ctx: AuthCtx) { return this.s.notices(ctx); }
  @Get('options') options(@Auth() ctx: AuthCtx) { return this.s.options(ctx); }

  // POST /transship/pickups — nhập khách Rước liền.
  // PATCH /transship/pickups/:id — sửa khách Rước liền còn chờ.
  // POST /transship/print-batches/:id/dismiss — ẩn giờ In rước.
  // POST /transship/pickups/:id/assign — chỉ định / đổi chỉ định xe (bán vé).
  // POST /transship/print-batches — In rước (ghi giờ).
  // POST /transship/legs/update — gán / đổi / bỏ tài xế + xe hàng loạt.
  // POST /transship/notices/:id/dismiss — đóng thông báo (riêng người gọi).
  // PATCH /transship/legs/driver-note — ghi chú tài xế.
  // DELETE /transship/driver-vehicles/:id — Bỏ ghi nhớ xe đã Gán.
  // PATCH /transship/legs/office-note — ghi chú Phòng vé.
  // PUT /transship/driver-vehicles/:id — nút Gán xe cho tài xế.
  @Post('pickups') createPickup(@Auth() ctx: AuthCtx, @Body() b: PickupBody) { return this.s.createPickup(ctx, b); }
  @Patch('pickups/:id') editPickup(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: UpdatePickupBody) { return this.s.updatePickup(ctx, i, b); }
  @Post('pickups/:id/assign') @HttpCode(200) assign(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: AssignBody) { return this.s.assignPickup(ctx, i, b); }
  @Post('legs/update') @HttpCode(200) update(@Auth() ctx: AuthCtx, @Body() b: UpdateLegsBody) { return this.s.updateLegs(ctx, b); }
  @Post('legs/print-tickets') @HttpCode(200) printTickets(@Auth() ctx: AuthCtx, @Body() b: PrintTicketsBody) { return this.s.printTickets(ctx, b); }
  @Patch('legs/driver-note') driverNote(@Auth() ctx: AuthCtx, @Body() b: DriverNoteBody) { return this.s.driverNote(ctx, b); }
  @Patch('legs/office-note') officeNote(@Auth() ctx: AuthCtx, @Body() b: OfficeNoteBody) { return this.s.officeNote(ctx, b); }
  @Put('driver-vehicles/:id') setDv(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: DriverVehicleBody) { return this.s.setDriverVehicle(ctx, i, b); }
  @Delete('driver-vehicles/:id') clearDv(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.clearDriverVehicle(ctx, i); }
  @Post('notices/:id/dismiss') @HttpCode(200) dismissNotice(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.dismissNotice(ctx, i); }
  @Post('print-batches') savePrint(@Auth() ctx: AuthCtx, @Body() b: PrintBatchBody) { return this.s.savePrintBatch(ctx, b); }
  @Post('print-batches/:id/dismiss') @HttpCode(200) dismissPrint(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.dismissPrintBatch(ctx, i); }
}
