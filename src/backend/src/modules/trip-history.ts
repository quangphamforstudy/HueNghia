// Lịch sử phơi xe (Admin > Phòng vé; khóa view_trip_history) — hợp đồng ở src/frontend/entities/trip-history/api/tripHistoryApi.ts, dữ liệu theo Plan/ERD_Phoi.
// Chỉ ĐỌC: khởi hành (trip_manifests), Re-open (trip_reopen_events), phơi đã hủy (trips), diễn biến trong ngày (activity_logs entity = trip). Phân trang limit / offset, mới nhất trước.
// Phạm vi trạm: người không phải admin gốc chỉ thấy phơi có trạm đi hoặc trạm đến nằm trong trạm xem được.
import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { invalid } from '../common/api-error';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { visibleStationIds } from '../common/hr-access';

// Query chung: từ khóa + khoảng ngày + phân trang.
class ListQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
  @IsOptional() @IsString() @MaxLength(10) limit?: string;
  @IsOptional() @IsString() @MaxLength(10) offset?: string;
}
// Query diễn biến một ngày.
class DailyQuery {
  @IsOptional() @IsString() @MaxLength(10) date?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}

const date = (v: string | undefined, what: string) => {
  if (v == null || v === '') return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw invalid('VALIDATION_ERROR', `${what} không hợp lệ (dd/mm/yyyy).`);
  return d;
};
const page = (q: ListQuery) => ({ limit: Math.min(200, Math.max(1, Number(q.limit) || 20)), offset: Math.max(0, Number(q.offset) || 0) });
const like = (q: string | undefined) => (q?.trim() ? `%${q.trim().toLowerCase().replace(/[\\%_]/g, '\\$&')}%` : null);

// Nghiệp vụ đọc lịch sử phơi.
@Injectable()
export class TripHistoryService {
  constructor(private readonly db: PrismaService) {}

  /** Điều kiện phạm vi trạm (alias `tr` = trips). */
  private async scope(ctx: AuthCtx) {
    const vis = await visibleStationIds(this.db, ctx);
    if (!vis) return Prisma.sql`TRUE`;
    const ids = [...vis].map(BigInt);
    return Prisma.sql`(tr.from_station_id = ANY(${ids}::bigint[]) OR tr.to_station_id = ANY(${ids}::bigint[]))`;
  }

  async departures(ctx: AuthCtx, q: ListQuery) {
    const [from, to, sc, kw] = [date(q.from, 'Từ ngày'), date(q.to, 'Đến ngày'), await this.scope(ctx), like(q.q)];
    const { limit, offset } = page(q);
    const where = Prisma.sql`NOT tr.is_template AND ${sc} AND (${from}::date IS NULL OR COALESCE(m.trip_date, tr.trip_date) >= ${from}::date) AND (${to}::date IS NULL OR COALESCE(m.trip_date, tr.trip_date) <= ${to}::date)
      AND (${kw}::text IS NULL OR lower(tr.name) LIKE ${kw} OR lower(COALESCE(m.plate, '')) LIKE ${kw} OR lower(COALESCE(m.driver_name, '')) LIKE ${kw} OR lower(COALESCE(m.helper_name, '')) LIKE ${kw})`;
    const [items, [{ n }]] = await Promise.all([
      this.db.$queryRaw`
        SELECT tr.id::int AS trip_id, COALESCE(m.trip_label, tr.name) AS trip_label, rt.label AS route_label, to_char(COALESCE(m.trip_date, tr.trip_date), 'YYYY-MM-DD') AS trip_date,
               to_char(COALESCE(m.departure_time, tr.departure_time), 'HH24:MI') AS departure_time, m.plate, m.driver_name, m.helper_name, m.created_at AS departed_at,
               COALESCE(e.full_name, u.username) AS departed_by_name, m.orig_ticket_count, m.orig_passenger_count,
               CASE WHEN m.frozen_at IS NOT NULL THEN 'MANIFEST_CLOSED' ELSE m.status END AS status, m.frozen_at
        FROM trip_manifests m JOIN trips tr ON tr.id = m.trip_id LEFT JOIN routes rt ON rt.id = tr.route_id LEFT JOIN users u ON u.user_id = m.created_by LEFT JOIN employees e ON e.id = u.employee_id
        WHERE ${where} ORDER BY m.created_at DESC, tr.id DESC LIMIT ${limit} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM trip_manifests m JOIN trips tr ON tr.id = m.trip_id WHERE ${where}`,
    ]);
    return { items, total: n };
  }

  async reopens(ctx: AuthCtx, q: ListQuery) {
    const [from, to, sc, kw] = [date(q.from, 'Từ ngày'), date(q.to, 'Đến ngày'), await this.scope(ctx), like(q.q)];
    const { limit, offset } = page(q);
    const where = Prisma.sql`${sc} AND (${from}::date IS NULL OR (re.opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= ${from}::date) AND (${to}::date IS NULL OR (re.opened_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= ${to}::date)
      AND (${kw}::text IS NULL OR lower(tr.name) LIKE ${kw} OR lower(COALESCE(m.plate, '')) LIKE ${kw} OR lower(COALESCE(re.reason, '')) LIKE ${kw})`;
    const [items, [{ n }]] = await Promise.all([
      this.db.$queryRaw`
        SELECT re.id::int AS reopen_event_id, tr.id::int AS trip_id, COALESCE(m.trip_label, tr.name) AS trip_label, re.seq, re.status, re.reason, re.opened_at, COALESCE(oe.full_name, ou.username) AS opened_by_name,
               re.closed_at, COALESCE(ce.full_name, cu.username) AS closed_by_name, re.tickets_added, re.passengers_added, re.amount_added
        FROM trip_reopen_events re JOIN trip_manifests m ON m.trip_id = re.trip_id JOIN trips tr ON tr.id = re.trip_id
        LEFT JOIN users ou ON ou.user_id = re.opened_by LEFT JOIN employees oe ON oe.id = ou.employee_id LEFT JOIN users cu ON cu.user_id = re.closed_by LEFT JOIN employees ce ON ce.id = cu.employee_id
        WHERE ${where} ORDER BY re.opened_at DESC, re.id DESC LIMIT ${limit} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM trip_reopen_events re JOIN trip_manifests m ON m.trip_id = re.trip_id JOIN trips tr ON tr.id = re.trip_id WHERE ${where}`,
    ]);
    return { items, total: n };
  }

  async cancelled(ctx: AuthCtx, q: ListQuery) {
    const [from, to, sc, kw] = [date(q.from, 'Từ ngày'), date(q.to, 'Đến ngày'), await this.scope(ctx), like(q.q)];
    const { limit, offset } = page(q);
    const where = Prisma.sql`tr.status = 'cancelled' AND NOT tr.is_template AND ${sc} AND (${from}::date IS NULL OR tr.trip_date >= ${from}::date) AND (${to}::date IS NULL OR tr.trip_date <= ${to}::date)
      AND (${kw}::text IS NULL OR lower(tr.name) LIKE ${kw} OR lower(COALESCE(tr.cancel_reason, '')) LIKE ${kw})`;
    const [items, [{ n }]] = await Promise.all([
      this.db.$queryRaw`
        SELECT tr.id::int AS trip_id, tr.name AS trip_label, rt.label AS route_label, to_char(tr.trip_date, 'YYYY-MM-DD') AS trip_date, to_char(tr.departure_time, 'HH24:MI') AS departure_time,
               tr.cancel_reason, tr.cancelled_at, COALESCE(e.full_name, u.username) AS cancelled_by_name
        FROM trips tr LEFT JOIN routes rt ON rt.id = tr.route_id LEFT JOIN users u ON u.user_id = tr.cancelled_by LEFT JOIN employees e ON e.id = u.employee_id
        WHERE ${where} ORDER BY tr.cancelled_at DESC NULLS LAST, tr.id DESC LIMIT ${limit} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM trips tr WHERE ${where}`,
    ]);
    return { items, total: n };
  }

  /** Toàn bộ diễn biến phơi của MỘT ngày (theo giờ xảy ra, giờ VN), mới nhất trước; đọc từ nhật ký thao tác phơi. */
  async daily(ctx: AuthCtx, q: DailyQuery) {
    const d = date(q.date, 'Ngày');
    if (!d) throw invalid('VALIDATION_ERROR', 'Chọn ngày.');
    const [sc, kw] = [await this.scope(ctx), like(q.q)];
    return this.db.$queryRaw`
      SELECT l.id::int AS event_id, l.occurred_at, COALESCE(tr.id, 0)::int AS trip_id, COALESCE(tr.name, left(l.summary, 80)) AS trip_label,
             CASE l.event_type WHEN 'open_reopen' THEN 'reopen' WHEN 'close_reopen' THEN 'reopen_close' ELSE l.event_type END AS event, l.summary AS detail, COALESCE(e.full_name, l.username) AS user_name
      FROM activity_logs l LEFT JOIN trips tr ON l.entity_id ~ '^[0-9]+$' AND tr.id = l.entity_id::bigint LEFT JOIN users u ON u.user_id = l.user_id LEFT JOIN employees e ON e.id = u.employee_id
      WHERE l.entity = 'trip' AND l.event_type IN ('create', 'bulk_create', 'update', 'cancel', 'depart', 'open_reopen', 'close_reopen', 'freeze', 'close')
        AND (l.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = ${d}::date AND (tr.id IS NULL OR ${sc})
        AND (${kw}::text IS NULL OR lower(COALESCE(tr.name, '')) LIKE ${kw} OR lower(COALESCE(l.summary, '')) LIKE ${kw})
      ORDER BY l.occurred_at DESC, l.id DESC LIMIT 2000`;
  }
}

// Route /api/admin/trip-history/*: khóa view_trip_history.
@Controller('admin/trip-history')
export class TripHistoryController {
  constructor(private readonly s: TripHistoryService) {}

  @Get('departures') @RequirePermission('view_trip_history')
  departures(@Auth() ctx: AuthCtx, @Query() q: ListQuery) { return this.s.departures(ctx, q); }
  @Get('reopens') @RequirePermission('view_trip_history')
  reopens(@Auth() ctx: AuthCtx, @Query() q: ListQuery) { return this.s.reopens(ctx, q); }
  @Get('cancelled') @RequirePermission('view_trip_history')
  cancelled(@Auth() ctx: AuthCtx, @Query() q: ListQuery) { return this.s.cancelled(ctx, q); }
  @Get('daily') @RequirePermission('view_trip_history')
  daily(@Auth() ctx: AuthCtx, @Query() q: DailyQuery) { return this.s.daily(ctx, q); }
}
