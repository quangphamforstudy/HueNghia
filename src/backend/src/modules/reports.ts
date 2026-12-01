import { Controller, Get, Injectable, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { invalid } from '../common/api-error';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { visibleStationIds } from '../common/hr-access';
import { parseDate } from '../common/rules';

type Q = Record<string, string | undefined>;

const VN_OFFSET = '+07:00'; // from/to là ngày theo giờ địa phương (Asia/Ho_Chi_Minh)
const DAY_MS = 86_400_000;

// Nghiệp vụ Nhật ký hoạt động (activity_logs): lọc theo ngày / loại / người / từ khóa, phân trang, đếm theo nhóm sự kiện.
@Injectable()
export class ActivityLogsService {
  constructor(private readonly db: PrismaService) {}

  // Dựng điều kiện lọc từ query; ngày sai → INVALID_DATE; giờ tính theo múi giờ Việt Nam (UTC+7).
  private where(q: Q): Prisma.ActivityLogWhereInput {
    const and: Prisma.ActivityLogWhereInput[] = [];
    if (q.from) {
      if (!parseDate(q.from)) throw invalid('INVALID_DATE', 'Ngày bắt đầu không hợp lệ.');
      and.push({ occurred_at: { gte: new Date(`${q.from}T00:00:00${VN_OFFSET}`) } });
    }
    if (q.to) {
      if (!parseDate(q.to)) throw invalid('INVALID_DATE', 'Ngày kết thúc không hợp lệ.');
      and.push({ occurred_at: { lt: new Date(new Date(`${q.to}T00:00:00${VN_OFFSET}`).getTime() + DAY_MS) } }); // gồm cả ngày `to`
    }
    if (q.category) {
      if (q.category !== 'auth' && q.category !== 'admin') throw invalid('INVALID_CATEGORY', 'Nhóm nhật ký không hợp lệ.');
      and.push({ category: q.category });
    }
    if (q.entity) and.push({ entity: q.entity });
    if (q.event_type) and.push({ event_type: q.event_type });
    const kw = q.q?.trim();
    if (kw) {
      const has = { contains: kw, mode: 'insensitive' as const };
      and.push({ OR: [{ username: has }, { entity_id: has }, { summary: has }, { ip: has }] });
    }
    return { AND: and };
  }

  // Trả một trang nhật ký (limit tối đa 200, offset ≥ 0) cùng tổng số và số lượng theo nhóm.
  async list(q: Q) {
    const where = this.where(q);
    const limit = Math.min(Math.max(parseInt(q.limit ?? '', 10) || 50, 1), 200);
    const offset = Math.max(parseInt(q.offset ?? '', 10) || 0, 0);
    const [rows, total, groups] = await Promise.all([
      this.db.activityLog.findMany({ where, orderBy: [{ occurred_at: 'desc' }, { id: 'desc' }], take: limit, skip: offset }),
      this.db.activityLog.count({ where }),
      this.db.activityLog.groupBy({ by: ['event_type'], where, _count: { _all: true } }),
    ]);
    return {
      items: rows.map((r) => ({ ...r, id: Number(r.id), occurred_at: r.occurred_at.toISOString() })),
      total,
      counts: Object.fromEntries(groups.map((g) => [g.event_type, g._count._all])),
    };
  }
}

// Route GET /api/admin/activity-logs (cần view_activity_logs).
@Controller()
export class ActivityLogsController {
  constructor(private readonly logs: ActivityLogsService) {}

  @RequirePermission('view_activity_logs') @Get('admin/activity-logs')
  list(@Query() q: Q) {
    return this.logs.list(q);
  }
}

// Thống kê nhân sự (ERD_NhanSu v3.2): số phơi tuyến / chặng trung chuyển của tài xế (kind=driver) hoặc lơ xe (kind=helper).
// Danh sách = nhân viên TỪNG được gán (toàn bộ lịch sử); from/to chỉ giới hạn phần ĐẾM (người không có chuyến vẫn trả 0). region / station lọc NGƯỜI theo trạm làm việc đang áp dụng.
@Injectable()
export class HrStatsService {
  constructor(private readonly db: PrismaService) {}

  async trips(ctx: AuthCtx, q: Q) {
    const kind = q.kind === 'helper' ? 'helper' : q.kind === 'driver' || !q.kind ? 'driver' : null;
    if (!kind) throw invalid('VALIDATION_ERROR', 'kind phải là driver hoặc helper.');
    const date = (v: string | undefined) => {
      if (!v) return null;
      const d = parseDate(v);
      if (!d) throw invalid('INVALID_DATE', 'Ngày không hợp lệ (dd/mm/yyyy).');
      return d;
    };
    const [from, to] = [date(q.from), date(q.to)];
    const region = q.region || null;
    const station = q.station && /^\d{1,15}$/.test(q.station) ? BigInt(q.station) : q.station ? (() => { throw invalid('VALIDATION_ERROR', 'Trạm không hợp lệ.'); })() : null;
    const vis = await visibleStationIds(this.db, ctx);
    // Trạm làm việc đang áp dụng của nhân viên = trạm gán lẻ HỢP trạm đang bật của khu vực đang gán.
    const work = Prisma.sql`SELECT es.employee_id, es.station_id FROM employee_stations es WHERE es.valid_to IS NULL
      UNION SELECT sr.employee_id, st.id FROM employee_scope_regions sr JOIN stations st ON st.region_id = sr.region_id AND st.active WHERE sr.valid_to IS NULL`;
    const visCond = vis ? Prisma.sql`AND w.station_id = ANY(${[...vis].map(BigInt)}::bigint[])` : Prisma.empty;
    const col = kind === 'driver' ? Prisma.sql`driver_id` : Prisma.sql`helper_id`;
    const shuttle = kind === 'driver'
      ? Prisma.sql`(SELECT count(*)::int FROM shuttle_assignments sa WHERE sa.driver_id = e.id AND sa.status = 'done' AND (${from}::date IS NULL OR (sa.completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= ${from}::date) AND (${to}::date IS NULL OR (sa.completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= ${to}::date))`
      : Prisma.sql`0`;
    return this.db.$queryRaw`
      SELECT e.id::int AS employee_id, e.employee_code, e.full_name, e.phone_number,
             (SELECT count(*)::int FROM trips t WHERE t.${col} = e.id AND NOT t.is_template AND t.status <> 'cancelled' AND (${from}::date IS NULL OR t.trip_date >= ${from}::date) AND (${to}::date IS NULL OR t.trip_date <= ${to}::date)) AS line_trips,
             ${shuttle} AS shuttle_legs
      FROM employees e
      WHERE (EXISTS (SELECT 1 FROM trips t WHERE t.${col} = e.id AND NOT t.is_template) ${kind === 'driver' ? Prisma.sql`OR EXISTS (SELECT 1 FROM shuttle_assignments sa WHERE sa.driver_id = e.id)` : Prisma.empty})
        AND EXISTS (SELECT 1 FROM (${work}) w LEFT JOIN stations ws ON ws.id = w.station_id LEFT JOIN regions wr ON wr.id = ws.region_id
                    WHERE w.employee_id = e.id ${visCond} AND (${station}::bigint IS NULL OR w.station_id = ${station}::bigint) AND (${region}::text IS NULL OR wr.code = ${region}::text))
      ORDER BY e.full_name, e.id`;
  }
}

// Route /api/admin/hr-stats/trips (cần view_staff_stats).
@Controller('admin/hr-stats')
export class HrStatsController {
  constructor(private readonly stats: HrStatsService) {}

  @RequirePermission('view_staff_stats') @Get('trips')
  trips(@Auth() ctx: AuthCtx, @Query() q: Q) { return this.stats.trips(ctx, q); }
}
