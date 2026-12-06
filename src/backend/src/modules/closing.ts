// Module Kết phơi (= Đóng băng) + Kết ca của Phòng vé (giai đoạn 3) — bám Plan/ERD_KetPhoi và Plan/ERD_KetCa; hợp đồng ở src/frontend/entities/closing/api/closingApi.ts.
// Mọi thao tác ghi = MỘT giao dịch: người thao tác + trạm lấy từ phiên (client không gửi), kiểm khóa quyền và trạng thái phơi, khóa dòng trip FOR UPDATE (các hàm ghi vé
// khóa FOR SHARE ở trigger booking_assert_trip_open nên không chen vào giữa lúc chụp số), ghi activity_logs. CHECK / trigger ở migration *_closing là lớp phòng thủ thứ hai.
import { Body, Controller, Get, HttpCode, HttpException, Injectable, Param, Patch, Post, Query, UseInterceptors } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Prisma } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { ActivityService } from '../common/activity';
import { ApiError, conflict, forbidden, invalid, notFound } from '../common/api-error';
import { AnyStaff, Auth, AuthCtx, RequirePermission } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { visibleStationIds } from '../common/hr-access';
import { NotifyChangeInterceptor } from '../common/realtime';
import { SIGNED, Summary, advanceRows, bookedRows, capturePart, computeSummary, confirmShiftCore, payBase, shiftStartAt, soldRows, stationOfUser, sumParts, writeTripClosing } from '../common/closing-core';
import {
  actualError, advanceGivenError, advanceReturnError, combineTotals, expensesError, isZeroTotals, normalizeLegacyShift, pendingReason, shiftVisibility, tripLabelOf,
} from '../common/closing-rules';
import { tripCode } from '../common/trip-rules';

const MAX_MONEY = 2_000_000_000;
const MAX_ACTUAL = 1_000_000_000_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const hms = (d: Date) => d.toISOString().slice(11, 19);
const blank = (s: string | null | undefined) => (s?.trim() ? s.trim() : null);

// ---------- DTO ----------

class DepartBody {
  @IsInt() @Min(0) @Max(MAX_MONEY) advance_amount: number;
}
class ReopenBody {
  @IsString() @MaxLength(500) reason: string;
}
class FreezeBody {
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
class ReturnBody {
  @IsInt() @Min(0) @Max(MAX_MONEY) returned_amount: number;
  @IsOptional() @IsString() @MaxLength(500) shortfall_reason?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
class GivenBody {
  @IsInt() @Min(0) @Max(MAX_MONEY) advance_amount: number;
}
class ExpenseBody {
  @IsString() @MaxLength(500) reason: string;
  @IsInt() @Min(1) @Max(MAX_MONEY) amount: number;
  @IsOptional() @IsString() @MaxLength(200) approver?: string | null;
}
class ShiftBody {
  @IsInt() @Min(-MAX_ACTUAL) @Max(MAX_ACTUAL) actual_cash: number;
  @IsInt() @Min(-MAX_ACTUAL) @Max(MAX_ACTUAL) actual_transfer: number;
  @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ExpenseBody) expenses: ExpenseBody[];
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  @IsOptional() @IsString() @MaxLength(40) on_behalf_of_user_id?: string | null;
}
class MigrateBody {
  @IsArray() @ArrayMaxSize(5000) records: unknown[];
  /** Có giá trị: đặt shift_closing_start_at (S12 a) — ISO; bỏ trống = không đổi mốc. */
  @IsOptional() @IsString() @MaxLength(40) set_start_at?: string | null;
}
class ReportQuery {
  @IsOptional() @IsString() @MaxLength(40) user_id?: string;
}

/** Lỗi DB (trigger / CHECK) → 422 tiếng Việt; tranh chấp đồng thời → 409. */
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

interface Who {
  ctx: AuthCtx;
  userId: string;
  stationId: bigint;
}

interface UserInfo {
  user_id: string;
  is_active: boolean;
  is_root: boolean;
  name: string;
  code: string;
  employee_id: bigint | null;
  status_code: string | null;
  locks_account: boolean | null;
  station_id: bigint | null;
  station_name: string | null;
}

// Dịch vụ Kết phơi + Kết ca: vòng đời phơi (Khởi hành, Re-open, Đóng băng, tiền ứng) và kết ca của một nhân viên.
@Injectable()
export class ClosingService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // ---------- nền ----------

  /** Một giao dịch ghi; người thao tác + trạm lấy từ phiên. */
  private async run<T>(ctx: AuthCtx, fn: (tx: Db, w: Who) => Promise<T>): Promise<T> {
    try {
      return await this.db.$transaction(
        async (tx) => {
          const stationId = await stationOfUser(tx, ctx);
          if (stationId == null) throw forbidden('Tài khoản chưa có trạm làm việc chính, không thao tác được.');
          return fn(tx, { ctx, userId: ctx.userId, stationId });
        },
        { timeout: 30_000 },
      );
    } catch (e) {
      throw dbError(e);
    }
  }

  private has = (ctx: AuthCtx, key: string) => ctx.isAdmin || ctx.permissions.includes(key);
  private need(ctx: AuthCtx, keys: readonly string[]) {
    if (!keys.some((k) => this.has(ctx, k))) throw forbidden(`Bạn không có quyền thực hiện thao tác này (cần ${keys.join(' hoặc ')}).`);
  }

  private async log(tx: Db, w: Who, event: string, entity: string, entityId: bigint | string, summary: string, detail: object = {}) {
    await this.activity.log(w.ctx, { category: 'admin', event_type: event, entity, entity_id: String(entityId), summary, detail }, tx);
  }

  /** Tên hiển thị của các user_id (tên nhân viên → tên hiển thị admin gốc → tên đăng nhập). */
  private async names(db: Db, ids: (string | null | undefined)[]) {
    const uniq = [...new Set(ids.filter((x): x is string => !!x))];
    if (!uniq.length) return new Map<string, string>();
    const rows = await db.$queryRaw<{ user_id: string; name: string }[]>`
      SELECT u.user_id::text AS user_id, COALESCE(e.full_name, u.display_name, u.username::text) AS name FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.user_id = ANY(${uniq}::uuid[])`;
    return new Map(rows.map((r) => [r.user_id, r.name]));
  }

  private async setting(db: Db, key: string, fallback: string) {
    return (await db.appSetting.findUnique({ where: { key } }))?.value ?? fallback;
  }
  private async hours(db: Db, key: string) {
    const n = Number(await this.setting(db, key, '72'));
    return Number.isFinite(n) && n > 0 ? n : 72;
  }
  private startAt = (db: Db) => shiftStartAt(db);

  // ---------- phơi: đọc ----------

  /** Phơi thật (không phải phơi mẫu), 404 nếu không có. Lấy kèm nhãn tuyến, biển số, tài xế, phụ xe HIỆN TẠI. */
  private async tripInfo(db: Db, id: number, lock = false) {
    if (lock) await db.$queryRaw`SELECT id FROM trips WHERE id = ${BigInt(id)} AND NOT is_template FOR UPDATE`;
    const t = await db.trip.findFirst({ where: { id: BigInt(id), is_template: false } });
    if (!t) throw notFound('Không tìm thấy phơi xe.');
    const [route, vehicle, driver, helper] = await Promise.all([
      t.route_id == null ? null : db.route.findUnique({ where: { id: t.route_id }, select: { label: true } }),
      t.vehicle_id == null ? null : db.vehicle.findUnique({ where: { id: t.vehicle_id }, select: { plate: true } }),
      t.driver_id == null ? null : db.employee.findUnique({ where: { id: t.driver_id }, select: { full_name: true } }),
      t.helper_id == null ? null : db.employee.findUnique({ where: { id: t.helper_id }, select: { full_name: true } }),
    ]);
    return { trip: t, label: tripLabelOf(hms(t.departure_time), route?.label ?? t.name), plate: vehicle?.plate ?? '', driver: driver?.full_name ?? '', helper: helper?.full_name ?? '' };
  }

  private summaryRow(s: Summary) {
    return { totals: s.totals, stations: s.stations, denominations: s.denominations, roadside: s.roadside };
  }

  /** Số liệu cả phơi SAU Đóng băng = trip_closing + 3 bảng con (tổng thực tế, P7). */
  private async frozenSummary(db: Db, tripId: bigint): Promise<Summary> {
    const c = await db.tripClosing.findUniqueOrThrow({ where: { trip_id: tripId } });
    const names = new Map((await db.station.findMany({ select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    const [stations, denoms, guests] = await Promise.all([
      db.tripClosingStation.findMany({ where: { trip_closing_id: c.id }, orderBy: { station_id: 'asc' } }),
      db.tripClosingDenomination.findMany({ where: { trip_closing_id: c.id }, orderBy: [{ station_id: 'asc' }, { category: 'asc' }, { unit_price: 'asc' }] }),
      db.tripClosingRoadsideGuest.findMany({ where: { trip_closing_id: c.id }, orderBy: { id: 'asc' } }),
    ]);
    return {
      totals: {
        ticket_count: c.ticket_count, passenger_count: c.passenger_count, total_amount: c.total_amount, paid_amount: c.paid_amount, unpaid_amount: c.unpaid_amount,
        agent_ticket_count: c.agent_ticket_count, agent_amount: c.agent_amount, cash_amount: c.cash_amount, transfer_amount: c.transfer_amount,
        station_ticket_count: c.station_ticket_count, roadside_passenger_count: c.roadside_passenger_count,
      },
      stations: stations.map((s) => ({ station_id: Number(s.station_id), station_name: names.get(s.station_id) ?? '', ticket_count: s.ticket_count, passenger_count: s.passenger_count, amount: s.amount })),
      denominations: denoms.map((d) => ({
        station_id: Number(d.station_id), station_name: names.get(d.station_id) ?? '', category: d.category as 'FARE', unit_price: d.unit_price, seat_count: d.seat_count, amount: d.amount,
      })),
      roadside: guests.map((g) => ({
        customer_name: g.customer_name, phone: g.phone, first_stop: g.first_stop, last_stop: g.last_stop, pickup_location: g.pickup_location, seat_count: g.seat_count,
        seat_codes: g.seat_codes ? g.seat_codes.split(', ') : [], amount: g.amount, is_agent_ticket: g.is_agent_ticket,
      })),
    };
  }

  /** Lý do chưa Khởi hành được (rỗng = được). */
  private blockReason(i: { trip: { status: string }; plate: string; driver: string }, departed: boolean) {
    if (departed) return 'Chuyến này đã khởi hành rồi.';
    if (i.trip.status === 'cancelled') return 'Phơi đã hủy, không khởi hành được.';
    if (!i.plate) return 'Chưa chỉ định xe — chỉ định biển số trước khi khởi hành.';
    if (!i.driver) return 'Chưa chọn tài xế — chọn tài xế trước khi khởi hành.';
    return '';
  }

  /** GET depart-preview: xem trước phơi ngay trước khi Khởi hành (số liệu tính sống). */
  async departPreview(id: number) {
    const i = await this.tripInfo(this.db, id);
    const departed = (await this.db.tripManifest.findUnique({ where: { trip_id: i.trip.id }, select: { trip_id: true } })) != null;
    return {
      trip_id: id, trip_label: i.label, plate: i.plate, driver_name: i.driver, helper_name: i.helper, depart_date: ymd(i.trip.trip_date), depart_time: hms(i.trip.departure_time),
      block_reason: this.blockReason(i, departed), summary: this.summaryRow(await computeSummary(this.db, i.trip.id, null)),
    };
  }

  /** GET manifest: trip_manifest + các phần + số liệu cả phơi (tạm tính sống trước Đóng băng; trip_closing sau Đóng băng). 404 NOT_DEPARTED nếu chưa khởi hành. */
  async manifest(ctx: AuthCtx, id: number) {
    const i = await this.tripInfo(this.db, id);
    const m = await this.db.tripManifest.findUnique({ where: { trip_id: i.trip.id } });
    if (!m) throw new ApiError(404, 'NOT_DEPARTED', 'Phơi chưa khởi hành — chưa có phơi.');
    const [summary, parts, reopens, ret, closing, given] = await Promise.all([
      m.frozen_at ? this.frozenSummary(this.db, i.trip.id) : computeSummary(this.db, i.trip.id, null),
      this.db.tripPart.findMany({ where: { trip_id: i.trip.id }, orderBy: { id: 'asc' } }),
      this.db.tripReopenEvent.findMany({ where: { trip_id: i.trip.id }, orderBy: { seq: 'asc' } }),
      this.db.tripAdvanceReturn.findUnique({ where: { trip_id: i.trip.id } }),
      this.db.tripClosing.findUnique({ where: { trip_id: i.trip.id }, select: { note: true } }),
      this.db.tripAdvanceGivenLog.findFirst({ where: { trip_id: i.trip.id }, orderBy: { revision: 'desc' } }),
    ]);
    const nm = await this.names(this.db, [m.created_by, m.frozen_by, ret?.received_by, given?.changed_by, ...parts.map((p) => p.captured_by), ...reopens.map((r) => r.opened_by)]);
    const seqOf = new Map(reopens.map((r) => [r.id, r.seq]));
    const n = (u: string | null | undefined) => (u ? nm.get(u) ?? null : null);
    return {
      trip_id: id, trip_label: i.label, plate: m.plate ?? i.plate, driver_name: m.driver_name ?? i.driver, helper_name: m.helper_name ?? i.helper,
      depart_date: ymd(i.trip.trip_date), depart_time: hms(i.trip.departure_time), status: m.status, departed_by_name: n(m.created_by), departed_at: iso(m.created_at),
      frozen_at: iso(m.frozen_at), frozen_by_name: n(m.frozen_by), frozen_note: closing?.note ?? null, summary: this.summaryRow(summary),
      parts: parts.map((p) => ({
        trip_part_id: Number(p.id), part_type: p.part_type, reopen_seq: p.reopen_event_id == null ? null : seqOf.get(p.reopen_event_id) ?? null, captured_by_name: n(p.captured_by),
        captured_at: iso(p.captured_at), ticket_count: p.ticket_count, passenger_count: p.passenger_count, total_amount: p.total_amount, paid_amount: p.paid_amount,
        unpaid_amount: p.unpaid_amount, agent_ticket_count: p.agent_ticket_count, agent_amount: p.agent_amount, cash_amount: p.cash_amount, transfer_amount: p.transfer_amount,
        station_ticket_count: p.station_ticket_count, roadside_passenger_count: p.roadside_passenger_count, settled_ticket_count: p.settled_ticket_count, settled_amount: p.settled_amount,
      })),
      reopens: reopens.map((r) => ({
        reopen_event_id: Number(r.id), seq: r.seq, status: r.status, reason: r.reason, opened_by_name: n(r.opened_by), opened_at: iso(r.opened_at), closed_at: iso(r.closed_at),
      })),
      advance: {
        // Quyền của NGƯỜI ĐANG ĐĂNG NHẬP (P4, O2, O3): frontend chỉ hiện nút khi được phép, khỏi bấm rồi nhận 403.
        can_edit_given: !m.frozen_at && !ret && this.has(ctx, 'assign_depart_reopen'),
        can_edit_return: !!ret && this.has(ctx, 'assign_depart_reopen') && (m.frozen_at ? ctx.isAdmin : ctx.isAdmin || ret.received_by === ctx.userId),
        given_amount: m.advance_amount, given_revision: m.advance_revision, given_by_name: n(given?.changed_by ?? m.created_by),
        returned: ret
          ? { returned_amount: ret.returned_amount, shortfall_reason: ret.shortfall_reason, note: ret.note, received_by_name: n(ret.received_by), received_at: iso(ret.received_at), revision: ret.revision }
          : null,
      },
    };
  }

  // ---------- phơi: ghi ----------

  /** Phơi đã khởi hành, đã khóa dòng trip. Ném 409 nếu chưa khởi hành. */
  private async departedTrip(tx: Db, id: number) {
    const info = await this.tripInfo(tx, id, true);
    const m = await tx.tripManifest.findUnique({ where: { trip_id: info.trip.id } });
    if (!m) throw conflict('NOT_DEPARTED', 'Phơi chưa khởi hành.');
    return { ...info, m };
  }
  private notFrozen(m: { frozen_at: Date | null }) {
    if (m.frozen_at) throw conflict('TRIP_FROZEN', 'Phơi đã đóng băng (kết phơi) — không ghi thêm được.');
  }

  /** fn_depart_trip: ghi trip_manifest + trip_part BASE (+ theo trạm) + bản tiền ứng đã đưa số 1. */
  async depart(ctx: AuthCtx, id: number, b: DepartBody) {
    this.need(ctx, ['assign_depart_reopen']);
    const err = advanceGivenError(b.advance_amount);
    if (err) throw invalid('VALIDATION_ERROR', err);
    return this.run(ctx, async (tx, w) => {
      const i = await this.tripInfo(tx, id, true);
      const departed = (await tx.tripManifest.findUnique({ where: { trip_id: i.trip.id }, select: { trip_id: true } })) != null;
      const block = this.blockReason(i, departed);
      if (block) throw conflict(departed ? 'ALREADY_DEPARTED' : 'CANNOT_DEPART', block);
      await tx.tripManifest.create({
        data: {
          trip_id: i.trip.id, status: 'DEPARTED', trip_label: i.label, trip_date: i.trip.trip_date, departure_time: i.trip.departure_time, plate: i.plate, driver_name: i.driver,
          helper_name: i.helper || null, created_by: w.userId, advance_amount: b.advance_amount, advance_revision: 1,
        },
      });
      const base = await computeSummary(tx, i.trip.id, null);
      await capturePart(tx, { tripId: i.trip.id, type: 'BASE', by: w.userId, stationId: w.stationId, summary: base });
      await tx.tripAdvanceGivenLog.create({ data: { trip_id: i.trip.id, revision: 1, advance_amount: b.advance_amount, changed_by: w.userId, station_id: w.stationId } });
      await this.log(tx, w, 'depart', 'trip', i.trip.id, `Khởi hành phơi ${tripCode(id)} (${i.label}), tiền ứng ${b.advance_amount.toLocaleString('vi-VN')}đ`, { advance_amount: b.advance_amount, ticket_count: base.totals.ticket_count });
      return null;
    });
  }

  /** fn_open_reopen: mỗi lần một Re-open (assign_depart_reopen HOẶC edit_after_departure). */
  async openReopen(ctx: AuthCtx, id: number, b: ReopenBody) {
    this.need(ctx, ['assign_depart_reopen', 'edit_after_departure']);
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do mở lại xe.');
    return this.run(ctx, async (tx, w) => {
      const { trip, m } = await this.departedTrip(tx, id);
      this.notFrozen(m);
      if (await tx.tripReopenEvent.findFirst({ where: { trip_id: trip.id, status: 'OPEN' }, select: { id: true } })) throw conflict('REOPEN_OPEN', 'Đang có một lần Re-open chưa đóng.');
      const seq = ((await tx.tripReopenEvent.aggregate({ where: { trip_id: trip.id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
      const ev = await tx.tripReopenEvent.create({ data: { trip_id: trip.id, seq, status: 'OPEN', reason, opened_at: new Date(), opened_by: w.userId } });
      await tx.tripManifest.update({ where: { trip_id: trip.id }, data: { status: 'REOPEN' } });
      await this.log(tx, w, 'open_reopen', 'trip', trip.id, `Mở Re-open lần ${seq} phơi ${tripCode(id)}: ${reason}`, { reopen_event_id: Number(ev.id), seq });
      return null;
    });
  }

  /** fn_close_reopen: đóng Re-open đang mở, chụp phần chênh (trip_part REOPEN). */
  async closeReopen(ctx: AuthCtx, id: number) {
    this.need(ctx, ['assign_depart_reopen', 'edit_after_departure']);
    return this.run(ctx, async (tx, w) => {
      const { trip, m } = await this.departedTrip(tx, id);
      this.notFrozen(m);
      const ev = await tx.tripReopenEvent.findFirst({ where: { trip_id: trip.id, status: 'OPEN' } });
      if (!ev) throw conflict('NOTHING_TO_CLOSE', 'Không có lần Re-open nào đang mở.');
      const [s] = await tx.$queryRaw<{ n: number; amount: number }[]>`
        SELECT count(*)::int AS n, COALESCE(sum(t.unit_price * (SELECT count(*) FROM trip_seats s WHERE s.ticket_id = t.id)), 0)::int AS amount
        FROM tickets t WHERE t.settled_reopen_event_id = ${ev.id} AND t.status IN ('hold', 'sold')`;
      const delta = await capturePart(tx, { tripId: trip.id, type: 'REOPEN', reopenEventId: ev.id, by: w.userId, stationId: w.stationId, settled: { count: s.n, amount: s.amount } });
      await tx.tripReopenEvent.update({ where: { id: ev.id }, data: { status: 'CLOSED', closed_at: new Date(), closed_by: w.userId } });
      await tx.tripManifest.update({ where: { trip_id: trip.id }, data: { status: 'REOPEN_CLOSED' } });
      await this.log(tx, w, 'close_reopen', 'trip', trip.id, `Đóng Re-open lần ${ev.seq} phơi ${tripCode(id)}`, { reopen_event_id: Number(ev.id), delta });
      return null;
    });
  }

  /** fn_freeze_trip: Đóng băng = Kết phơi (freeze_trip). Ghi tổng thực tế + 3 bảng con, đặt frozen_at; khóa hẳn mọi ghi vé / tiền. */
  async freeze(ctx: AuthCtx, id: number, b: FreezeBody) {
    this.need(ctx, ['freeze_trip']);
    return this.run(ctx, async (tx, w) => {
      const { trip, m } = await this.departedTrip(tx, id);
      this.notFrozen(m);
      if (await tx.tripReopenEvent.findFirst({ where: { trip_id: trip.id, status: 'OPEN' }, select: { id: true } })) throw conflict('REOPEN_OPEN', 'Còn một lần Re-open đang mở — đóng Re-open trước khi kết phơi.');
      const summary = await computeSummary(tx, trip.id, null);
      const prev = await sumParts(tx, trip.id);
      const delta = combineTotals(summary.totals, prev.totals, -1);
      if (!isZeroTotals(delta)) {
        // Dữ liệu migrate (chưa có phần gốc) được điều chỉnh bằng MỘT phần FINAL_ADJ; dữ liệu mới mà lệch thì BÁO LỖI, không tự điều chỉnh (P2).
        if (await tx.tripPart.findFirst({ where: { trip_id: trip.id, part_type: 'BASE' }, select: { id: true } })) {
          throw conflict('PART_MISMATCH', 'Số liệu phơi lệch tổng các phần đã chụp — không đóng băng được, vui lòng báo quản trị.');
        }
        await capturePart(tx, { tripId: trip.id, type: 'FINAL_ADJ', by: w.userId, stationId: w.stationId, summary });
      }
      const c = await writeTripClosing(tx, { tripId: trip.id, by: w.userId, stationId: w.stationId, summary, note: blank(b.note) });
      await this.log(tx, w, 'freeze', 'trip', trip.id, `Kết phơi (đóng băng) ${tripCode(id)}`, { trip_closing_id: Number(c.id), ...summary.totals });
      return null;
    });
  }

  /** Nhận lại tiền ứng LẦN ĐẦU (assign_depart_reopen): mọi lúc sau khởi hành, kể cả đã đóng băng. */
  async receiveAdvance(ctx: AuthCtx, id: number, b: ReturnBody) {
    this.need(ctx, ['assign_depart_reopen']);
    return this.run(ctx, async (tx, w) => {
      const { trip, m } = await this.departedTrip(tx, id);
      if (m.advance_amount <= 0) throw invalid('VALIDATION_ERROR', 'Phơi không có tiền ứng.');
      if (await tx.tripAdvanceReturn.findUnique({ where: { trip_id: trip.id }, select: { id: true } })) throw conflict('ADVANCE_RETURNED', 'Phơi này đã nhận lại tiền ứng — dùng thao tác Sửa.');
      const err = advanceReturnError(b.returned_amount, m.advance_amount, b.shortfall_reason);
      if (err) throw invalid('VALIDATION_ERROR', err);
      const r = await tx.tripAdvanceReturn.create({
        data: { trip_id: trip.id, received_by: w.userId, station_id: w.stationId, advance_amount: m.advance_amount, returned_amount: b.returned_amount, shortfall_reason: blank(b.shortfall_reason), note: blank(b.note), revision: 1 },
      });
      await tx.tripAdvanceReturnLog.create({
        data: { trip_advance_return_id: r.id, revision: 1, returned_amount: b.returned_amount, shortfall_reason: blank(b.shortfall_reason), note: blank(b.note), changed_by: w.userId, station_id: w.stationId },
      });
      await this.log(tx, w, 'receive_trip_advance', 'trip', trip.id, `Nhận lại tiền ứng phơi ${tripCode(id)}: ${b.returned_amount.toLocaleString('vi-VN')}đ / ${m.advance_amount.toLocaleString('vi-VN')}đ`, { returned_amount: b.returned_amount });
      return null;
    });
  }

  /** Sửa nhận lại tiền ứng: người nhận hoặc admin gốc khi chưa đóng băng; sau đóng băng chỉ admin gốc (P4, O2). Mỗi lần sửa tăng revision + ghi log. */
  async editReturn(ctx: AuthCtx, id: number, b: ReturnBody) {
    this.need(ctx, ['assign_depart_reopen']);
    return this.run(ctx, async (tx, w) => {
      const { trip, m } = await this.departedTrip(tx, id);
      const r = await tx.tripAdvanceReturn.findUnique({ where: { trip_id: trip.id } });
      if (!r) throw conflict('NOT_FOUND', 'Phơi chưa nhận lại tiền ứng.');
      if (m.frozen_at ? !ctx.isAdmin : !(ctx.isAdmin || r.received_by === w.userId)) {
        throw forbidden(m.frozen_at ? 'Sau khi kết phơi chỉ admin gốc sửa được nhận lại tiền ứng.' : 'Chỉ người nhận lại tiền ứng hoặc admin gốc sửa được.');
      }
      const err = advanceReturnError(b.returned_amount, r.advance_amount, b.shortfall_reason);
      if (err) throw invalid('VALIDATION_ERROR', err);
      const reason = blank(b.shortfall_reason);
      const note = blank(b.note);
      if (b.returned_amount === r.returned_amount && reason === r.shortfall_reason && note === r.note) throw invalid('VALIDATION_ERROR', 'Không có thay đổi nào để lưu.');
      const revision = r.revision + 1;
      await tx.tripAdvanceReturn.update({ where: { id: r.id }, data: { returned_amount: b.returned_amount, shortfall_reason: reason, note, revision, updated_at: new Date(), updated_by: w.userId } });
      await tx.tripAdvanceReturnLog.create({
        data: { trip_advance_return_id: r.id, revision, returned_amount: b.returned_amount, shortfall_reason: reason, note, changed_by: w.userId, station_id: w.stationId },
      });
      await this.log(tx, w, 'edit_trip_advance', 'trip', trip.id, `Sửa nhận lại tiền ứng phơi ${tripCode(id)}: ${r.returned_amount.toLocaleString('vi-VN')}đ → ${b.returned_amount.toLocaleString('vi-VN')}đ`, { revision, from: r.returned_amount, to: b.returned_amount });
      return null;
    });
  }

  /** Sửa tiền ứng ĐÃ ĐƯA: khi chưa đóng băng và chưa có dòng nhận lại (khóa vĩnh viễn từ khi đã nhận lại, kể cả admin gốc — O3). */
  async editGiven(ctx: AuthCtx, id: number, b: GivenBody) {
    this.need(ctx, ['assign_depart_reopen']);
    const err = advanceGivenError(b.advance_amount);
    if (err) throw invalid('VALIDATION_ERROR', err);
    return this.run(ctx, async (tx, w) => {
      const { trip, m } = await this.departedTrip(tx, id);
      this.notFrozen(m);
      if (await tx.tripAdvanceReturn.findUnique({ where: { trip_id: trip.id }, select: { id: true } })) {
        throw conflict('ADVANCE_RETURNED', 'Đã nhận lại tiền ứng — tiền ứng đã đưa bị khóa vĩnh viễn, không sửa được nữa.');
      }
      if (b.advance_amount === m.advance_amount) throw invalid('VALIDATION_ERROR', 'Không có thay đổi nào để lưu.');
      const revision = m.advance_revision + 1;
      await tx.tripManifest.update({ where: { trip_id: trip.id }, data: { advance_amount: b.advance_amount, advance_revision: revision } });
      await tx.tripAdvanceGivenLog.create({ data: { trip_id: trip.id, revision, advance_amount: b.advance_amount, changed_by: w.userId, station_id: w.stationId } });
      await this.log(tx, w, 'edit_trip_advance_given', 'trip', trip.id, `Sửa tiền ứng đã đưa phơi ${tripCode(id)}: ${m.advance_amount.toLocaleString('vi-VN')}đ → ${b.advance_amount.toLocaleString('vi-VN')}đ`, { revision, from: m.advance_amount, to: b.advance_amount });
      return null;
    });
  }

  // ---------- kết ca: đọc ----------

  private async userInfo(db: Db, userId: string): Promise<UserInfo | null> {
    if (!UUID.test(userId)) return null;
    const [r] = await db.$queryRaw<UserInfo[]>`
      SELECT u.user_id::text AS user_id, u.is_active, u.is_root, COALESCE(e.full_name, u.display_name, u.username::text) AS name, COALESCE(e.employee_code, 'ADMIN') AS code, e.id AS employee_id,
             e.status_code, s.locks_account, st.id AS station_id, st.name AS station_name
      FROM users u
      LEFT JOIN employees e ON e.id = u.employee_id
      LEFT JOIN employment_statuses s ON s.code = e.status_code
      LEFT JOIN employee_stations es ON es.employee_id = e.id AND es.is_primary AND es.valid_to IS NULL
      LEFT JOIN stations st ON st.id = CASE WHEN u.is_root THEN (SELECT id FROM stations WHERE is_system LIMIT 1) ELSE es.station_id END
      WHERE u.user_id = ${userId}::uuid`;
    return r ?? null;
  }

  /** Người được xem / kết ca: chính mình, hoặc (admin gốc) nhân viên bị khóa / nghỉ việc (S13). */
  private async target(ctx: AuthCtx, userId: string | null | undefined): Promise<{ u: UserInfo; onBehalf: boolean }> {
    const id = userId || ctx.userId;
    const u = await this.userInfo(this.db, id);
    if (!u) throw notFound('Không tìm thấy nhân viên.');
    if (u.user_id === ctx.userId) return { u, onBehalf: false };
    if (!ctx.isAdmin) throw forbidden('Chỉ admin gốc mới xem / kết ca thay cho nhân viên khác.');
    if (!pendingReason(u)) throw forbidden('Chỉ kết ca thay cho tài khoản đã bị khóa hoặc nhân viên đã nghỉ việc.');
    return { u, onBehalf: true };
  }

  /** GET shift/report: báo cáo SỐNG — mọi dòng chưa đếm của MỘT nhân viên (S1–S5, S7). */
  async shiftReport(ctx: AuthCtx, q: ReportQuery) {
    const { u, onBehalf } = await this.target(ctx, q.user_id);
    const start = await this.startAt(this.db);
    const names = new Map((await this.db.station.findMany({ select: { id: true, name: true } })).map((s) => [Number(s.id), s.name]));
    const last = await this.db.shiftClosing.findFirst({ where: { user_id: u.user_id, is_legacy: false }, orderBy: { closed_at: 'desc' }, select: { closed_at: true } });
    const [pays, sold, booked, adv, dep] = await Promise.all([
      this.db.$queryRaw<{ station_id: bigint; method: string; amt: number }[]>`
        SELECT p.station_id, COALESCE(p.method, 'Tiền mặt') AS method, sum(${SIGNED})::float8 AS amt
        FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id WHERE p.created_by = ${u.user_id}::uuid AND ${payBase(start)} GROUP BY 1, 2`,
      this.db.$queryRaw<{ station_id: bigint; n: number }[]>`SELECT s.station_id, sum(s.seats)::int AS n FROM (${soldRows(start, u.user_id)}) s GROUP BY 1`,
      this.db.$queryRaw<{ n: number }[]>`SELECT COALESCE(sum(s.seats), 0)::int AS n FROM (${bookedRows(start, u.user_id)}) s`,
      this.db.$queryRaw<{ trip_id: bigint; kind: string; amount: number; revision: number; label: string }[]>`
        SELECT a.trip_id, a.kind, a.amount, a.revision,
               to_char(tr.departure_time, 'HH24:MI') || ' - ' || COALESCE(r.label, tr.name) || ' (' || to_char(tr.trip_date, 'YYYY-MM-DD') || ')' AS label
        FROM (${advanceRows(start, u.user_id)}) a JOIN trips tr ON tr.id = a.trip_id LEFT JOIN routes r ON r.id = tr.route_id ORDER BY a.at, a.kind DESC`,
      this.db.$queryRaw<{ amt: number }[]>`
        SELECT COALESCE(sum(CASE WHEN p.kind IN ('deposit', 'transfer_in') THEN p.amount ELSE -p.amount END), 0)::float8 AS amt
        FROM (${soldRows(start, u.user_id)}) s JOIN ticket_payments p ON p.ticket_id = s.ticket_id WHERE NOT p.after_sale AND p.kind IN ('deposit', 'transfer_in', 'transfer_out', 'refund')`,
    ]);
    const st = new Map<number, { station_id: number; station_name: string; sold_ticket_count: number; cash_amount: number; transfer_amount: number }>();
    const row = (id: bigint) => {
      const k = Number(id);
      if (!st.has(k)) st.set(k, { station_id: k, station_name: names.get(k) ?? '', sold_ticket_count: 0, cash_amount: 0, transfer_amount: 0 });
      return st.get(k)!;
    };
    for (const p of pays) row(p.station_id)[p.method === 'Chuyển khoản' ? 'transfer_amount' : 'cash_amount'] += Number(p.amt);
    for (const s of sold) row(s.station_id).sold_ticket_count += s.n;
    const stations = [...st.values()].sort((a, b) => a.station_id - b.station_id);
    const advances = adv.map((a) => ({ trip_id: Number(a.trip_id), trip_label: a.label, kind: a.kind, amount: a.amount, revision: a.revision }));
    // S1: khóa quyết định mục nào HIỆN khi chưa có dòng; người được kết thay (tài khoản đã khóa) chỉ dựa vào dòng còn lại.
    const vis = shiftVisibility({ all: !onBehalf && ctx.isAdmin, has: (k) => !onBehalf && ctx.permissions.includes(k) }, {
      money: pays.length, sold: sold.reduce((n, x) => n + x.n, 0), booked: booked[0]?.n ?? 0, advance: advances.length,
    });
    return {
      visible: vis.visible, can_close: vis.canClose,
      user_id: u.user_id, user_name: u.name, station_name: u.station_name ?? '', period_from: iso(last ? (last.closed_at > start ? last.closed_at : start) : null),
      sold_ticket_count: stations.reduce((s, x) => s + x.sold_ticket_count, 0), booked_ticket_count: booked[0]?.n ?? 0, deposit_prepaid_amount: Number(dep[0]?.amt ?? 0),
      cash_amount: stations.reduce((s, x) => s + x.cash_amount, 0), transfer_amount: stations.reduce((s, x) => s + x.transfer_amount, 0), stations, advances,
      show_advance: vis.visible.advance,
    };
  }

  // ---------- kết ca: ghi ----------

  /** fn_confirm_shift_closing (S10): chèn dòng con (ON CONFLICT DO NOTHING) rồi tính header TỪ CHÍNH các dòng vừa chèn → header luôn khớp bảng con. */
  async confirmShift(ctx: AuthCtx, b: ShiftBody) {
    const ea = actualError(b.actual_cash) ?? actualError(b.actual_transfer);
    if (ea) throw invalid('VALIDATION_ERROR', ea);
    const expenses = (b.expenses ?? []).filter((e) => e.reason?.trim() || e.approver?.trim() || e.amount);
    const ee = expensesError(expenses);
    if (ee) throw invalid('VALIDATION_ERROR', ee);
    const behalfId = b.on_behalf_of_user_id || null;
    const note = blank(b.note);
    if (behalfId && behalfId !== ctx.userId && !ctx.isAdmin) throw forbidden('Chỉ admin gốc mới kết ca thay được.');
    if (behalfId && behalfId !== ctx.userId && !note) throw invalid('VALIDATION_ERROR', 'Kết ca thay phải ghi chú lý do (nhân viên nghỉ việc / tài khoản bị khóa).');
    const { u, onBehalf } = await this.target(ctx, behalfId);
    if (u.station_id == null) throw invalid('VALIDATION_ERROR', 'Nhân viên chưa có trạm làm việc chính — nhờ nhân sự gán trạm trước khi kết ca.');

    try {
      const closingId = await this.db.$transaction(
        async (tx) => {
          const res = await confirmShiftCore(tx, {
            userId: u.user_id, stationId: u.station_id!, onBehalfBy: onBehalf ? ctx.userId : null, actualCash: b.actual_cash, actualTransfer: b.actual_transfer, expenses, note,
          });
          if (!res) throw invalid('NOTHING_TO_CLOSE', 'Không có dòng nào để kết ca.');
          // S1: người không có khóa nào (sell / book / assign_depart_reopen) và không còn dòng chưa đếm thì không có ca để kết (chỉ gõ Chi cũng không được).
          if (!onBehalf && res.counted === 0 && !['sell_ticket', 'book_ticket', 'assign_depart_reopen'].some((k) => this.has(ctx, k))) {
            throw forbidden('Bạn không có khóa Bán / Đặt vé hay Khởi hành xe và không còn dòng chưa kết — không có ca để kết.');
          }
          const who: Who = { ctx, userId: ctx.userId, stationId: u.station_id! };
          await this.log(tx, who, 'close_shift', 'shift_closing', res.id, `Kết ca ${u.name}${onBehalf ? ' (admin kết thay)' : ''}: phải nộp ${res.payable.toLocaleString('vi-VN')}đ, thực tế ${(b.actual_cash + b.actual_transfer).toLocaleString('vi-VN')}đ`, {
            user_id: u.user_id, on_behalf: onBehalf, cash: res.cash, transfer: res.transfer, expense: res.expense, given: res.given, returned: res.returned, payable: res.payable, diff: res.diff,
          });
          return Number(res.id);
        },
        { timeout: 30_000 },
      );
      return await this.closingById(closingId);
    } catch (e) {
      throw dbError(e);
    }
  }

  private async closingById(id: number) {
    const [r] = await this.closingRows(Prisma.sql`s.id = ${BigInt(id)}`, 1);
    return r;
  }

  private closingRows(where: Prisma.Sql, limit: number, withStaff = false) {
    return this.db.$queryRaw<Record<string, unknown>[]>`
      SELECT s.id::int AS shift_closing_id, ${withStaff ? Prisma.sql`s.user_id::text AS user_id, e.employee_code, (SELECT et.name FROM employee_types et WHERE et.id = e.employee_type_id) AS employee_type_name, s.station_id::int AS station_id,` : Prisma.empty} COALESCE(e.full_name, u.display_name, u.username::text) AS user_name,
             COALESCE(be.full_name, bu.display_name, bu.username::text) AS closed_on_behalf_by_name, st.name AS station_name, s.period_from, s.closed_at, s.is_legacy,
             s.sold_ticket_count, s.booked_ticket_count, s.cash_amount::float8 AS cash_amount, s.transfer_amount::float8 AS transfer_amount, s.expense_amount::float8 AS expense_amount,
             (s.advance_given_amount - s.advance_expense_amount)::float8 AS advance_given_amount, s.advance_returned_amount::float8 AS advance_returned_amount, s.payable_amount::float8 AS payable_amount,
             s.actual_cash::float8 AS actual_cash, s.actual_transfer::float8 AS actual_transfer, s.diff_amount::float8 AS diff_amount, s.note
      FROM shift_closings s JOIN users u ON u.user_id = s.user_id LEFT JOIN employees e ON e.id = u.employee_id
      LEFT JOIN users bu ON bu.user_id = s.closed_on_behalf_by LEFT JOIN employees be ON be.id = bu.employee_id
      JOIN stations st ON st.id = s.station_id WHERE ${where} ORDER BY s.closed_at DESC, s.id DESC LIMIT ${limit}`;
  }

  /** GET shift/history: kết ca của người đang đăng nhập (mới nhất trước, tối đa 50; có lọc ngày `date_from` / `date_to` YYYY-MM-DD giờ VN, hai đầu gồm, thì tối đa 500). */
  history(ctx: AuthCtx, from?: string, to?: string) {
    const ok = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
    if ((from && !ok(from)) || (to && !ok(to))) throw invalid('INVALID_DATE', 'Ngày lọc không hợp lệ (YYYY-MM-DD).');
    const parts = [Prisma.sql`s.user_id = ${ctx.userId}::uuid`];
    if (from) parts.push(Prisma.sql`s.closed_at >= (${from}::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`);
    if (to) parts.push(Prisma.sql`s.closed_at < ((${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`);
    return this.closingRows(Prisma.join(parts, ' AND '), from || to ? 500 : 50);
  }

  /**
   * GET admin/hr-stats/shift-closings (view_staff_stats): lịch sử kết ca của MỌI nhân viên (tổng đài, phòng vé...) cho Thống kê nhân sự.
   * Lọc: date_from / date_to (YYYY-MM-DD giờ VN, hai đầu gồm), user_id, station_id, type_code (mã loại nhân viên, vd call_center / ticket_office; `admin` = kết ca của admin gốc).
   * Chỉ thấy kết ca ở trạm mình xem được (admin gốc: tất cả). Tối đa 500 dòng, mới nhất trước.
   */
  async allHistory(ctx: AuthCtx, q: Record<string, string | undefined>) {
    const ok = (d?: string) => !d || (/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)));
    if (!ok(q.date_from) || !ok(q.date_to)) throw invalid('INVALID_DATE', 'Ngày lọc không hợp lệ (YYYY-MM-DD).');
    if (q.user_id && !/^[0-9a-f-]{36}$/i.test(q.user_id)) throw invalid('VALIDATION_ERROR', 'Nhân viên không hợp lệ.');
    if (q.station_id && !/^\d{1,15}$/.test(q.station_id)) throw invalid('VALIDATION_ERROR', 'Trạm không hợp lệ.');
    const parts = [Prisma.sql`TRUE`];
    const vis = await visibleStationIds(this.db, ctx);
    if (vis) parts.push(Prisma.sql`s.station_id = ANY(${[...vis].map(BigInt)}::bigint[])`);
    if (q.date_from) parts.push(Prisma.sql`s.closed_at >= (${q.date_from}::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`);
    if (q.date_to) parts.push(Prisma.sql`s.closed_at < ((${q.date_to}::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`);
    if (q.user_id) parts.push(Prisma.sql`s.user_id = ${q.user_id}::uuid`);
    if (q.station_id) parts.push(Prisma.sql`s.station_id = ${BigInt(q.station_id)}`);
    if (q.type_code === 'admin') parts.push(Prisma.sql`u.is_root`); // C26: admin gốc không thuộc loại nhân viên nào
    else if (q.type_code) parts.push(Prisma.sql`EXISTS (SELECT 1 FROM employee_types et WHERE et.id = e.employee_type_id AND et.code = ${q.type_code})`);
    return this.closingRows(Prisma.join(parts, ' AND '), 500, true);
  }

  // ---------- nhân viên còn mục chưa kết + nhắc việc ----------

  /** Mỗi nhân viên có dòng chưa đếm: mốc CŨ NHẤT (cho pending-staff và nhắc kết ca). */
  private async pendingUsers() {
    const start = await this.startAt(this.db);
    return this.db.$queryRaw<{ user_id: string; since: Date }[]>`
      SELECT x.user_id::text AS user_id, min(x.at) AS since FROM (
        SELECT p.created_by AS user_id, p.paid_at AS at FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id WHERE ${payBase(start)}
        UNION ALL SELECT user_id, at FROM (${soldRows(start)}) s
        UNION ALL SELECT user_id, at FROM (${bookedRows(start)}) b
        UNION ALL SELECT user_id, at FROM (${advanceRows(start)}) a
      ) x WHERE NOT EXISTS (SELECT 1 FROM users su WHERE su.user_id = x.user_id AND su.is_system) GROUP BY x.user_id`; // tài khoản hệ thống (bán online) không kết ca
  }

  /**
   * POST migrate/shift-closings (admin gốc, S12): nhập hn_ts_shift_closings_v1 cũ thành shift_closing is_legacy = TRUE chỉ để tra cứu. staffId → employees.employee_code →
   * users.employee_id; không map được → users.username; vẫn không → admin gốc. Trạm = trạm chính của người đó, thiếu thì trạm hệ thống Admin. period_from NULL, các số đếm 0,
   * số tiền giữ nguyên. Chạy lại an toàn: bản ghi trùng (cùng người, giờ kết, tiền mặt, chuyển khoản) bị bỏ qua. set_start_at đặt mốc shift_closing_start_at (S12 a).
   */
  async migrateLegacyShifts(ctx: AuthCtx, b: MigrateBody) {
    if (!ctx.isAdmin) throw forbidden('Chỉ admin gốc mới migrate được dữ liệu kết ca cũ.');
    const recs: ReturnType<typeof normalizeLegacyShift>[] = b.records.map(normalizeLegacyShift);
    const bad = recs.findIndex((r) => typeof r === 'string');
    if (bad >= 0) throw invalid('VALIDATION_ERROR', `Bản ghi ${bad + 1}: ${recs[bad] as string}.`);
    let start: Date | null = null;
    if (b.set_start_at) {
      start = new Date(b.set_start_at);
      if (Number.isNaN(start.getTime())) throw invalid('VALIDATION_ERROR', 'set_start_at không phải thời điểm hợp lệ.');
    }
    try {
      return await this.db.$transaction(
        async (tx) => {
          const adminStation = await stationOfUser(tx, { isAdmin: true, employeeId: null });
          if (adminStation == null) throw invalid('VALIDATION_ERROR', 'Thiếu trạm hệ thống Admin.');
          let imported = 0, skipped = 0, toAdmin = 0;
          for (const r of recs as Exclude<(typeof recs)[number], string>[]) {
            const [u] = await tx.$queryRaw<{ user_id: string; employee_id: bigint | null }[]>`
              SELECT user_id::text AS user_id, employee_id FROM (
                SELECT u.user_id, u.employee_id, 1 AS pri FROM users u JOIN employees e ON e.id = u.employee_id WHERE lower(e.employee_code) = lower(${r.staffId})
                UNION ALL SELECT u.user_id, u.employee_id, 2 FROM users u WHERE lower(u.username::text) = lower(${r.staffId})) x ORDER BY pri LIMIT 1`;
            const userId = u?.user_id ?? ctx.userId;
            if (!u) toAdmin += 1;
            const info = await this.userInfo(tx, userId);
            const stationId = info?.station_id ?? adminStation;
            const exists = await tx.shiftClosing.findFirst({ where: { user_id: userId, is_legacy: true, closed_at: r.closedAt, cash_amount: r.cash, transfer_amount: r.transfer }, select: { id: true } });
            if (exists) { skipped += 1; continue; }
            const expense = r.expenses.reduce((n, e) => n + e.amount, 0);
            const row = await tx.shiftClosing.create({
              data: {
                user_id: userId, station_id: stationId, period_from: null, closed_at: r.closedAt, is_legacy: true, cash_amount: r.cash, transfer_amount: r.transfer, expense_amount: expense,
                payable_amount: r.cash + r.transfer - expense, actual_cash: r.actualCash, actual_transfer: r.actualTransfer, diff_amount: r.diff, note: r.note,
              },
            });
            for (const e of r.expenses) await tx.shiftClosingExpense.create({ data: { shift_closing_id: row.id, reason: e.reason, amount: e.amount, approver: e.approver } });
            imported += 1;
          }
          if (start) {
            await tx.appSetting.upsert({ where: { key: 'shift_closing_start_at' }, update: { value: start.toISOString(), updated_by: ctx.userId }, create: { key: 'shift_closing_start_at', value: start.toISOString(), updated_by: ctx.userId } });
          }
          await this.log(tx, { ctx, userId: ctx.userId, stationId: adminStation }, 'migrate_legacy_shift', 'shift_closing', 'legacy', `Migrate ${imported} kết ca cũ (bỏ qua ${skipped} bản trùng)`, { imported, skipped, mapped_to_admin: toAdmin, start_at: start?.toISOString() ?? null });
          return { imported, skipped, mapped_to_admin: toAdmin, start_at: start?.toISOString() ?? null };
        },
        { timeout: 120_000 },
      );
    } catch (e) {
      throw dbError(e);
    }
  }

  /** GET shift/pending-staff (admin gốc): nhân viên còn mục chưa kết mà tài khoản bị khóa / đã nghỉ việc (S13). */
  async pendingStaff(ctx: AuthCtx) {
    if (!ctx.isAdmin) throw forbidden('Chỉ admin gốc xem được danh sách này.');
    const out: { user_id: string; name: string; code: string; reason: 'locked' | 'resigned' }[] = [];
    for (const p of await this.pendingUsers()) {
      const u = await this.userInfo(this.db, p.user_id);
      const reason = u && pendingReason(u);
      if (u && reason) out.push({ user_id: u.user_id, name: u.name, code: u.code, reason });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }

  /** GET reminders/trips (freeze_trip hoặc admin gốc, P9): phơi đã khởi hành quá N giờ chưa đóng băng — CHỈ nhắc. */
  async tripReminders(ctx: AuthCtx) {
    this.need(ctx, ['freeze_trip']);
    const n = await this.hours(this.db, 'trip_freeze_remind_hours');
    const rows = await this.db.$queryRaw<
      { trip_id: bigint; label: string; depart_date: string; depart_time: string; plate: string | null; departed_at: Date; hours: number; has_open: boolean; adv_pending: boolean }[]
    >`
      SELECT m.trip_id, to_char(tr.departure_time, 'HH24:MI') || ' - ' || COALESCE(r.label, tr.name) AS label, to_char(tr.trip_date, 'YYYY-MM-DD') AS depart_date,
             to_char(tr.departure_time, 'HH24:MI:SS') AS depart_time, COALESCE(m.plate, v.plate) AS plate, m.created_at AS departed_at,
             floor(extract(epoch FROM (clock_timestamp() - m.created_at)) / 3600)::int AS hours,
             EXISTS (SELECT 1 FROM trip_reopen_events e WHERE e.trip_id = m.trip_id AND e.status = 'OPEN') AS has_open,
             (m.advance_amount > 0 AND NOT EXISTS (SELECT 1 FROM trip_advance_returns a WHERE a.trip_id = m.trip_id)) AS adv_pending
      FROM trip_manifests m JOIN trips tr ON tr.id = m.trip_id LEFT JOIN routes r ON r.id = tr.route_id LEFT JOIN vehicles v ON v.id = tr.vehicle_id
      WHERE m.frozen_at IS NULL AND m.created_at < clock_timestamp() - ${n}::float8 * interval '1 hour' ORDER BY m.created_at`;
    return {
      remind_hours: n,
      items: rows.map((r) => ({
        trip_id: Number(r.trip_id), trip_label: r.label, depart_date: r.depart_date, depart_time: r.depart_time, plate: r.plate ?? '', departed_at: iso(r.departed_at), hours_since_departed: r.hours,
        has_open_reopen: r.has_open, advance_pending: r.adv_pending,
      })),
    };
  }

  /** GET reminders/shifts (CHỈ admin gốc, S14b): nhân viên còn dòng chưa đếm quá N giờ — CHỈ nhắc. */
  async shiftReminders(ctx: AuthCtx) {
    if (!ctx.isAdmin) throw forbidden('Chỉ admin gốc xem được danh sách này.');
    const n = await this.hours(this.db, 'shift_remind_hours');
    const limit = Date.now() - n * 3_600_000;
    const items: { user_id: string; name: string; code: string; station_name: string; pending_since: string | null; hours_pending: number; reason: 'active' | 'locked' | 'resigned' }[] = [];
    for (const p of await this.pendingUsers()) {
      if (p.since.getTime() >= limit) continue;
      const u = await this.userInfo(this.db, p.user_id);
      if (!u) continue;
      items.push({
        user_id: u.user_id, name: u.name, code: u.code, station_name: u.station_name ?? '', pending_since: iso(p.since), hours_pending: Math.floor((Date.now() - p.since.getTime()) / 3_600_000),
        reason: pendingReason(u) ?? 'active',
      });
    }
    return { remind_hours: n, items: items.sort((a, b) => b.hours_pending - a.hours_pending) };
  }
}

// Lịch sử kết ca của mọi nhân viên cho Thống kê nhân sự: GET /api/admin/hr-stats/shift-closings (cần view_staff_stats).
@Controller('admin/hr-stats')
export class ShiftClosingStatsController {
  constructor(private readonly closing: ClosingService) {}

  @RequirePermission('view_staff_stats') @Get('shift-closings')
  list(@Auth() ctx: AuthCtx, @Query() q: Record<string, string | undefined>) { return this.closing.allHistory(ctx, q); }
}

// Route /api/closing. Đọc: bất kỳ nhân viên đã đăng nhập; ghi: khóa quyền do SERVICE kiểm (assign_depart_reopen, edit_after_departure, freeze_trip; admin gốc luôn có).
@Controller('closing')
@UseInterceptors(NotifyChangeInterceptor)
export class ClosingController {
  constructor(private readonly closing: ClosingService) {}

  @AnyStaff() @Get('trips/:id/depart-preview') departPreview(@Param('id', new IdPipe()) id: number) { return this.closing.departPreview(id); }
  @AnyStaff() @Get('trips/:id/manifest') manifest(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number) { return this.closing.manifest(ctx, id); }
  @AnyStaff() @Post('trips/:id/depart') @HttpCode(200) depart(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number, @Body() b: DepartBody) { return this.closing.depart(ctx, id, b); }
  @AnyStaff() @Post('trips/:id/reopen') @HttpCode(200) reopen(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number, @Body() b: ReopenBody) { return this.closing.openReopen(ctx, id, b); }
  @AnyStaff() @Post('trips/:id/reopen/close') @HttpCode(200) closeReopen(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number) { return this.closing.closeReopen(ctx, id); }
  @AnyStaff() @Post('trips/:id/freeze') @HttpCode(200) freeze(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number, @Body() b: FreezeBody) { return this.closing.freeze(ctx, id, b); }
  @AnyStaff() @Post('trips/:id/advance-return') @HttpCode(200) receive(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number, @Body() b: ReturnBody) { return this.closing.receiveAdvance(ctx, id, b); }
  @AnyStaff() @Patch('trips/:id/advance-return') editReturn(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number, @Body() b: ReturnBody) { return this.closing.editReturn(ctx, id, b); }
  @AnyStaff() @Patch('trips/:id/advance-given') editGiven(@Auth() ctx: AuthCtx, @Param('id', new IdPipe()) id: number, @Body() b: GivenBody) { return this.closing.editGiven(ctx, id, b); }

  @AnyStaff() @Get('shift/report') report(@Auth() ctx: AuthCtx, @Query() q: ReportQuery) { return this.closing.shiftReport(ctx, q); }
  @AnyStaff() @Get('shift/history') history(@Auth() ctx: AuthCtx, @Query('date_from') from?: string, @Query('date_to') to?: string) { return this.closing.history(ctx, from, to); }
  @AnyStaff() @Get('shift/pending-staff') pending(@Auth() ctx: AuthCtx) { return this.closing.pendingStaff(ctx); }
  @AnyStaff() @Post('migrate/shift-closings') @HttpCode(200) migrate(@Auth() ctx: AuthCtx, @Body() b: MigrateBody) { return this.closing.migrateLegacyShifts(ctx, b); }
  @AnyStaff() @Post('shift') confirm(@Auth() ctx: AuthCtx, @Body() b: ShiftBody) { return this.closing.confirmShift(ctx, b); }

  @AnyStaff() @Get('reminders/trips') tripReminders(@Auth() ctx: AuthCtx) { return this.closing.tripReminders(ctx); }
  @AnyStaff() @Get('reminders/shifts') shiftReminders(@Auth() ctx: AuthCtx) { return this.closing.shiftReminders(ctx); }
}
