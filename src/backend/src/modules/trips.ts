// Module Phơi xe (Admin > Phơi xe) — hợp đồng ở src/frontend/entities/trip/api/tripApi.ts, dữ liệu theo Plan/ERD_Phoi.
// Liên kết: hướng / tuyến / trạm (network.ts), loại xe / xe / sơ đồ ghế (transport.ts), tài xế / phụ xe (employees), quyền create_trip / edit_trip / delete_trip.
// Quy tắc: kiểm tra và ghi trong MỘT giao dịch; phơi đã hủy hoặc đã khởi hành (có manifest) thì khoá sửa (409 TRIP_LOCKED).
import { Body, Controller, Delete, Get, HttpCode, Injectable, Param, Patch, Post, Query, UseInterceptors } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { Prisma } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { conflict, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { BULK_MAX, bulk } from '../common/bulk';
import { NotifyChangeInterceptor } from '../common/realtime';
import { blankToNull, parseDate } from '../common/rules';
import {
  CANCEL_REASONS, dateList, fmtTime, packCancelReason, parseTime, directionChangeError, stationRegionError, templateCode, tripCode, tripStatus, tripWindow, unpackCancelReason, sortTripKeys, TRIP_OVERDUE_MS,
} from '../common/trip-rules';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const MAX_DAYS = 366;
const MAX_GENERATE = 2000; // phơi tạo tối đa mỗi lần bấm (số mẫu × số ngày)
const num = (v: bigint | null) => (v == null ? null : Number(v));
const big = (v: number | null | undefined) => (v == null ? null : BigInt(v));
const iso = (d: Date | null) => d?.toISOString() ?? null;
const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ');

// ---------- DTO ----------

// Phần chung của phơi và phơi mẫu: hướng, tuyến, trạm đi / đến, giờ chạy, loại xe, tên, điểm nhận thêm.
class PlanBody {
  @IsInt() @Min(1) @Max(MAX_ID) direction_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) route_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) from_station_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) to_station_id: number;
  @IsString() depart_time: string;
  @IsInt() @Min(1) @Max(MAX_ID) vehicle_type_id: number;
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  /** Thời lượng ước tính (phút) cho trang khách; null / bỏ trống = chưa nhập. */
  @IsOptional() @IsInt() @Min(1) @Max(7200) duration_min?: number | null;
  @IsArray() @ArrayMaxSize(100) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) pickup_station_ids: number[];
}
// Body gán xe / tài xế / phụ xe cho phơi.
class CrewBody {
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) vehicle_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) driver_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) helper_id?: number | null;
}
// Body tạo / sửa phơi thật: kế hoạch + ngày chạy + xe / tài xế / phụ xe.
class TripBody extends PlanBody {
  @IsString() depart_date: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) vehicle_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) driver_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) helper_id?: number | null;
}
// Body tạo / sửa phơi mẫu: kế hoạch + bật / tắt.
class TemplateBody extends PlanBody {
  @IsBoolean() is_active: boolean;
}
// Body hủy phơi: mã lý do + ghi chú.
class CancelBody {
  @IsInt() @Min(1) cancel_reason_id: number;
  @IsOptional() @IsString() @MaxLength(500) cancel_note?: string | null;
}
// Body hủy nhiều phơi: danh sách id + lý do chung.
class CancelManyBody extends CancelBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(BULK_MAX) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) ids: number[];
}
// Body sinh phơi từ phơi mẫu: danh sách mẫu + khoảng ngày.
class GenerateBody {
  @IsArray() @ArrayMaxSize(200) @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) template_ids: number[];
  @IsString() from_date: string;
  @IsString() to_date: string;
}
// Query danh sách phơi: khoảng ngày from / to, hoặc một ngày `date`; lọc hướng / tuyến / trạng thái hiển thị / tìm chữ; có `limit` thì phân trang và trả { items, total } (A1).
class ListQuery {
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
  @IsOptional() @IsString() @MaxLength(10) date?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_ID) direction_id?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(MAX_ID) route_id?: number;
  @IsOptional() @IsIn(['unassigned', 'selling', 'notDeparted', 'departed', 'reopened', 'cancelled']) status?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(MAX_ID) offset?: number;
}
// Query lý do hủy.
class ReasonQuery {
  @IsOptional() @IsString() applies_to?: string;
}

// ---------- hiển thị ----------

const TRIP_INCLUDE = { pickups: { select: { station_id: true }, orderBy: [{ seq: 'asc' }, { station_id: 'asc' }] }, manifest: { select: { status: true, created_at: true } } } as const satisfies Prisma.TripInclude;
type TripRow = Prisma.TripGetPayload<{ include: typeof TRIP_INCLUDE }>;

/** Tên người tạo / sửa: tên nhân viên của tài khoản, admin gốc thì tên hiển thị / tên đăng nhập. */
async function userNames(db: Db, ids: (string | null)[]) {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  const rows = uniq.length ? await db.user.findMany({ where: { user_id: { in: uniq } }, select: { user_id: true, username: true, display_name: true, employee: { select: { full_name: true } } } }) : [];
  return new Map(rows.map((u) => [u.user_id, u.employee?.full_name ?? u.display_name ?? u.username]));
}

// Dựng JSON phơi cho frontend: kèm tên người tạo / sửa, tuyến đại diện (phơi cũ chưa có tuyến lấy tuyến đang bật đầu tiên của hướng), số ghế và trạng thái suy từ manifest.
async function views(db: Db, rows: TripRow[]) {
  const names = await userNames(db, rows.flatMap((t) => [t.created_by, t.updated_by]));
  const audit = (t: TripRow) => ({
    created_at: iso(t.created_at), created_by_name: names.get(t.created_by ?? '') ?? '',
    updated_at: iso(t.updated_at), updated_by_name: names.get(t.updated_by ?? '') ?? '',
  });

  // Phơi cũ chưa có tuyến đại diện (ERD: route_id có thể NULL) → hiện tuyến đang bật đầu tiên của hướng, vì frontend bắt buộc có route_id.
  const noRoute = [...new Set(rows.filter((t) => t.route_id == null).map((t) => t.direction_id))];
  const fallback = new Map<bigint, number>();
  if (noRoute.length) {
    for (const r of await db.route.findMany({ where: { direction_id: { in: noRoute }, active: true }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { id: true, direction_id: true } })) {
      if (!fallback.has(r.direction_id)) fallback.set(r.direction_id, Number(r.id));
    }
  }
  const base = (t: TripRow) => ({
    id: Number(t.id), direction_id: Number(t.direction_id), route_id: num(t.route_id) ?? fallback.get(t.direction_id) ?? 0, from_station_id: Number(t.from_station_id),
    to_station_id: Number(t.to_station_id), depart_time: fmtTime(t.departure_time), vehicle_type_id: Number(t.vehicle_type_id), name: t.name, note: t.note, duration_min: t.duration_min,
    pickup_station_ids: t.pickups.map((p) => Number(p.station_id)),
  });

  const real = rows.filter((t) => !t.is_template);
  const ids = real.map((t) => t.id);
  const [seatCounts, emptyCounts, types] = await Promise.all([
    ids.length ? db.tripSeat.groupBy({ by: ['trip_id'], where: { trip_id: { in: ids }, is_hidden: false }, _count: { _all: true } }) : [],
    // ghế trống = dòng gốc chưa có vé VÀ không có dòng phụ nối tuyến nào đang giữ vé (C13)
    ids.length
      ? db.$queryRaw<{ trip_id: bigint; n: number }[]>`
          SELECT s.trip_id, count(*)::int AS n FROM trip_seats s
          WHERE s.trip_id = ANY(${ids}::bigint[]) AND NOT s.is_hidden AND s.ticket_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM trip_seats x WHERE x.trip_id = s.trip_id AND x.seat_code = s.seat_code AND x.is_extra AND x.ticket_id IS NOT NULL)
          GROUP BY s.trip_id`.then((r) => r.map((x) => ({ trip_id: x.trip_id, _count: { _all: x.n } })))
      : [],
    real.length ? db.vehicleType.findMany({ where: { id: { in: [...new Set(real.map((t) => t.vehicle_type_id))] } }, select: { id: true, default_layout_id: true } }) : [],
  ]);
  const seatTotal = new Map(seatCounts.map((s) => [s.trip_id, s._count._all]));
  const seatEmpty = new Map(emptyCounts.map((s) => [s.trip_id, s._count._all]));
  const layoutOf = new Map(types.map((v) => [v.id, num(v.default_layout_id)]));

  return rows.map((t) => {
    if (t.is_template) return { ...base(t), code: templateCode(Number(t.id)), is_active: t.is_active, ...audit(t) };
    const reason = unpackCancelReason(t.cancel_reason);
    const total = seatTotal.get(t.id) ?? null;
    return {
      ...base(t), code: tripCode(Number(t.id)), template_id: num(t.template_id), depart_date: t.trip_date.toISOString().slice(0, 10), layout_id: layoutOf.get(t.vehicle_type_id) ?? null,
      status: tripStatus(t.status, t.manifest?.status ?? null), vehicle_id: num(t.vehicle_id), driver_id: num(t.driver_id), helper_id: num(t.helper_id),
      departed_at: iso(t.manifest?.created_at ?? null), cancelled_at: iso(t.cancelled_at), cancel_reason_id: reason.reasonId, cancel_note: reason.note,
      seat_total: total, seat_empty: total == null ? null : (seatEmpty.get(t.id) ?? 0), ...audit(t),
    };
  });
}

/** Số vé còn hiệu lực (hold, sold) trên phơi: hủy phơi và đổi loại xe đều dựa vào đây (ERD_Phoi quy tắc 3 và 9). */
async function ticketCount(tx: Db, tripId: bigint): Promise<number> {
  return tx.ticket.count({ where: { trip_id: tripId, status: { in: ['hold', 'sold'] } } });
}

type Prev = Prisma.TripGetPayload<{ include: { pickups: true; manifest: { select: { status: true } } } }>;

// Nghiệp vụ phơi xe: phơi thật + phơi mẫu, sinh ghế, khóa sau khởi hành.
@Injectable()
export class TripsService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // ----- kiểm tra tham chiếu (liên kết mạng lưới / vận tải / nhân sự) -----

  /** Hướng, tuyến, trạm, loại xe của kế hoạch. Chỉ kiểm "đang bật" với phần ĐỔI so với bản ghi cũ, để phơi cũ có tham chiếu đã tắt vẫn sửa được. */
  private async checkPlan(tx: Db, b: PlanBody, prev?: Prev) {
    const dir = await tx.direction.findUnique({ where: { id: BigInt(b.direction_id) } });
    if (!dir) throw invalid('INVALID_DIRECTION', 'Hướng đi không tồn tại.');
    const dirChanged = !prev || prev.direction_id !== dir.id;
    if (dirChanged && !dir.active) throw invalid('INVALID_DIRECTION', 'Hướng đi đang tắt.');

    const route = await tx.route.findUnique({ where: { id: BigInt(b.route_id) } });
    if (!route || route.direction_id !== dir.id) throw invalid('INVALID_ROUTE', 'Tuyến không thuộc hướng đã chọn.');
    if (num(prev?.route_id ?? null) !== b.route_id && !route.active) throw invalid('INVALID_ROUTE', 'Tuyến đang tắt.');

    if (b.from_station_id === b.to_station_id) throw invalid('INVALID_STATION', 'Trạm đến phải khác trạm đi.');
    const pickups = [...new Set(b.pickup_station_ids)].filter((s) => s !== b.from_station_id && s !== b.to_station_id); // GIỮ thứ tự người dùng tick / đổi ▲▼ → cột seq
    const ids = [b.from_station_id, b.to_station_id, ...pickups];
    const stations = new Map((await tx.station.findMany({ where: { id: { in: ids.map(BigInt) } } })).map((s) => [Number(s.id), s]));
    if (ids.some((i) => !stations.has(i))) throw invalid('INVALID_STATION', 'Có trạm không tồn tại.');
    const regionOf = (i: number) => Number(stations.get(i)!.region_id);
    const pathOf = async (d: { id: bigint; from_region_id: bigint; to_region_id: bigint }) =>
      [Number(d.from_region_id), ...(await tx.directionViaRegion.findMany({ where: { direction_id: d.id }, orderBy: { seq: 'asc' } })).map((v) => Number(v.region_id)), Number(d.to_region_id)];
    const path = await pathOf(dir);
    if (prev && dirChanged) {
      const old = await tx.direction.findUnique({ where: { id: prev.direction_id } });
      const e = old && directionChangeError(await pathOf(old), path);
      if (e) throw invalid('DIRECTION_LOCKED', e);
      // Phơi đã có vé: không đổi điểm đến (vé đang giữ chặng cũ); thêm điểm đi mới ở đầu lộ trình thì trạm đi cũ phải còn trên xe làm trạm nhận thêm.
      if ((await ticketCount(tx, prev.id)) > 0) {
        if (b.to_station_id !== Number(prev.to_station_id)) throw conflict('TRIP_HAS_TICKETS', 'Phơi đã có vé, đổi hướng không được đổi trạm đến.');
        if (b.from_station_id !== Number(prev.from_station_id) && !pickups.includes(Number(prev.from_station_id))) throw conflict('TRIP_HAS_TICKETS', 'Phơi đã có vé, đổi hướng thêm điểm đi mới thì phải giữ trạm đi cũ làm trạm nhận thêm.');
      }
    }
    const regionErr = stationRegionError({
      path,
      dirFrom: Number(dir.from_region_id), dirTo: Number(dir.to_region_id), from: regionOf(b.from_station_id), to: regionOf(b.to_station_id), pickups: pickups.map(regionOf),
    });
    if (regionErr) throw invalid('INVALID_STATION', regionErr);
    const had = new Set<number | null>([prev ? Number(prev.from_station_id) : null, prev ? Number(prev.to_station_id) : null, ...(prev?.pickups.map((p) => Number(p.station_id)) ?? [])]);
    const off = ids.find((i) => !had.has(i) && !stations.get(i)!.active);
    if (off != null) throw invalid('INVALID_STATION', `Trạm "${stations.get(off)!.name}" đang tắt.`);

    const type = await tx.vehicleType.findUnique({ where: { id: BigInt(b.vehicle_type_id) } });
    if (!type || type.deleted_at || type.scope !== 'line' || !type.is_passenger) throw invalid('INVALID_TYPE', 'Loại xe phải là loại xe tuyến chở khách còn hoạt động.');
    if (Number(prev?.vehicle_type_id ?? 0) !== b.vehicle_type_id && !type.is_active) throw invalid('INVALID_TYPE', 'Loại xe đang tắt.');

    const time = parseTime(b.depart_time);
    if (!time) throw invalid('INVALID_TIME', 'Giờ khởi hành không hợp lệ (HH:MM).');
    const name = cleanName(b.name);
    if (!name) throw invalid('INVALID_NAME', 'Tên phơi không được để trống.');
    return { dir, pickups, time, name, note: blankToNull(b.note) };
  }

  /** Xe cùng loại với phơi (ERD quy tắc 15), tài xế = loại có bằng lái, phụ xe = loại 'helper' (cùng tiêu chí VehiclesService.staff), đều phải đang làm việc. Chỉ kiểm phần đổi. */
  private async checkCrew(tx: Db, typeId: number, c: { vehicle: number | null; driver: number | null; helper: number | null }, prev?: Prev) {
    const typeChanged = prev != null && Number(prev.vehicle_type_id) !== typeId;
    if (c.vehicle != null) {
      const v = await tx.vehicle.findUnique({ where: { id: BigInt(c.vehicle) }, select: { vehicle_type_id: true, is_active: true } });
      if (!v) throw invalid('INVALID_VEHICLE', 'Xe không tồn tại.');
      if (Number(v.vehicle_type_id) !== typeId) throw invalid('INVALID_VEHICLE', 'Biển số xe phải cùng loại xe với phơi.');
      if (c.vehicle !== num(prev?.vehicle_id ?? null) && !v.is_active) throw invalid('INVALID_VEHICLE', 'Xe đang tắt.');
    }
    if (c.driver != null && (typeChanged || c.driver !== num(prev?.driver_id ?? null))) {
      const e = await tx.employee.findUnique({ where: { id: BigInt(c.driver) }, select: { type: { select: { requires_license: true } }, status: { select: { locks_account: true } } } });
      if (!e?.type.requires_license) throw invalid('INVALID_DRIVER', 'Tài xế phải là nhân viên loại tài xế.');
      if (e.status.locks_account) throw invalid('INVALID_DRIVER', 'Tài xế phải là nhân viên đang làm việc.');
    }
    if (c.helper != null && c.helper !== num(prev?.helper_id ?? null)) {
      const e = await tx.employee.findUnique({ where: { id: BigInt(c.helper) }, select: { type: { select: { code: true } }, status: { select: { locks_account: true } } } });
      if (e?.type.code !== 'helper') throw invalid('INVALID_HELPER', 'Phụ xe phải là nhân viên loại phụ xe.');
      if (e.status.locks_account) throw invalid('INVALID_HELPER', 'Phụ xe phải là nhân viên đang làm việc.');
    }
  }

  /** Giá ghế đơn của (trạm đi, trạm đến, loại xe) từ bảng giá (ERD: trip.base_price lấy tự động); chưa có giá → null. */
  private async priceOf(tx: Db, from: bigint | number, to: bigint | number, typeId: bigint | number) {
    const p = await tx.stationPrice.findUnique({
      where: { from_station_id_to_station_id_vehicle_type_id: { from_station_id: BigInt(from), to_station_id: BigInt(to), vehicle_type_id: BigInt(typeId) } },
      select: { price: true },
    });
    return p?.price ?? null;
  }

  /** Sơ đồ ghế của phơi sinh từ sơ đồ mặc định của loại xe (tầng 1 = down, tầng 2 = up), ERD quy tắc 3. Giá ghế = giá niêm yết của phơi (0 khi chưa có giá). */
  private async seatRows(tx: Db, typeId: number, price: number | null = null) {
    const type = await tx.vehicleType.findUnique({ where: { id: BigInt(typeId) }, select: { default_layout_id: true } });
    if (type?.default_layout_id == null) return [];
    const seats = await tx.layoutSeat.findMany({ where: { layout_id: type.default_layout_id }, orderBy: { sort_order: 'asc' } });
    return seats.map((s) => ({ seat_code: s.seat_code, floor_type: s.floor === 2 ? 'up' : 'down', is_hidden: s.is_hidden, price: price ?? 0 }));
  }

  // Đọc một phơi (hoặc phơi mẫu) kèm điểm nhận thêm và manifest; không thấy → 404.
  private async load(tx: Db, id: number, template: boolean): Promise<Prev> {
    const t = await tx.trip.findFirst({ where: { id: BigInt(id), is_template: template }, include: { pickups: true, manifest: { select: { status: true } } } });
    if (!t) throw notFound(template ? 'Không tìm thấy phơi mẫu.' : 'Không tìm thấy phơi xe.');
    return t;
  }
  private lockedError = (t: { status: string }) => conflict('TRIP_LOCKED', t.status === 'cancelled' ? 'Phơi đã hủy, không sửa được.' : 'Phơi đã khởi hành, không sửa được.');

  // Đọc một phơi và dựng JSON đầy đủ (views).
  private async one(tx: Db, id: bigint) {
    return (await views(tx, [await tx.trip.findUniqueOrThrow({ where: { id }, include: TRIP_INCLUDE })]))[0];
  }

  // ----- phơi -----

  /** Phơi theo ngày khởi hành trong [from, to] (gồm hai đầu); mặc định 30 ngày trước → 90 ngày sau hôm nay (giờ VN), tối đa MAX_DAYS ngày. */
  async list(q: ListQuery) {
    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10); // ngày hiện tại theo Asia/Ho_Chi_Minh
    const w = q.date ? tripWindow(q.date, q.date, today, MAX_DAYS) : tripWindow(q.from, q.to, today, MAX_DAYS);
    if (!w) throw invalid('INVALID_DATE', `Khoảng ngày không hợp lệ (YYYY-MM-DD, từ ngày ≤ đến ngày, tối đa ${MAX_DAYS} ngày).`);
    const and: Prisma.TripWhereInput[] = [];
    // Trạng thái hiển thị = cùng cách frontend suy (tripStatus + có xe hay chưa).
    const notCancelled: Prisma.TripWhereInput = { status: { not: 'cancelled' } };
    const cut = new Date(Date.now() + 7 * 3_600_000 - TRIP_OVERDUE_MS).toISOString(); // giờ VN hiện tại trừ 2 giờ, đọc như UTC
    const cutDate = new Date(cut.slice(0, 10)), cutTime = parseTime(cut.slice(11, 16))!;
    const late: Prisma.TripWhereInput = { OR: [{ trip_date: { lt: cutDate } }, { trip_date: cutDate, departure_time: { lt: cutTime } }] };
    const byStatus: Record<string, Prisma.TripWhereInput> = {
      cancelled: { status: 'cancelled' },
      reopened: { ...notCancelled, manifest: { is: { status: 'REOPEN' } } },
      departed: { ...notCancelled, manifest: { is: { status: { not: 'REOPEN' } } } },
      unassigned: { ...notCancelled, manifest: { is: null }, vehicle_id: null },
      selling: { ...notCancelled, manifest: { is: null }, vehicle_id: { not: null }, NOT: late },
      // C19: đã có xe, quá giờ chạy hơn 2 giờ mà chưa khởi hành.
      notDeparted: { ...notCancelled, manifest: { is: null }, vehicle_id: { not: null }, AND: [late] },
    };
    if (q.status) and.push(byStatus[q.status]);
    const kw = q.q?.trim();
    if (kw) {
      const [plates, types] = await Promise.all([
        this.db.vehicle.findMany({ where: { plate: { contains: kw, mode: 'insensitive' } }, select: { id: true }, take: 500 }),
        this.db.vehicleType.findMany({ where: { name: { contains: kw, mode: 'insensitive' } }, select: { id: true }, take: 500 }),
      ]);
      const code = /^px0*(\d{1,15})$/i.exec(kw);
      const time = /^([01]?\d|2[0-3]):[0-5]\d$/.test(kw) ? parseTime(kw.padStart(5, '0')) : null;
      and.push({
        OR: [
          { name: { contains: kw, mode: 'insensitive' } },
          ...(code ? [{ id: BigInt(code[1]) }] : []),
          ...(time ? [{ departure_time: time }] : []),
          ...(plates.length ? [{ vehicle_id: { in: plates.map((v) => v.id) } }] : []),
          ...(types.length ? [{ vehicle_type_id: { in: types.map((t) => t.id) } }] : []),
        ],
      });
    }
    const where: Prisma.TripWhereInput = {
      is_template: false, trip_date: { gte: new Date(w.from), lte: new Date(w.to) },
      ...(q.direction_id ? { direction_id: BigInt(q.direction_id) } : {}), ...(q.route_id ? { route_id: BigInt(q.route_id) } : {}), ...(and.length ? { AND: and } : {}),
    };
    if (q.limit == null) return views(this.db, await this.db.trip.findMany({ where, include: TRIP_INCLUDE, orderBy: { id: 'desc' } })); // không phân trang: mảng như cũ
    // Thứ tự = thứ tự trang Phơi xe (ngày chạy mới nhất trước, phơi đã chạy / hủy / quá giờ xuống cuối ngày) → sắp trên khóa nhẹ rồi mới cắt trang và đọc đủ cột.
    const keys = await this.db.trip.findMany({ where, select: { id: true, trip_date: true, departure_time: true, status: true, manifest: { select: { status: true } } } });
    const now = Date.now();
    const sorted = sortTripKeys(
      keys.map((k) => ({ id: Number(k.id), date: k.trip_date.toISOString().slice(0, 10), time: fmtTime(k.departure_time), status: tripStatus(k.status, k.manifest?.status ?? null) })),
      now,
    );
    const page = sorted.slice(q.offset ?? 0, (q.offset ?? 0) + q.limit);
    const byId = new Map((await this.db.trip.findMany({ where: { id: { in: page.map((p) => BigInt(p.id)) } }, include: TRIP_INCLUDE })).map((t) => [Number(t.id), t]));
    return { items: await views(this.db, page.map((p) => byId.get(p.id)!).filter(Boolean)), total: sorted.length };
  }

  // Tạo phơi thật: kiểm hướng / tuyến / trạm / loại xe / xe / tài xế / phụ xe, sinh ghế từ sơ đồ của loại xe, ghi giá mặc định, nhật ký.
  async create(ctx: AuthCtx, b: TripBody) {
    const date = parseDate(b.depart_date);
    if (!date) throw invalid('INVALID_DATE', 'Ngày khởi hành không hợp lệ.');
    return this.db.$transaction(async (tx) => {
      const p = await this.checkPlan(tx, b);
      const crew = { vehicle: b.vehicle_id ?? null, driver: b.driver_id ?? null, helper: b.helper_id ?? null };
      await this.checkCrew(tx, b.vehicle_type_id, crew);
      const price = await this.priceOf(tx, b.from_station_id, b.to_station_id, b.vehicle_type_id);
      const t = await tx.trip.create({
        data: {
          name: p.name, trip_date: date, departure_time: p.time, direction_id: p.dir.id, route_id: BigInt(b.route_id), from_station_id: BigInt(b.from_station_id), to_station_id: BigInt(b.to_station_id),
          vehicle_type_id: BigInt(b.vehicle_type_id), base_price: price, vehicle_id: big(crew.vehicle), driver_id: big(crew.driver), helper_id: big(crew.helper), note: p.note, duration_min: b.duration_min ?? null, created_by: ctx.userId,
          pickups: { create: p.pickups.map((s, i) => ({ station_id: BigInt(s), seq: i + 1 })) },
          seats: { create: await this.seatRows(tx, b.vehicle_type_id, price) },
        },
      });
      await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'trip', entity_id: String(t.id), summary: `Tạo phơi ${p.name} (${b.depart_date} ${b.depart_time})` }, tx);
      return this.one(tx, t.id);
    });
  }

  // Sửa phơi: chặn khi đã hủy hoặc đã khởi hành (trừ người được miễn), đổi loại xe thì sinh lại ghế khi chưa có vé, ghi nhật ký.
  async update(ctx: AuthCtx, id: number, b: TripBody) {
    const date = parseDate(b.depart_date);
    if (!date) throw invalid('INVALID_DATE', 'Ngày khởi hành không hợp lệ.');
    return this.db.$transaction(async (tx) => {
      const cur = await this.load(tx, id, false);
      if (cur.status !== 'open' || cur.manifest) throw this.lockedError(cur);
      const p = await this.checkPlan(tx, b, cur);
      const crew = { vehicle: b.vehicle_id ?? null, driver: b.driver_id ?? null, helper: b.helper_id ?? null };
      await this.checkCrew(tx, b.vehicle_type_id, crew, cur);
      const typeChanged = Number(cur.vehicle_type_id) !== b.vehicle_type_id;
      // Đổi loại xe: sinh lại sơ đồ ghế (ERD quy tắc 3a); chỉ làm được khi phơi chưa có khách.
      if (typeChanged && (await ticketCount(tx, cur.id)) > 0) throw conflict('TRIP_HAS_TICKETS', 'Phơi đã có vé, không đổi được loại xe.');
      // Giá lấy lại từ bảng giá khi đổi trạm / loại xe; giữ nguyên nếu cặp không đổi (giá có thể đã nhập tay).
      const pairChanged = typeChanged || cur.from_station_id !== BigInt(b.from_station_id) || cur.to_station_id !== BigInt(b.to_station_id);
      const price = pairChanged ? await this.priceOf(tx, b.from_station_id, b.to_station_id, b.vehicle_type_id) : cur.base_price;
      // updateMany + điều kiện status / manifest: chặn đua với hủy / khởi hành chạy cùng lúc.
      const r = await tx.trip.updateMany({
        where: { id: cur.id, status: 'open', manifest: { is: null } },
        data: {
          name: p.name, trip_date: date, departure_time: p.time, direction_id: p.dir.id, route_id: BigInt(b.route_id), from_station_id: BigInt(b.from_station_id), to_station_id: BigInt(b.to_station_id),
          vehicle_type_id: BigInt(b.vehicle_type_id), base_price: price, vehicle_id: big(crew.vehicle), driver_id: big(crew.driver), helper_id: big(crew.helper), note: p.note, duration_min: b.duration_min === undefined ? undefined : b.duration_min, updated_at: new Date(), updated_by: ctx.userId,
        },
      });
      if (r.count === 0) throw this.lockedError({ status: 'departed' });
      await tx.tripPickupStation.deleteMany({ where: { trip_id: cur.id } });
      await tx.tripPickupStation.createMany({ data: p.pickups.map((s, i) => ({ trip_id: cur.id, station_id: BigInt(s), seq: i + 1 })) });
      if (typeChanged) {
        await tx.tripSeat.deleteMany({ where: { trip_id: cur.id } });
        await tx.tripSeat.createMany({ data: (await this.seatRows(tx, b.vehicle_type_id, price)).map((s) => ({ ...s, trip_id: cur.id })) });
      } else if (pairChanged) {
        await tx.tripSeat.updateMany({ where: { trip_id: cur.id, floor_type: { in: ['down', 'up'] } }, data: { price: price ?? 0 } });
      }
      await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'trip', entity_id: String(id), summary: `Sửa phơi ${p.name}` }, tx);
      return this.one(tx, cur.id);
    });
  }

  /**
   * Đổi xe / tài xế / phụ xe: khi chưa khởi hành hoặc đang Re-open (ERD: đổi được cả khi Re-open).
   * Chỉ định xe KHÁC LOẠI (vd giường 34 chỗ → phòng 24 chỗ) khi phơi chưa khởi hành: phơi đổi sang loại xe đó, sơ đồ ghế dựng lại theo sơ đồ của loại mới;
   * ghế đã có vé mà mã ghế không còn ở sơ đồ mới thì GIỮ NGUYÊN ghế (vé vẫn hợp lệ) để nhân viên chuyển vé sang ghế mới; giá niêm yết ghế trống lấy lại theo bảng giá.
   */
  async changeCrew(ctx: AuthCtx, id: number, b: CrewBody) {
    return this.db.$transaction(async (tx) => {
      const cur = await this.load(tx, id, false);
      if (cur.status !== 'open' || (cur.manifest && cur.manifest.status !== 'REOPEN')) throw this.lockedError(cur);
      const crew = { vehicle: b.vehicle_id ?? null, driver: b.driver_id ?? null, helper: b.helper_id ?? null };
      let typeId = Number(cur.vehicle_type_id);
      const veh = crew.vehicle == null ? null : await tx.vehicle.findUnique({ where: { id: BigInt(crew.vehicle) }, select: { vehicle_type_id: true, type: { select: { scope: true, is_passenger: true, default_layout_id: true, is_active: true } } } });
      const retype = veh != null && Number(veh.vehicle_type_id) !== typeId;
      if (retype) {
        if (cur.manifest) throw conflict('TRIP_DEPARTED', 'Phơi đã khởi hành: chỉ đổi được biển số cùng loại xe.');
        if (veh!.type.scope !== 'line' || !veh!.type.is_passenger || veh!.type.default_layout_id == null || !veh!.type.is_active) throw invalid('INVALID_VEHICLE', 'Xe này thuộc loại xe không chạy tuyến chở khách (hoặc chưa có sơ đồ ghế).');
        typeId = Number(veh!.vehicle_type_id);
      }
      await this.checkCrew(tx, typeId, crew, cur);
      if (retype) {
        const price = await this.priceOf(tx, Number(cur.from_station_id), Number(cur.to_station_id), typeId);
        const layout = await this.seatRows(tx, typeId, price);
        const want = new Set(layout.map((x) => x.seat_code));
        const have = await tx.tripSeat.findMany({ where: { trip_id: cur.id }, select: { id: true, seat_code: true, ticket_id: true, is_extra: true } });
        const haveCodes = new Set(have.map((x) => x.seat_code));
        // Ghế trống không còn ở sơ đồ mới (kể cả ghế phụ trống) thì bỏ; ghế có vé không còn ở sơ đồ mới thì giữ.
        await tx.tripSeat.deleteMany({ where: { id: { in: have.filter((x) => x.ticket_id == null && !want.has(x.seat_code)).map((x) => x.id) } } });
        for (const x of layout) {
          if (haveCodes.has(x.seat_code)) await tx.tripSeat.updateMany({ where: { trip_id: cur.id, seat_code: x.seat_code, is_extra: false }, data: { floor_type: x.floor_type, is_hidden: x.is_hidden, ...(have.find((h) => h.seat_code === x.seat_code)?.ticket_id == null ? { price: x.price } : {}) } });
        }
        await tx.tripSeat.createMany({ data: layout.filter((x) => !haveCodes.has(x.seat_code)).map((x) => ({ ...x, trip_id: cur.id })) });
        // Ghế có vé mà mã không còn ở sơ đồ mới → "ghế dư" (floor extra, hiện cuối sơ đồ) để nhân viên chuyển vé sang ghế trống.
        await tx.tripSeat.updateMany({ where: { id: { in: have.filter((x) => x.ticket_id != null && !x.is_extra && !want.has(x.seat_code)).map((x) => x.id) } }, data: { floor_type: 'extra', is_hidden: false } });
      }
      await tx.trip.update({ where: { id: cur.id }, data: { vehicle_id: big(crew.vehicle), driver_id: big(crew.driver), helper_id: big(crew.helper), updated_at: new Date(), updated_by: ctx.userId, ...(retype ? { vehicle_type_id: BigInt(typeId), base_price: await this.priceOf(tx, Number(cur.from_station_id), Number(cur.to_station_id), typeId) } : {}) } });
      await this.activity.log(
        ctx,
        { category: 'admin', event_type: 'update', entity: 'trip', entity_id: String(id), summary: `Đổi xe / tài xế phơi ${cur.name}`, detail: { before: { vehicle_id: num(cur.vehicle_id), driver_id: num(cur.driver_id), helper_id: num(cur.helper_id) }, after: crew } },
        tx,
      );
      return this.one(tx, cur.id);
    });
  }

  /** Hủy phơi: chỉ phơi chưa khởi hành và không còn vé (ERD quy tắc 9). */
  async cancel(ctx: AuthCtx, id: number, b: CancelBody) {
    const reason = CANCEL_REASONS.find((r) => r.id === b.cancel_reason_id);
    if (!reason) throw invalid('INVALID_REASON', 'Lý do hủy không hợp lệ.');
    return this.db.$transaction(async (tx) => {
      const cur = await this.load(tx, id, false);
      if (cur.status === 'cancelled') throw conflict('TRIP_LOCKED', 'Phơi đã hủy.');
      if (cur.manifest) throw conflict('TRIP_LOCKED', 'Phơi đã khởi hành, không hủy được.');
      const sold = await ticketCount(tx, cur.id);
      if (sold > 0) throw conflict('TRIP_HAS_TICKETS', `Phơi còn ${sold} vé — chuyển hết vé sang phơi khác rồi mới hủy.`);
      const text = packCancelReason(reason.label, blankToNull(b.cancel_note));
      const r = await tx.trip.updateMany({
        where: { id: cur.id, status: 'open', manifest: { is: null } },
        data: { status: 'cancelled', cancel_reason: text, cancelled_at: new Date(), cancelled_by: ctx.userId, updated_at: new Date(), updated_by: ctx.userId },
      });
      if (r.count === 0) throw conflict('TRIP_LOCKED', 'Phơi vừa được đổi trạng thái, vui lòng tải lại.');
      await this.activity.log(ctx, { category: 'admin', event_type: 'cancel', entity: 'trip', entity_id: String(id), summary: `Hủy phơi ${cur.name}: ${text}` }, tx);
      return this.one(tx, cur.id);
    });
  }

  // ----- phơi mẫu -----

  // Danh sách phơi mẫu (lịch chạy lặp lại).
  async listTemplates() {
    return views(this.db, await this.db.trip.findMany({ where: { is_template: true }, include: TRIP_INCLUDE, orderBy: { id: 'desc' } }));
  }

  // Tạo phơi mẫu: cùng kiểm tra như phơi thật nhưng không có ngày / ghế cụ thể.
  async createTemplate(ctx: AuthCtx, b: TemplateBody) {
    return this.db.$transaction(async (tx) => {
      const p = await this.checkPlan(tx, b);
      const t = await tx.trip.create({
        data: {
          name: p.name, trip_date: new Date(new Date().toISOString().slice(0, 10)), departure_time: p.time, direction_id: p.dir.id, route_id: BigInt(b.route_id), from_station_id: BigInt(b.from_station_id),
          to_station_id: BigInt(b.to_station_id), vehicle_type_id: BigInt(b.vehicle_type_id), note: p.note, duration_min: b.duration_min ?? null, is_template: true, is_active: b.is_active, created_by: ctx.userId,
          pickups: { create: p.pickups.map((s, i) => ({ station_id: BigInt(s), seq: i + 1 })) },
        },
      });
      await this.activity.log(ctx, { category: 'admin', event_type: 'create', entity: 'trip_template', entity_id: String(t.id), summary: `Tạo phơi mẫu ${p.name}` }, tx);
      return this.one(tx, t.id);
    });
  }

  // Sửa phơi mẫu (bật / tắt, đổi giờ, tuyến, loại xe); phơi đã sinh không đổi theo.
  async updateTemplate(ctx: AuthCtx, id: number, b: TemplateBody) {
    return this.db.$transaction(async (tx) => {
      const cur = await this.load(tx, id, true);
      const p = await this.checkPlan(tx, b, cur);
      await tx.trip.update({
        where: { id: cur.id },
        data: {
          name: p.name, departure_time: p.time, direction_id: p.dir.id, route_id: BigInt(b.route_id), from_station_id: BigInt(b.from_station_id), to_station_id: BigInt(b.to_station_id),
          vehicle_type_id: BigInt(b.vehicle_type_id), note: p.note, duration_min: b.duration_min === undefined ? undefined : b.duration_min, is_active: b.is_active, updated_at: new Date(), updated_by: ctx.userId,
        },
      });
      await tx.tripPickupStation.deleteMany({ where: { trip_id: cur.id } });
      await tx.tripPickupStation.createMany({ data: p.pickups.map((s, i) => ({ trip_id: cur.id, station_id: BigInt(s), seq: i + 1 })) });
      await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'trip_template', entity_id: String(id), summary: `Sửa phơi mẫu ${p.name}` }, tx);
      return this.one(tx, cur.id);
    });
  }

  // Xóa phơi mẫu; các phơi đã sinh từ mẫu giữ nguyên.
  async removeTemplate(ctx: AuthCtx, id: number) {
    await this.db.$transaction(async (tx) => {
      const cur = await this.load(tx, id, true);
      const used = await tx.trip.count({ where: { template_id: cur.id } });
      if (used) throw conflict('IN_USE', `Không thể xóa phơi mẫu "${cur.name}": đã sinh ${used} phơi. Hãy tắt phơi mẫu thay vì xóa.`);
      await tx.trip.delete({ where: { id: cur.id } });
      await this.activity.log(ctx, { category: 'admin', event_type: 'delete', entity: 'trip_template', entity_id: String(id), summary: `Xóa phơi mẫu ${cur.name}` }, tx);
    });
  }

  /** Tạo phơi từ phơi mẫu cho từng ngày: cùng mẫu + ngày đã có phơi CÒN HIỆU LỰC thì bỏ qua (phơi đã hủy thì tạo lại được); xe / tài xế để trống (ERD quy tắc 1). */
  async generate(ctx: AuthCtx, b: GenerateBody) {
    const days = dateList(b.from_date, b.to_date, MAX_DAYS);
    if (!days) throw invalid('INVALID_DATE', `Khoảng ngày không hợp lệ (từ ngày ≤ đến ngày, tối đa ${MAX_DAYS} ngày).`);
    const ids = [...new Set(b.template_ids)];
    if (!ids.length) throw invalid('INVALID_TEMPLATE', 'Chưa chọn phơi mẫu nào.');
    if (ids.length * days.length > MAX_GENERATE) throw invalid('TOO_MANY', `Mỗi lần chỉ tạo tối đa ${MAX_GENERATE} phơi (đang chọn ${ids.length * days.length}).`);
    return this.db.$transaction(
      async (tx) => {
        const tpls = await tx.trip.findMany({ where: { id: { in: ids.map(BigInt) }, is_template: true }, include: { pickups: true } });
        if (tpls.length !== ids.length) throw invalid('INVALID_TEMPLATE', 'Có phơi mẫu không tồn tại.');
        const off = tpls.find((t) => !t.is_active);
        if (off) throw invalid('INVALID_TEMPLATE', `Phơi mẫu "${off.name}" đang tắt.`);
        const have = await tx.trip.findMany({ where: { template_id: { in: tpls.map((t) => t.id) }, trip_date: { in: days.map((d) => new Date(d)) }, status: { not: 'cancelled' } }, select: { template_id: true, trip_date: true } });
        const taken = new Set(have.map((h) => `${h.template_id}|${h.trip_date.toISOString().slice(0, 10)}`));
        // Giá và ghế theo từng mẫu (giá tra lúc tạo phơi, không chép từ mẫu: bảng giá có thể đã đổi).
        const priceOfTpl = new Map<bigint, number | null>();
        const seatsOf = new Map<bigint, Awaited<ReturnType<TripsService['seatRows']>>>();
        for (const t of tpls) {
          const price = await this.priceOf(tx, t.from_station_id, t.to_station_id, t.vehicle_type_id);
          priceOfTpl.set(t.id, price);
          seatsOf.set(t.id, await this.seatRows(tx, Number(t.vehicle_type_id), price));
        }

        const plan = tpls.flatMap((t) => days.filter((d) => !taken.has(`${t.id}|${d}`)).map((d) => ({ t, d })));
        const made = plan.length
          ? await tx.trip.createManyAndReturn({
              skipDuplicates: true, // chỉ mục duy nhất (template_id, trip_date): lần bấm đồng thời đã tạo trước thì bỏ qua, không tạo trùng
              select: { id: true, template_id: true },
              data: plan.map(({ t, d }) => ({
                name: t.name, trip_date: new Date(d), departure_time: t.departure_time, direction_id: t.direction_id, route_id: t.route_id, from_station_id: t.from_station_id,
                to_station_id: t.to_station_id, vehicle_type_id: t.vehicle_type_id, base_price: priceOfTpl.get(t.id) ?? null, note: t.note, duration_min: t.duration_min, template_id: t.id, created_by: ctx.userId,
              })),
            })
          : [];
        const byId = new Map(tpls.map((t) => [t.id, t]));
        await tx.tripPickupStation.createMany({ data: made.flatMap((m) => byId.get(m.template_id!)!.pickups.map((p) => ({ trip_id: m.id, station_id: p.station_id, seq: p.seq }))) });
        await tx.tripSeat.createMany({ data: made.flatMap((m) => (seatsOf.get(m.template_id!) ?? []).map((s) => ({ ...s, trip_id: m.id }))) });
        const out = { created: made.length, skipped: tpls.length * days.length - made.length };
        await this.activity.log(ctx, { category: 'admin', event_type: 'bulk_create', entity: 'trip', summary: `Tạo phơi hàng loạt ${b.from_date} – ${b.to_date}: ${out.created} phơi, bỏ qua ${out.skipped}`, detail: { template_ids: ids, ...out } }, tx);
        return out;
      },
      { timeout: 60_000 },
    );
  }
}

// ---------- Controller ----------

// Màn Phơi xe: ai có một trong các quyền phơi thì xem được; ghi cần đúng quyền (frontend: phơi mẫu theo quyền tạo phơi).
const READ = ['create_trip', 'edit_trip', 'delete_trip', 'print_trip', 'assign_depart_reopen', 'manage_trip_templates'] as const;
const id = () => new IdPipe(MAX_ID);

// Controller Trips: gắn route với service, quyền do @RequirePermission khai báo (guard toàn cục kiểm).
@Controller('admin')
@UseInterceptors(NotifyChangeInterceptor)
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @RequirePermission(...READ) @Get('trips')
  list(@Query() q: ListQuery) { return this.trips.list(q); }
  @RequirePermission('create_trip') @Post('trips')
  create(@Auth() ctx: AuthCtx, @Body() b: TripBody) { return this.trips.create(ctx, b); }
  @RequirePermission('edit_trip') @Patch('trips/:id')
  update(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: TripBody) { return this.trips.update(ctx, i, b); }
  // Chỉ định xe ở màn Đặt vé thuộc quyền assign_depart_reopen ("Chỉ định xe, khởi hành, re-open"), nên quyền này cũng được đổi xe / tài xế.
  @RequirePermission('edit_trip', 'assign_depart_reopen') @Patch('trips/:id/crew')
  crew(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: CrewBody) { return this.trips.changeCrew(ctx, i, b); }
  @RequirePermission('delete_trip') @Post('trips/:id/cancel') @HttpCode(200)
  cancel(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: CancelBody) { return this.trips.cancel(ctx, i, b); }

  // A3: hủy nhiều phơi một lần (cùng lý do), từng phơi một giao dịch riêng; phơi lỗi (đã có vé, đã khởi hành…) không làm hỏng cả lô.
  @RequirePermission('delete_trip') @Post('trips/cancel-many') @HttpCode(200)
  cancelMany(@Auth() ctx: AuthCtx, @Body() b: CancelManyBody) { return bulk(b.ids, (i) => this.trips.cancel(ctx, i, b)); }

  @RequirePermission(...READ) @Get('trip-templates')
  listTemplates() { return this.trips.listTemplates(); }
  @RequirePermission('manage_trip_templates') @Post('trip-templates/generate') @HttpCode(200)
  generate(@Auth() ctx: AuthCtx, @Body() b: GenerateBody) { return this.trips.generate(ctx, b); }
  @RequirePermission('manage_trip_templates') @Post('trip-templates')
  createTemplate(@Auth() ctx: AuthCtx, @Body() b: TemplateBody) { return this.trips.createTemplate(ctx, b); }
  @RequirePermission('manage_trip_templates') @Patch('trip-templates/:id')
  updateTemplate(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: TemplateBody) { return this.trips.updateTemplate(ctx, i, b); }
  @RequirePermission('manage_trip_templates') @Delete('trip-templates/:id') @HttpCode(204)
  removeTemplate(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.trips.removeTemplate(ctx, i); }

  @RequirePermission(...READ) @Get('cancel-reasons')
  reasons(@Query() q: ReasonQuery) {
    // Danh mục hiện chỉ có lý do hủy phơi (applies_to = trip); loại khác chưa có dữ liệu.
    return q.applies_to && q.applies_to !== 'trip' ? [] : CANCEL_REASONS.map((r, i) => ({ id: r.id, code: r.code, label: r.label, applies_to: 'trip', sort_order: i, is_active: true }));
  }
}
