// Module Kế toán (Admin > Kế toán) — hợp đồng ở src/frontend/entities/accounting/api/accountingApi.ts, dữ liệu theo Plan/ERD_KeToan (đã chốt 31/10/2026).
// Doanh thu phơi đã đóng băng + duyệt (K1–K3) · danh mục chi (K10) · yêu cầu chi → phiếu chi (K4–K8, người duyệt ≠ người nhập) · báo cáo lãi / lỗ sống (K13)
// · các sổ nghiệp vụ: sổ dầu, tài sản cố định (khấu hao suy ra), công nợ đối tác, đăng kiểm / bảo hiểm xe (K12). Mọi ghi là MỘT giao dịch + nhật ký; phạm vi trạm theo K9.
import { Body, Controller, Get, HttpCode, Injectable, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { conflict, forbidden, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { visibleStationIds } from '../common/hr-access';
import { IdPipe } from '../common/id.pipe';
import { blankToNull } from '../common/rules';
import { REPORT_PERIODS, ReportPeriod, actualPer100, complianceStatus, depreciation, periodRange } from '../common/accounting-rules';
import { vnToday } from '../common/agent-rules';
import { dbError } from '../common/db-error';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const MAX_MONEY = 9_000_000_000_000; // < 2^53, bigint của DB
const PAY_METHODS = ['Tiền mặt', 'Chuyển khoản', 'VETC'] as const;
const DEBT_METHODS = ['Tiền mặt', 'Chuyển khoản'] as const;
const REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];
const id = () => new IdPipe(MAX_ID);
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const dateOf = (s: string) => new Date(`${s}T00:00:00Z`);

// Khóa quyền theo nhóm màn hình (K15).
const K = {
  revenue: ['manage_thu_ledger', 'approve_revenue'],
  chiRead: ['manage_chi_ledger', 'create_expense_request', 'approve_expense_request', 'manage_chi_categories', 'view_revenue_overview'],
  ledgerRead: ['view_ledgers', 'manage_ledgers'],
  all: ['manage_thu_ledger', 'approve_revenue', 'manage_chi_ledger', 'create_expense_request', 'approve_expense_request', 'manage_chi_categories', 'view_revenue_overview', 'view_ledgers', 'manage_ledgers'],
};

// ---------- DTO ----------

class NameBody {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
}
class GroupPatch extends NameBody {
  @IsOptional() @IsBoolean() is_active?: boolean;
}
class CategoryBody extends NameBody {
  @IsInt() @Min(1) @Max(MAX_ID) group_id: number;
}
class CategoryPatch extends NameBody {
  @IsOptional() @IsBoolean() is_active?: boolean;
}
class RequestBody {
  @IsInt() @Min(1) @Max(MAX_ID) station_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) category_id: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) vehicle_id?: number | null;
  @IsString() @MinLength(1) @MaxLength(200) payee: string;
  @IsInt() @Min(1) @Max(MAX_MONEY) amount: number;
  @IsString() @MinLength(1) @MaxLength(1000) reason: string;
}
class RequestPatch extends RequestBody {
  @IsInt() @Min(1) revision: number;
}
class ReasonBody {
  @IsString() @MinLength(1) @MaxLength(500) reason: string;
}
class ApproveBody {
  @IsInt() @Min(1) revision: number;
  @IsIn(PAY_METHODS) payment_method: string;
}
class RejectBody extends ReasonBody {
  @IsInt() @Min(1) revision: number;
}
class VoucherBody {
  @IsInt() @Min(1) @Max(MAX_ID) station_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) category_id: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) vehicle_id?: number | null;
  @IsString() @MinLength(1) @MaxLength(200) payee: string;
  @IsInt() @Min(1) @Max(MAX_MONEY) amount: number;
  @IsDateString({ strict: true }) voucher_date: string;
  @IsIn(PAY_METHODS) payment_method: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
class RevenueQuery {
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
  @IsOptional() @IsString() @MaxLength(20) station_id?: string;
  /** Chỉ cho /revenue: lọc theo xe (biển số chụp lúc khởi hành; chưa chụp thì xe đang gán cho phơi). */
  @IsOptional() @IsString() @MaxLength(20) vehicle_id?: string;
}
class ApproveRevenueBody {
  @IsInt({ each: true }) @Min(1, { each: true }) @Max(MAX_ID, { each: true }) trip_ids: number[];
}
class RequestQuery extends RevenueQuery {
  @IsOptional() @IsIn(['mine', 'all']) scope?: string;
  @IsOptional() @IsString() @MaxLength(20) status?: string;
  @IsOptional() @IsString() @MaxLength(20) category_id?: string;
}
class ReportQuery {
  @IsOptional() @IsString() @MaxLength(10) period?: string;
  @IsOptional() @IsString() @MaxLength(10) date?: string;
  @IsOptional() @IsString() @MaxLength(20) station_id?: string;
}
class FuelBody {
  @IsDateString({ strict: true }) log_date: string;
  @IsInt() @Min(1) @Max(MAX_ID) vehicle_id: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) driver_id?: number | null;
  @IsOptional() @IsString() @MaxLength(100) trip_code?: string | null;
  @IsInt() @Min(1) @Max(100_000) distance_km: number;
  @IsNumber() @Min(0.01) @Max(100_000) fuel_liters: number;
  @IsNumber() @Min(0.01) @Max(1000) standard_l_per_100km: number;
  @IsInt() @Min(0) @Max(2_000_000_000) fuel_cost: number;
  @IsOptional() @IsString() @MaxLength(200) fuel_station?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
class AssetBody {
  @IsString() @MinLength(1) @MaxLength(100) asset_code: string;
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsString() @MinLength(1) @MaxLength(100) category: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) vehicle_id?: number | null;
  @IsInt() @Min(1) @Max(MAX_MONEY) original_value: number;
  @IsInt() @Min(1) @Max(1200) useful_months: number;
  @IsDateString({ strict: true }) in_service_date: string;
  @IsString() @MinLength(1) @MaxLength(100) status: string;
}
class DebtQuery {
  @IsOptional() @IsIn(['RECEIVABLE', 'PAYABLE']) direction?: string;
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
}
class DebtBody {
  @IsIn(['RECEIVABLE', 'PAYABLE']) direction: string;
  @IsString() @MinLength(1) @MaxLength(200) partner_name: string;
  @IsString() @MinLength(1) @MaxLength(200) category: string;
  @IsInt() @Min(1) @Max(MAX_MONEY) total_amount: number;
  @IsOptional() @IsDateString({ strict: true }) due_date?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
class DebtPaymentBody {
  @IsDateString({ strict: true }) paid_at: string;
  @IsInt() @Min(1) @Max(MAX_MONEY) amount: number;
  @IsIn(DEBT_METHODS) method: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
class ComplianceBody {
  @IsOptional() @IsDateString({ strict: true }) inspection_due_date?: string | null;
  @IsOptional() @IsDateString({ strict: true }) compulsory_insurance_due_date?: string | null;
  @IsOptional() @IsDateString({ strict: true }) hull_insurance_due_date?: string | null;
  @IsOptional() @IsDateString({ strict: true }) badge_due_date?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}

const optId = (v: string | undefined, what: string) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_ID) throw invalid('VALIDATION_ERROR', `${what} không hợp lệ.`);
  return BigInt(n);
};
const optDate = (v: string | undefined, what: string) => {
  if (v == null || v === '') return null;
  const d = dateOf(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw invalid('VALIDATION_ERROR', `${what} không hợp lệ (dd/mm/yyyy).`);
  return d;
};
/** Điều kiện SQL "cột trạm nằm trong tập xem được" (K9); null = mọi trạm. */
const stIn = (col: string, vis: Set<number> | null) => (vis ? Prisma.sql`${Prisma.raw(col)} = ANY(${[...vis].map(BigInt)}::bigint[])` : Prisma.sql`TRUE`);

// Nghiệp vụ Kế toán.
@Injectable()
export class AccountingService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  private run<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    return this.db.$transaction(fn, { timeout: 30_000 }).catch((e) => {
      throw dbError(e);
    });
  }
  private log(tx: Db, ctx: AuthCtx, event: string, entity: string, entityId: bigint | string, summary: string, detail: object = {}) {
    return this.activity.log(ctx, { category: 'admin', event_type: event, entity, entity_id: String(entityId), summary, detail }, tx);
  }
  private has = (ctx: AuthCtx, key: string) => ctx.isAdmin || ctx.permissions.includes(key);
  private need(ctx: AuthCtx, keys: readonly string[]) {
    if (!ctx.isAdmin && !keys.some((k) => ctx.permissions.includes(k))) throw forbidden(`Bạn không có quyền thực hiện thao tác này (cần ${keys.join(' hoặc ')}).`);
  }
  /** Trạm trong phạm vi (K9): người không phải admin gốc chỉ được dùng trạm xem được; trạm hệ thống không dùng cho chi. */
  private async assertStation(tx: Db, ctx: AuthCtx, stationId: number) {
    const vis = await visibleStationIds(tx, ctx);
    if (vis && !vis.has(stationId)) throw forbidden('Trạm này nằm ngoài phạm vi xem của bạn.');
    if (!(await tx.station.count({ where: { id: BigInt(stationId), is_system: false } }))) throw invalid('VALIDATION_ERROR', 'Trạm không tồn tại.');
  }
  private async assertCategory(tx: Db, categoryId: number, vehicleId?: number | null) {
    const c = await tx.expenseCategory.findUnique({ where: { id: BigInt(categoryId) } });
    if (!c || !c.is_active) throw invalid('VALIDATION_ERROR', 'Hạng mục chi không tồn tại hoặc đã tắt.');
    if (vehicleId != null && !(await tx.vehicle.count({ where: { id: BigInt(vehicleId) } }))) throw invalid('VALIDATION_ERROR', 'Xe không tồn tại.');
  }

  // ---------- dùng chung ----------

  async options(ctx: AuthCtx) {
    this.need(ctx, K.all);
    const vis = await visibleStationIds(this.db, ctx);
    const [stations, vehicles, drivers, own] = await Promise.all([
      this.db.station.findMany({ where: { is_system: false, active: true, ...(vis ? { id: { in: [...vis].map(BigInt) } } : {}) }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { id: true, name: true } }),
      this.db.vehicle.findMany({ where: { is_active: true }, orderBy: { plate: 'asc' }, select: { id: true, plate: true } }),
      this.db.employee.findMany({ where: { license: { not: null } }, orderBy: { full_name: 'asc' }, select: { id: true, full_name: true } }),
      ctx.employeeId == null ? null : this.db.employeeStation.findFirst({ where: { employee_id: BigInt(ctx.employeeId), is_primary: true, valid_to: null }, select: { station_id: true } }),
    ]);
    return {
      stations: stations.map((s) => ({ id: Number(s.id), name: s.name })),
      vehicles: vehicles.map((v) => ({ id: Number(v.id), plate: v.plate })),
      drivers: drivers.map((d) => ({ id: Number(d.id), name: d.full_name })),
      default_station_id: own ? Number(own.station_id) : stations[0] ? Number(stations[0].id) : null,
    };
  }

  // ---------- doanh thu ----------

  async revenue(ctx: AuthCtx, q: RevenueQuery) {
    this.need(ctx, K.revenue);
    const vis = await visibleStationIds(this.db, ctx);
    const from = optDate(q.from, 'Từ ngày');
    const to = optDate(q.to, 'Đến ngày');
    const st = optId(q.station_id, 'Trạm');
    const vid = optId(q.vehicle_id, 'Xe');
    const plate = vid == null ? null : (await this.db.vehicle.findUnique({ where: { id: BigInt(vid) }, select: { plate: true } }))?.plate;
    if (vid != null && plate == null) throw invalid('VALIDATION_ERROR', 'Xe không tồn tại.');
    const range = Prisma.sql`(${from}::date IS NULL OR COALESCE(m.trip_date, tr.trip_date) >= ${from}::date) AND (${to}::date IS NULL OR COALESCE(m.trip_date, tr.trip_date) <= ${to}::date)
      AND (${st}::bigint IS NULL OR tr.from_station_id = ${st}::bigint OR tr.to_station_id = ${st}::bigint)
      AND (${plate ?? null}::text IS NULL OR COALESCE(m.plate, (SELECT vv.plate FROM vehicles vv WHERE vv.id = tr.vehicle_id)) = ${plate ?? null}::text)
      AND (${vis ? Prisma.sql`tr.from_station_id = ANY(${[...(vis ?? [])].map(BigInt)}::bigint[]) OR tr.to_station_id = ANY(${[...(vis ?? [])].map(BigInt)}::bigint[])` : Prisma.sql`TRUE`})`;
    const trips = await this.db.$queryRaw`
      SELECT tr.id::int AS trip_id, tr.name AS trip_code, to_char(COALESCE(m.trip_date, tr.trip_date), 'YYYY-MM-DD') AS trip_date, to_char(COALESCE(m.departure_time, tr.departure_time), 'HH24:MI') AS departure_time,
             rt.label AS route_name, d.label AS direction_name, COALESCE(m.plate, v.plate) AS plate, concat_ws(' / ', m.driver_name, m.helper_name) AS crew,
             c.ticket_count, c.total_amount, c.cash_amount, c.transfer_amount, c.unpaid_amount, c.agent_ticket_count, c.agent_amount,
             ra.approved_at, COALESCE(e.full_name, u.username) AS approved_by_name
      FROM trip_closings c JOIN trips tr ON tr.id = c.trip_id JOIN trip_manifests m ON m.trip_id = tr.id AND m.frozen_at IS NOT NULL
      LEFT JOIN routes rt ON rt.id = tr.route_id LEFT JOIN directions d ON d.id = tr.direction_id LEFT JOIN vehicles v ON v.id = tr.vehicle_id
      LEFT JOIN revenue_approvals ra ON ra.trip_id = tr.id LEFT JOIN users u ON u.user_id = ra.approved_by LEFT JOIN employees e ON e.id = u.employee_id
      WHERE ${range} ORDER BY COALESCE(m.trip_date, tr.trip_date) DESC, tr.departure_time DESC, tr.id DESC`;
    // Phơi đã khởi hành nhưng CHƯA đóng băng: chưa có số liệu doanh thu, hiện để nhắc (K2).
    const unfrozen = await this.db.$queryRaw`
      SELECT tr.id::int AS trip_id, tr.name AS trip_code, to_char(COALESCE(m.trip_date, tr.trip_date), 'YYYY-MM-DD') AS trip_date
      FROM trips tr JOIN trip_manifests m ON m.trip_id = tr.id AND m.frozen_at IS NULL
      WHERE NOT tr.is_template AND tr.status <> 'cancelled' AND ${range} ORDER BY COALESCE(m.trip_date, tr.trip_date), tr.id`;
    return { trips, unfrozen };
  }

  /** Duyệt doanh thu (K3): MỖI PHƠI MỘT giao dịch; phơi đã duyệt bỏ qua; phơi chưa đóng băng / ngoài phạm vi báo lỗi riêng từng dòng. */
  async approveRevenue(ctx: AuthCtx, b: ApproveRevenueBody) {
    this.need(ctx, ['approve_revenue']);
    const vis = await visibleStationIds(this.db, ctx);
    const out: { trip_id: number; ok: boolean; message: string }[] = [];
    for (const tripId of [...new Set(b.trip_ids)]) {
      try {
        await this.run(async (tx) => {
          const [t] = await tx.$queryRaw<{ id: bigint; from_station_id: bigint; to_station_id: bigint; has_closing: boolean }[]>`
            SELECT tr.id, tr.from_station_id, tr.to_station_id, EXISTS (SELECT 1 FROM trip_closings c WHERE c.trip_id = tr.id) AS has_closing FROM trips tr WHERE tr.id = ${BigInt(tripId)} FOR UPDATE`;
          if (!t) throw notFound('Không tìm thấy phơi.');
          if (vis && !vis.has(Number(t.from_station_id)) && !vis.has(Number(t.to_station_id))) throw forbidden('Phơi thuộc trạm ngoài phạm vi của bạn.');
          if (!t.has_closing) throw conflict('NOT_FROZEN', 'Phơi chưa đóng băng, chưa có số liệu doanh thu.');
          if (await tx.revenueApproval.count({ where: { trip_id: t.id } })) return; // đã duyệt: bỏ qua
          const a = await tx.revenueApproval.create({ data: { trip_id: t.id, approved_by: ctx.userId } });
          await this.log(tx, ctx, 'approve_revenue', 'trip', t.id, `Duyệt doanh thu phơi #${t.id}`, { approval_id: Number(a.id) });
        });
        out.push({ trip_id: tripId, ok: true, message: '' });
      } catch (e) {
        out.push({ trip_id: tripId, ok: false, message: (e as { getResponse?: () => { error?: { message?: string } } }).getResponse?.()?.error?.message ?? 'Không duyệt được.' });
      }
    }
    return out;
  }

  // ---------- danh mục chi ----------

  async groups(ctx: AuthCtx) {
    this.need(ctx, K.chiRead);
    const gs = await this.db.expenseGroup.findMany({ orderBy: [{ sort_order: 'asc' }, { id: 'asc' }] });
    const cs = await this.db.expenseCategory.findMany({ orderBy: [{ sort_order: 'asc' }, { id: 'asc' }] });
    return gs.map((g) => ({ group_id: Number(g.id), name: g.name, is_active: g.is_active, categories: cs.filter((c) => c.group_id === g.id).map((c) => ({ category_id: Number(c.id), name: c.name, is_active: c.is_active })) }));
  }
  async createGroup(ctx: AuthCtx, b: NameBody) {
    this.need(ctx, ['manage_chi_categories']);
    return this.run(async (tx) => {
      const name = b.name.trim();
      if (await tx.expenseGroup.findFirst({ where: { name } })) throw conflict('NAME_TAKEN', 'Tên nhóm chi đã tồn tại.');
      const last = await tx.expenseGroup.aggregate({ _max: { sort_order: true } });
      const g = await tx.expenseGroup.create({ data: { name, sort_order: (last._max.sort_order ?? 0) + 1 } });
      await this.log(tx, ctx, 'create', 'expense_group', g.id, `Thêm nhóm chi "${name}"`);
      return { group_id: Number(g.id) };
    });
  }
  async updateGroup(ctx: AuthCtx, gid: number, b: GroupPatch) {
    this.need(ctx, ['manage_chi_categories']);
    return this.run(async (tx) => {
      const name = b.name.trim();
      const g = await tx.expenseGroup.findUnique({ where: { id: BigInt(gid) } });
      if (!g) throw notFound('Không tìm thấy nhóm chi.');
      const dup = await tx.expenseGroup.findFirst({ where: { name, NOT: { id: g.id } } });
      if (dup) throw conflict('NAME_TAKEN', 'Tên nhóm chi đã tồn tại.');
      await tx.expenseGroup.update({ where: { id: g.id }, data: { name, ...(b.is_active == null ? {} : { is_active: b.is_active }) } });
      await this.log(tx, ctx, 'update', 'expense_group', g.id, `Sửa nhóm chi "${g.name}" → "${name}"${b.is_active === false ? ' (tắt)' : ''}`);
    });
  }
  async createCategory(ctx: AuthCtx, b: CategoryBody) {
    this.need(ctx, ['manage_chi_categories']);
    return this.run(async (tx) => {
      const name = b.name.trim();
      const g = await tx.expenseGroup.findUnique({ where: { id: BigInt(b.group_id) } });
      if (!g) throw invalid('VALIDATION_ERROR', 'Nhóm chi không tồn tại.');
      if (await tx.expenseCategory.findFirst({ where: { group_id: g.id, name } })) throw conflict('NAME_TAKEN', 'Tên hạng mục đã tồn tại trong nhóm.');
      const last = await tx.expenseCategory.aggregate({ where: { group_id: g.id }, _max: { sort_order: true } });
      const c = await tx.expenseCategory.create({ data: { group_id: g.id, name, sort_order: (last._max.sort_order ?? 0) + 1 } });
      await this.log(tx, ctx, 'create', 'expense_category', c.id, `Thêm hạng mục chi "${name}" (nhóm ${g.name})`);
      return { category_id: Number(c.id) };
    });
  }
  async updateCategory(ctx: AuthCtx, cid: number, b: CategoryPatch) {
    this.need(ctx, ['manage_chi_categories']);
    return this.run(async (tx) => {
      const name = b.name.trim();
      const c = await tx.expenseCategory.findUnique({ where: { id: BigInt(cid) } });
      if (!c) throw notFound('Không tìm thấy hạng mục chi.');
      if (await tx.expenseCategory.findFirst({ where: { group_id: c.group_id, name, NOT: { id: c.id } } })) throw conflict('NAME_TAKEN', 'Tên hạng mục đã tồn tại trong nhóm.');
      await tx.expenseCategory.update({ where: { id: c.id }, data: { name, ...(b.is_active == null ? {} : { is_active: b.is_active }) } });
      await this.log(tx, ctx, 'update', 'expense_category', c.id, `Sửa hạng mục chi "${c.name}" → "${name}"${b.is_active === false ? ' (tắt)' : ''}`);
    });
  }

  // ---------- yêu cầu chi ----------

  private static readonly REQ_SELECT = Prisma.sql`
    SELECT r.id::int AS request_id, r.request_code, r.requested_at, COALESCE(ue.full_name, ur.username) AS requester_name, r.station_id::int AS station_id, s.name AS station_name,
           r.category_id::int AS category_id, g.name::text AS group_name, c.name::text AS category_name, r.vehicle_id::int AS vehicle_id, v.plate, r.payee, r.amount::float8 AS amount, r.reason,
           r.status, r.revision, COALESCE(de.full_name, ud.username) AS decided_by_name, r.decided_at, r.reject_reason, COALESCE(ce.full_name, uc.username) AS cancelled_by_name, r.cancel_reason, ev.voucher_code
    FROM expense_requests r JOIN stations s ON s.id = r.station_id JOIN expense_categories c ON c.id = r.category_id JOIN expense_groups g ON g.id = c.group_id
    JOIN users ur ON ur.user_id = r.requester_user_id LEFT JOIN employees ue ON ue.id = ur.employee_id LEFT JOIN vehicles v ON v.id = r.vehicle_id
    LEFT JOIN users ud ON ud.user_id = r.decided_by LEFT JOIN employees de ON de.id = ud.employee_id LEFT JOIN users uc ON uc.user_id = r.cancelled_by LEFT JOIN employees ce ON ce.id = uc.employee_id
    LEFT JOIN expense_vouchers ev ON ev.request_id = r.id`;

  async requests(ctx: AuthCtx, q: RequestQuery) {
    const scope = q.scope === 'all' ? 'all' : 'mine';
    this.need(ctx, scope === 'all' ? ['approve_expense_request'] : ['create_expense_request']);
    const vis = scope === 'all' ? await visibleStationIds(this.db, ctx) : null;
    const status = q.status || null;
    if (status && !REQUEST_STATUSES.includes(status)) throw invalid('VALIDATION_ERROR', 'Trạng thái không hợp lệ.');
    const from = optDate(q.from, 'Từ ngày');
    const to = optDate(q.to, 'Đến ngày');
    const st = optId(q.station_id, 'Trạm');
    const cat = optId(q.category_id, 'Hạng mục');
    return this.db.$queryRaw`${AccountingService.REQ_SELECT}
      WHERE ${scope === 'mine' ? Prisma.sql`r.requester_user_id = ${ctx.userId}::uuid` : stIn('r.station_id', vis)} AND (${status}::text IS NULL OR r.status = ${status}::text)
        AND (${from}::date IS NULL OR r.requested_at >= ${from}::date) AND (${to}::date IS NULL OR r.requested_at < ${to}::date + 1)
        AND (${st}::bigint IS NULL OR r.station_id = ${st}::bigint) AND (${cat}::bigint IS NULL OR r.category_id = ${cat}::bigint)
      ORDER BY r.id DESC`;
  }
  private async requestView(tx: Db, rid: bigint) {
    const [r] = await tx.$queryRaw<Record<string, unknown>[]>`${AccountingService.REQ_SELECT} WHERE r.id = ${rid}`;
    return r;
  }
  async createRequest(ctx: AuthCtx, b: RequestBody) {
    this.need(ctx, ['create_expense_request']);
    return this.run(async (tx) => {
      const vis = await visibleStationIds(tx, ctx);
      if (vis && vis.size === 0) throw invalid('VALIDATION_ERROR', 'Tài khoản chưa có trạm làm việc nên chưa tạo được yêu cầu chi.');
      await this.assertStation(tx, ctx, b.station_id);
      await this.assertCategory(tx, b.category_id, b.vehicle_id);
      const [{ code }] = await tx.$queryRaw<{ code: string }[]>`SELECT 'YCC-' || lpad(nextval('expense_request_seq')::text, 4, '0') AS code`;
      const r = await tx.expenseRequest.create({
        data: { request_code: code, requester_user_id: ctx.userId, station_id: BigInt(b.station_id), category_id: BigInt(b.category_id), vehicle_id: b.vehicle_id == null ? null : BigInt(b.vehicle_id), payee: b.payee.trim(), amount: BigInt(b.amount), reason: b.reason.trim() },
      });
      await this.log(tx, ctx, 'create', 'expense_request', r.id, `Tạo yêu cầu chi ${code}: ${b.amount}đ cho ${b.payee.trim()}`, { amount: b.amount });
      return this.requestView(tx, r.id);
    });
  }
  async updateRequest(ctx: AuthCtx, rid: number, b: RequestPatch) {
    this.need(ctx, ['create_expense_request']);
    return this.run(async (tx) => {
      const [r] = await tx.$queryRaw<{ id: bigint; requester_user_id: string; status: string; revision: number }[]>`SELECT id, requester_user_id, status, revision FROM expense_requests WHERE id = ${BigInt(rid)} FOR UPDATE`;
      if (!r) throw notFound('Không tìm thấy yêu cầu chi.');
      if (r.requester_user_id !== ctx.userId) throw forbidden('Chỉ người nhập mới sửa được yêu cầu của mình.');
      if (r.status !== 'PENDING') throw conflict('NOT_PENDING', 'Yêu cầu không còn ở trạng thái chờ duyệt.');
      if (r.revision !== b.revision) throw conflict('STALE', 'Yêu cầu vừa được cập nhật, vui lòng tải lại.');
      await this.assertStation(tx, ctx, b.station_id);
      await this.assertCategory(tx, b.category_id, b.vehicle_id);
      await tx.expenseRequest.update({
        where: { id: r.id },
        data: { station_id: BigInt(b.station_id), category_id: BigInt(b.category_id), vehicle_id: b.vehicle_id == null ? null : BigInt(b.vehicle_id), payee: b.payee.trim(), amount: BigInt(b.amount), reason: b.reason.trim(), revision: { increment: 1 } },
      });
      await this.log(tx, ctx, 'update', 'expense_request', r.id, `Sửa yêu cầu chi #${r.id}`, { amount: b.amount });
      return this.requestView(tx, r.id);
    });
  }
  async cancelRequest(ctx: AuthCtx, rid: number, b: ReasonBody) {
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do hủy.');
    return this.run(async (tx) => {
      const [r] = await tx.$queryRaw<{ id: bigint; requester_user_id: string; status: string; station_id: bigint }[]>`SELECT id, requester_user_id, status, station_id FROM expense_requests WHERE id = ${BigInt(rid)} FOR UPDATE`;
      if (!r) throw notFound('Không tìm thấy yêu cầu chi.');
      const mine = r.requester_user_id === ctx.userId;
      if (mine ? !this.has(ctx, 'create_expense_request') : !this.has(ctx, 'approve_expense_request')) throw forbidden('Bạn không có quyền hủy yêu cầu này.');
      if (!mine) {
        const vis = await visibleStationIds(tx, ctx);
        if (vis && !vis.has(Number(r.station_id))) throw forbidden('Yêu cầu thuộc trạm ngoài phạm vi của bạn.');
      }
      if (r.status !== 'PENDING') throw conflict('NOT_PENDING', 'Yêu cầu không còn ở trạng thái chờ duyệt.');
      await tx.expenseRequest.update({ where: { id: r.id }, data: { status: 'CANCELLED', cancelled_by: ctx.userId, cancelled_at: new Date(), cancel_reason: reason } });
      await this.log(tx, ctx, 'cancel', 'expense_request', r.id, `Hủy yêu cầu chi #${r.id}: ${reason}`);
    });
  }
  /** Duyệt / từ chối (K5–K7): người quyết định KHÁC người nhập (kể cả admin gốc); revision phải khớp; duyệt sinh đúng 1 phiếu chi trong cùng giao dịch. */
  private async decide(ctx: AuthCtx, rid: number, revision: number, f: (tx: Db, r: { id: bigint; station_id: bigint; category_id: bigint; vehicle_id: bigint | null; payee: string; amount: bigint; request_code: string }) => Promise<void>) {
    this.need(ctx, ['approve_expense_request']);
    return this.run(async (tx) => {
      const [r] = await tx.$queryRaw<{ id: bigint; requester_user_id: string; status: string; revision: number; station_id: bigint; category_id: bigint; vehicle_id: bigint | null; payee: string; amount: bigint; request_code: string }[]>`
        SELECT id, requester_user_id, status, revision, station_id, category_id, vehicle_id, payee, amount, request_code FROM expense_requests WHERE id = ${BigInt(rid)} FOR UPDATE`;
      if (!r) throw notFound('Không tìm thấy yêu cầu chi.');
      if (r.requester_user_id === ctx.userId) throw forbidden('Người duyệt phải khác người nhập yêu cầu.');
      const vis = await visibleStationIds(tx, ctx);
      if (vis && !vis.has(Number(r.station_id))) throw forbidden('Yêu cầu thuộc trạm ngoài phạm vi của bạn.');
      if (r.status !== 'PENDING') throw conflict('NOT_PENDING', 'Yêu cầu không còn ở trạng thái chờ duyệt.');
      if (r.revision !== revision) throw conflict('STALE', 'Yêu cầu vừa được người nhập sửa, vui lòng tải lại rồi duyệt.');
      await f(tx, r);
      return this.requestView(tx, r.id);
    });
  }
  approveRequest(ctx: AuthCtx, rid: number, b: ApproveBody) {
    return this.decide(ctx, rid, b.revision, async (tx, r) => {
      const [{ code }] = await tx.$queryRaw<{ code: string }[]>`SELECT 'CHI-' || lpad(nextval('expense_voucher_seq')::text, 4, '0') AS code`;
      await tx.expenseRequest.update({ where: { id: r.id }, data: { status: 'APPROVED', decided_by: ctx.userId, decided_at: new Date() } });
      const v = await tx.expenseVoucher.create({
        data: { voucher_code: code, source: 'REQUEST', request_id: r.id, category_id: r.category_id, vehicle_id: r.vehicle_id, station_id: r.station_id, payee: r.payee, amount: r.amount, voucher_date: dateOf(vnToday()), payment_method: b.payment_method, created_by: ctx.userId },
      });
      await this.log(tx, ctx, 'approve', 'expense_request', r.id, `Duyệt yêu cầu chi ${r.request_code} → phiếu ${code}`, { voucher_id: Number(v.id), payment_method: b.payment_method });
    });
  }
  rejectRequest(ctx: AuthCtx, rid: number, b: RejectBody) {
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do từ chối.');
    return this.decide(ctx, rid, b.revision, async (tx, r) => {
      await tx.expenseRequest.update({ where: { id: r.id }, data: { status: 'REJECTED', decided_by: ctx.userId, decided_at: new Date(), reject_reason: reason } });
      await this.log(tx, ctx, 'reject', 'expense_request', r.id, `Từ chối yêu cầu chi ${r.request_code}: ${reason}`);
    });
  }

  // ---------- phiếu chi ----------

  async vouchers(ctx: AuthCtx, q: RequestQuery) {
    this.need(ctx, ['manage_chi_ledger']);
    const vis = await visibleStationIds(this.db, ctx);
    const status = q.status || null;
    if (status && !['PAID', 'VOID'].includes(status)) throw invalid('VALIDATION_ERROR', 'Trạng thái không hợp lệ.');
    const from = optDate(q.from, 'Từ ngày');
    const to = optDate(q.to, 'Đến ngày');
    const st = optId(q.station_id, 'Trạm');
    const cat = optId(q.category_id, 'Hạng mục');
    return this.db.$queryRaw`
      SELECT ev.id::int AS voucher_id, ev.voucher_code, ev.source, er.request_code, s.name AS station_name, g.name::text AS group_name, c.name::text AS category_name, v.plate, ev.payee, ev.amount::float8 AS amount,
             to_char(ev.voucher_date, 'YYYY-MM-DD') AS voucher_date, ev.payment_method, ev.note, COALESCE(ce.full_name, cu.username) AS created_by_name, ev.status, COALESCE(ve.full_name, vu.username) AS void_by_name, ev.void_reason
      FROM expense_vouchers ev JOIN stations s ON s.id = ev.station_id JOIN expense_categories c ON c.id = ev.category_id JOIN expense_groups g ON g.id = c.group_id
      LEFT JOIN expense_requests er ON er.id = ev.request_id LEFT JOIN vehicles v ON v.id = ev.vehicle_id
      JOIN users cu ON cu.user_id = ev.created_by LEFT JOIN employees ce ON ce.id = cu.employee_id LEFT JOIN users vu ON vu.user_id = ev.void_by LEFT JOIN employees ve ON ve.id = vu.employee_id
      WHERE ${stIn('ev.station_id', vis)} AND (${status}::text IS NULL OR ev.status = ${status}::text) AND (${from}::date IS NULL OR ev.voucher_date >= ${from}::date) AND (${to}::date IS NULL OR ev.voucher_date <= ${to}::date)
        AND (${st}::bigint IS NULL OR ev.station_id = ${st}::bigint) AND (${cat}::bigint IS NULL OR ev.category_id = ${cat}::bigint)
      ORDER BY ev.id DESC`;
  }
  async createVoucher(ctx: AuthCtx, b: VoucherBody) {
    this.need(ctx, ['manage_chi_ledger']);
    return this.run(async (tx) => {
      await this.assertStation(tx, ctx, b.station_id);
      await this.assertCategory(tx, b.category_id, b.vehicle_id);
      const [{ code }] = await tx.$queryRaw<{ code: string }[]>`SELECT 'CHI-' || lpad(nextval('expense_voucher_seq')::text, 4, '0') AS code`;
      const v = await tx.expenseVoucher.create({
        data: { voucher_code: code, source: 'DIRECT', category_id: BigInt(b.category_id), vehicle_id: b.vehicle_id == null ? null : BigInt(b.vehicle_id), station_id: BigInt(b.station_id), payee: b.payee.trim(), amount: BigInt(b.amount), voucher_date: dateOf(b.voucher_date), payment_method: b.payment_method, note: blankToNull(b.note), created_by: ctx.userId },
      });
      await this.log(tx, ctx, 'create', 'expense_voucher', v.id, `Lập phiếu chi ${code}: ${b.amount}đ cho ${b.payee.trim()}`, { amount: b.amount });
      return { voucher_id: Number(v.id), voucher_code: code };
    });
  }
  async voidVoucher(ctx: AuthCtx, vid: number, b: ReasonBody) {
    this.need(ctx, ['manage_chi_ledger']);
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do hủy phiếu.');
    return this.run(async (tx) => {
      const [v] = await tx.$queryRaw<{ id: bigint; status: string; station_id: bigint; voucher_code: string }[]>`SELECT id, status, station_id, voucher_code FROM expense_vouchers WHERE id = ${BigInt(vid)} FOR UPDATE`;
      if (!v) throw notFound('Không tìm thấy phiếu chi.');
      const vis = await visibleStationIds(tx, ctx);
      if (vis && !vis.has(Number(v.station_id))) throw forbidden('Phiếu thuộc trạm ngoài phạm vi của bạn.');
      if (v.status === 'VOID') throw conflict('ALREADY_VOID', 'Phiếu chi đã hủy.');
      if (await tx.partnerDebtPayment.count({ where: { expense_voucher_id: v.id, voided_at: null } })) throw conflict('HAS_DEBT_PAYMENT', 'Phiếu chi đang gắn với một dòng thanh toán công nợ chưa hủy.');
      await tx.expenseVoucher.update({ where: { id: v.id }, data: { status: 'VOID', void_by: ctx.userId, void_at: new Date(), void_reason: reason } });
      await this.log(tx, ctx, 'void', 'expense_voucher', v.id, `Hủy phiếu chi ${v.voucher_code}: ${reason}`);
    });
  }

  // ---------- báo cáo lãi / lỗ (tính sống, K13) ----------

  async profitLoss(ctx: AuthCtx, q: ReportQuery) {
    this.need(ctx, ['view_revenue_overview']);
    const period = (q.period ?? 'month') as ReportPeriod;
    if (!REPORT_PERIODS.includes(period)) throw invalid('VALIDATION_ERROR', 'Kỳ báo cáo không hợp lệ.');
    const date = q.date || vnToday();
    if (!optDate(date, 'Ngày')) throw invalid('VALIDATION_ERROR', 'Ngày không hợp lệ.');
    const { from, to } = periodRange(period, date);
    const [f, t] = [dateOf(from), dateOf(to)];
    const vis = await visibleStationIds(this.db, ctx);
    const st = optId(q.station_id, 'Trạm');
    if (st != null && vis && !vis.has(Number(st))) throw forbidden('Trạm này nằm ngoài phạm vi xem của bạn.');
    const tripScope = Prisma.sql`(${st}::bigint IS NULL OR tr.from_station_id = ${st}::bigint OR tr.to_station_id = ${st}::bigint)
      AND (${vis ? Prisma.sql`tr.from_station_id = ANY(${[...(vis ?? [])].map(BigInt)}::bigint[]) OR tr.to_station_id = ANY(${[...(vis ?? [])].map(BigInt)}::bigint[])` : Prisma.sql`TRUE`})`;
    const frozen = Prisma.sql`FROM trips tr JOIN trip_manifests m ON m.trip_id = tr.id AND m.frozen_at IS NOT NULL JOIN trip_closings c ON c.trip_id = tr.id
      WHERE COALESCE(m.trip_date, tr.trip_date) BETWEEN ${f}::date AND ${t}::date AND ${tripScope}`;
    const [[rev], [adv], [unfrozen], lines, [dep]] = await Promise.all([
      this.db.$queryRaw<{ v: number }[]>`SELECT COALESCE(sum(c.cash_amount + c.transfer_amount), 0)::float8 AS v ${frozen}`,
      this.db.$queryRaw<{ spent: number; missing: number }[]>`SELECT COALESCE(sum(r.advance_amount - r.returned_amount), 0)::float8 AS spent, count(*) FILTER (WHERE r.id IS NULL)::int AS missing
        FROM trips tr JOIN trip_manifests m ON m.trip_id = tr.id AND m.frozen_at IS NOT NULL LEFT JOIN trip_advance_returns r ON r.trip_id = tr.id
        WHERE COALESCE(m.trip_date, tr.trip_date) BETWEEN ${f}::date AND ${t}::date AND ${tripScope}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM trips tr JOIN trip_manifests m ON m.trip_id = tr.id AND m.frozen_at IS NULL
        WHERE NOT tr.is_template AND tr.status <> 'cancelled' AND COALESCE(m.trip_date, tr.trip_date) BETWEEN ${f}::date AND ${t}::date AND ${tripScope}`,
      this.db.$queryRaw<{ group_name: string; category_name: string; amount: number }[]>`
        SELECT g.name::text AS group_name, c.name::text AS category_name, sum(ev.amount)::float8 AS amount
        FROM expense_vouchers ev JOIN expense_categories c ON c.id = ev.category_id JOIN expense_groups g ON g.id = c.group_id
        WHERE ev.status = 'PAID' AND ev.voucher_date BETWEEN ${f}::date AND ${t}::date AND (${st}::bigint IS NULL OR ev.station_id = ${st}::bigint) AND ${stIn('ev.station_id', vis)}
        GROUP BY g.name, c.name, g.sort_order, c.sort_order ORDER BY g.sort_order, c.sort_order`,
      this.db.$queryRaw<{ v: number }[]>`SELECT COALESCE(sum(round(original_value::numeric / useful_months)), 0)::float8 AS v FROM fixed_assets WHERE in_service_date <= ${t}::date AND status <> 'Đã thanh lý' AND in_service_date + make_interval(months => useful_months) > ${f}::date`,
    ]);
    // O12: tiền đại lý đã nộp chỉ hiện cho người xem mọi trạm (công nợ đại lý không gắn trạm).
    const [agent] = vis ? [{ v: null as number | null }] : await this.db.$queryRaw<{ v: number }[]>`SELECT COALESCE(sum(p.amount), 0)::float8 AS v FROM agent_debt_payments p WHERE p.voided_at IS NULL AND p.paid_at::date BETWEEN ${f}::date AND ${t}::date`;
    const expense = lines.reduce((a, l) => a + l.amount, 0);
    const income = rev.v + (agent?.v ?? 0);
    const totalExpense = expense + adv.spent;
    return { from, to, ticket_revenue: rev.v, agent_paid: agent?.v ?? null, expense_lines: lines, advance_spent: adv.spent, depreciation_month: dep.v, total_income: income, total_expense: totalExpense, profit: income - totalExpense, unfrozen_count: unfrozen.n, advance_missing_count: adv.missing };
  }

  // ---------- các sổ nghiệp vụ ----------

  async fuelLogs(ctx: AuthCtx) {
    this.need(ctx, K.ledgerRead);
    const rows = await this.db.$queryRaw<(Record<string, unknown> & { fuel_liters: number; distance_km: number })[]>`
      SELECT f.id::int AS fuel_log_id, to_char(f.log_date, 'YYYY-MM-DD') AS log_date, v.plate, e.full_name AS driver_name, f.trip_code_text AS trip_code, f.distance_km, f.fuel_liters::float8 AS fuel_liters,
             f.standard_l_per_100km::float8 AS standard_l_per_100km, f.fuel_cost, f.fuel_station, f.note
      FROM fuel_logs f JOIN vehicles v ON v.id = f.vehicle_id LEFT JOIN employees e ON e.id = f.driver_employee_id ORDER BY f.log_date DESC, f.id DESC`;
    return rows.map((r) => ({ ...r, actual_l_per_100km: actualPer100(r.fuel_liters, r.distance_km) }));
  }
  async createFuel(ctx: AuthCtx, b: FuelBody) {
    this.need(ctx, ['manage_ledgers']);
    return this.run(async (tx) => {
      if (!(await tx.vehicle.count({ where: { id: BigInt(b.vehicle_id) } }))) throw invalid('VALIDATION_ERROR', 'Xe không tồn tại.');
      if (b.driver_id != null && !(await tx.employee.count({ where: { id: BigInt(b.driver_id) } }))) throw invalid('VALIDATION_ERROR', 'Tài xế không tồn tại.');
      const f = await tx.fuelLog.create({
        data: { log_date: dateOf(b.log_date), vehicle_id: BigInt(b.vehicle_id), driver_employee_id: b.driver_id == null ? null : BigInt(b.driver_id), trip_code_text: blankToNull(b.trip_code), distance_km: b.distance_km, fuel_liters: b.fuel_liters, standard_l_per_100km: b.standard_l_per_100km, fuel_cost: b.fuel_cost, fuel_station: blankToNull(b.fuel_station), note: blankToNull(b.note), created_by: ctx.userId },
      });
      await this.log(tx, ctx, 'create', 'fuel_log', f.id, `Ghi sổ dầu ${b.fuel_liters} lít / ${b.distance_km} km`, { fuel_cost: b.fuel_cost });
      return { fuel_log_id: Number(f.id) };
    });
  }

  async assets(ctx: AuthCtx) {
    this.need(ctx, K.ledgerRead);
    const today = vnToday();
    const rows = await this.db.fixedAsset.findMany({ orderBy: { id: 'desc' } });
    return rows.map((a) => ({
      fixed_asset_id: Number(a.id), asset_code: a.asset_code, name: a.name, category: a.category, original_value: Number(a.original_value), useful_months: a.useful_months,
      in_service_date: a.in_service_date.toISOString().slice(0, 10), status: a.status, ...depreciation(Number(a.original_value), a.useful_months, a.in_service_date.toISOString().slice(0, 10), today),
    }));
  }
  async createAsset(ctx: AuthCtx, b: AssetBody) {
    this.need(ctx, ['manage_ledgers']);
    return this.run(async (tx) => {
      const code = b.asset_code.trim();
      if (await tx.fixedAsset.findFirst({ where: { asset_code: code } })) throw conflict('CODE_TAKEN', 'Mã tài sản đã tồn tại.');
      if (b.vehicle_id != null && !(await tx.vehicle.count({ where: { id: BigInt(b.vehicle_id) } }))) throw invalid('VALIDATION_ERROR', 'Xe không tồn tại.');
      const a = await tx.fixedAsset.create({ data: { asset_code: code, name: b.name.trim(), category: b.category.trim(), vehicle_id: b.vehicle_id == null ? null : BigInt(b.vehicle_id), original_value: BigInt(b.original_value), useful_months: b.useful_months, in_service_date: dateOf(b.in_service_date), status: b.status.trim(), created_by: ctx.userId } });
      await this.log(tx, ctx, 'create', 'fixed_asset', a.id, `Thêm tài sản ${code} - ${b.name.trim()}`, { original_value: b.original_value });
      return { fixed_asset_id: Number(a.id) };
    });
  }

  private static readonly DEBT_SELECT = Prisma.sql`
    SELECT d.id::int AS debt_id, d.debt_code, d.direction, d.partner_name, d.category, d.total_amount::float8 AS total_amount, COALESCE(p.paid, 0)::float8 AS paid_amount,
           (d.total_amount - COALESCE(p.paid, 0))::float8 AS remaining_amount, to_char(d.due_date, 'YYYY-MM-DD') AS due_date, d.status, d.note
    FROM partner_debts d LEFT JOIN LATERAL (SELECT sum(amount) AS paid FROM partner_debt_payments WHERE debt_id = d.id AND voided_at IS NULL) p ON true`;

  async partnerDebts(ctx: AuthCtx, q: DebtQuery) {
    this.need(ctx, K.ledgerRead);
    const from = optDate(q.from, 'Từ ngày');
    const to = optDate(q.to, 'Đến ngày');
    const dir = q.direction || null;
    return this.db.$queryRaw`${AccountingService.DEBT_SELECT}
      WHERE (${dir}::text IS NULL OR d.direction = ${dir}::text) AND (${from}::date IS NULL OR d.due_date >= ${from}::date) AND (${to}::date IS NULL OR d.due_date <= ${to}::date) ORDER BY d.id DESC`;
  }
  async partnerDebt(ctx: AuthCtx, did: number) {
    this.need(ctx, K.ledgerRead);
    const [d] = await this.db.$queryRaw<Record<string, unknown>[]>`${AccountingService.DEBT_SELECT} WHERE d.id = ${BigInt(did)}`;
    if (!d) throw notFound('Không tìm thấy công nợ.');
    const payments = await this.db.$queryRaw`
      SELECT p.id::int AS payment_id, to_char(p.paid_at, 'YYYY-MM-DD') AS paid_at, p.amount::float8 AS amount, p.method, ev.voucher_code, p.note, p.voided_at, p.void_reason
      FROM partner_debt_payments p LEFT JOIN expense_vouchers ev ON ev.id = p.expense_voucher_id WHERE p.debt_id = ${BigInt(did)} ORDER BY p.id`;
    return { ...d, payments };
  }
  async createPartnerDebt(ctx: AuthCtx, b: DebtBody) {
    this.need(ctx, ['manage_ledgers']);
    return this.run(async (tx) => {
      const [{ code }] = await tx.$queryRaw<{ code: string }[]>`SELECT 'CN-' || lpad(nextval('partner_debt_seq')::text, 3, '0') AS code`;
      const d = await tx.partnerDebt.create({ data: { debt_code: code, direction: b.direction, partner_name: b.partner_name.trim(), category: b.category.trim(), total_amount: BigInt(b.total_amount), due_date: b.due_date ? dateOf(b.due_date) : null, note: blankToNull(b.note), created_by: ctx.userId } });
      await this.log(tx, ctx, 'create', 'partner_debt', d.id, `Thêm công nợ ${code} (${b.direction === 'PAYABLE' ? 'phải trả' : 'phải thu'}) ${b.total_amount}đ - ${b.partner_name.trim()}`);
      return { debt_id: Number(d.id), debt_code: code };
    });
  }
  private async lockPartnerDebt(tx: Db, did: number) {
    const [d] = await tx.$queryRaw<{ id: bigint; status: string; total: number; paid: number }[]>`
      SELECT d.id, d.status, d.total_amount::float8 AS total, COALESCE((SELECT sum(amount) FROM partner_debt_payments WHERE debt_id = d.id AND voided_at IS NULL), 0)::float8 AS paid FROM partner_debts d WHERE d.id = ${BigInt(did)} FOR UPDATE`;
    if (!d) throw notFound('Không tìm thấy công nợ.');
    return d;
  }
  async addPartnerPayment(ctx: AuthCtx, did: number, b: DebtPaymentBody) {
    this.need(ctx, ['manage_ledgers']);
    return this.run(async (tx) => {
      const d = await this.lockPartnerDebt(tx, did);
      if (d.status === 'CANCELLED') throw conflict('DEBT_CANCELLED', 'Công nợ đã hủy.');
      if (d.paid + b.amount > d.total) throw invalid('VALIDATION_ERROR', `Tổng thanh toán vượt số nợ (còn ${d.total - d.paid}đ).`);
      const p = await tx.partnerDebtPayment.create({ data: { debt_id: d.id, paid_at: dateOf(b.paid_at), amount: BigInt(b.amount), method: b.method, note: blankToNull(b.note), created_by: ctx.userId } });
      await tx.partnerDebt.update({ where: { id: d.id }, data: { status: d.paid + b.amount >= d.total ? 'SETTLED' : 'OPEN' } });
      await this.log(tx, ctx, 'payment', 'partner_debt', d.id, `Thanh toán công nợ #${d.id}: ${b.amount}đ (${b.method})`, { payment_id: Number(p.id) });
      return { payment_id: Number(p.id) };
    });
  }
  async voidPartnerPayment(ctx: AuthCtx, did: number, pid: number, b: ReasonBody) {
    this.need(ctx, ['manage_ledgers']);
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do hủy.');
    return this.run(async (tx) => {
      const d = await this.lockPartnerDebt(tx, did);
      const p = await tx.partnerDebtPayment.findFirst({ where: { id: BigInt(pid), debt_id: d.id } });
      if (!p) throw notFound('Không tìm thấy dòng thanh toán.');
      if (p.voided_at) throw conflict('ALREADY_VOIDED', 'Dòng thanh toán đã hủy.');
      await tx.partnerDebtPayment.update({ where: { id: p.id }, data: { voided_at: new Date(), voided_by: ctx.userId, void_reason: reason } });
      if (d.status !== 'CANCELLED') await tx.partnerDebt.update({ where: { id: d.id }, data: { status: 'OPEN' } });
      await this.log(tx, ctx, 'void_payment', 'partner_debt', d.id, `Hủy dòng thanh toán ${p.amount}đ của công nợ #${d.id}: ${reason}`);
    });
  }
  async cancelPartnerDebt(ctx: AuthCtx, did: number) {
    this.need(ctx, ['manage_ledgers']);
    return this.run(async (tx) => {
      const d = await this.lockPartnerDebt(tx, did);
      if (d.status === 'CANCELLED') return;
      if (d.paid > 0) throw conflict('DEBT_HAS_PAYMENT', 'Công nợ đã có dòng thanh toán chưa hủy, không hủy được.');
      await tx.partnerDebt.update({ where: { id: d.id }, data: { status: 'CANCELLED' } });
      await this.log(tx, ctx, 'cancel', 'partner_debt', d.id, `Hủy công nợ #${d.id}`);
    });
  }

  async compliance(ctx: AuthCtx) {
    this.need(ctx, K.ledgerRead);
    const warn = Number((await this.db.appSetting.findUnique({ where: { key: 'vehicle_compliance_warn_days' } }))?.value ?? 30);
    const today = vnToday();
    const rows = await this.db.$queryRaw<{ vehicle_id: number; plate: string; vehicle_type_name: string; inspection_due_date: string | null; compulsory_insurance_due_date: string | null; hull_insurance_due_date: string | null; badge_due_date: string | null; note: string | null }[]>`
      SELECT v.id::int AS vehicle_id, v.plate, t.name AS vehicle_type_name, to_char(c.inspection_due_date, 'YYYY-MM-DD') AS inspection_due_date, to_char(c.compulsory_insurance_due_date, 'YYYY-MM-DD') AS compulsory_insurance_due_date,
             to_char(c.hull_insurance_due_date, 'YYYY-MM-DD') AS hull_insurance_due_date, to_char(c.badge_due_date, 'YYYY-MM-DD') AS badge_due_date, c.note
      FROM vehicles v JOIN vehicle_types t ON t.id = v.vehicle_type_id LEFT JOIN vehicle_compliances c ON c.vehicle_id = v.id WHERE v.is_active ORDER BY v.plate`;
    return rows.map((r) => ({ ...r, status: complianceStatus([r.inspection_due_date, r.compulsory_insurance_due_date, r.hull_insurance_due_date, r.badge_due_date], today, warn) }));
  }
  async putCompliance(ctx: AuthCtx, vid: number, b: ComplianceBody) {
    this.need(ctx, ['manage_ledgers']);
    return this.run(async (tx) => {
      if (!(await tx.vehicle.count({ where: { id: BigInt(vid) } }))) throw notFound('Không tìm thấy xe.');
      const d = (s: string | null | undefined) => (s ? dateOf(s) : null);
      const data = { inspection_due_date: d(b.inspection_due_date), compulsory_insurance_due_date: d(b.compulsory_insurance_due_date), hull_insurance_due_date: d(b.hull_insurance_due_date), badge_due_date: d(b.badge_due_date), note: blankToNull(b.note), updated_by: ctx.userId, updated_at: new Date() };
      await tx.vehicleCompliance.upsert({ where: { vehicle_id: BigInt(vid) }, update: data, create: { vehicle_id: BigInt(vid), ...data } });
      await this.log(tx, ctx, 'update', 'vehicle_compliance', BigInt(vid), `Cập nhật hạn đăng kiểm / bảo hiểm xe #${vid}`);
    });
  }
}

// Route /api/accounting/*; khóa quyền gắn ở từng route VÀ kiểm lại trong service (nhiều khóa cùng đọc, phạm vi trạm K9).
@Controller('accounting')
export class AccountingController {
  constructor(private readonly s: AccountingService) {}
  private static readonly ANY = [...K.all];

  @Get('options') @RequirePermission(...AccountingController.ANY)
  options(@Auth() ctx: AuthCtx) { return this.s.options(ctx); }

  @Get('revenue') @RequirePermission(...K.revenue)
  revenue(@Auth() ctx: AuthCtx, @Query() q: RevenueQuery) { return this.s.revenue(ctx, q); }
  @Post('revenue/approve') @HttpCode(200) @RequirePermission('approve_revenue')
  approveRevenue(@Auth() ctx: AuthCtx, @Body() b: ApproveRevenueBody) { return this.s.approveRevenue(ctx, b); }

  @Get('expense-groups') @RequirePermission(...K.chiRead)
  groups(@Auth() ctx: AuthCtx) { return this.s.groups(ctx); }
  @Post('expense-groups') @RequirePermission('manage_chi_categories')
  createGroup(@Auth() ctx: AuthCtx, @Body() b: NameBody) { return this.s.createGroup(ctx, b); }
  @Patch('expense-groups/:id') @RequirePermission('manage_chi_categories')
  updateGroup(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: GroupPatch) { return this.s.updateGroup(ctx, i, b); }
  @Post('expense-categories') @RequirePermission('manage_chi_categories')
  createCategory(@Auth() ctx: AuthCtx, @Body() b: CategoryBody) { return this.s.createCategory(ctx, b); }
  @Patch('expense-categories/:id') @RequirePermission('manage_chi_categories')
  updateCategory(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: CategoryPatch) { return this.s.updateCategory(ctx, i, b); }

  @Get('expense-requests') @RequirePermission('create_expense_request', 'approve_expense_request')
  requests(@Auth() ctx: AuthCtx, @Query() q: RequestQuery) { return this.s.requests(ctx, q); }
  @Post('expense-requests') @RequirePermission('create_expense_request')
  createRequest(@Auth() ctx: AuthCtx, @Body() b: RequestBody) { return this.s.createRequest(ctx, b); }
  @Patch('expense-requests/:id') @RequirePermission('create_expense_request')
  updateRequest(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: RequestPatch) { return this.s.updateRequest(ctx, i, b); }
  @Post('expense-requests/:id/cancel') @HttpCode(200) @RequirePermission('create_expense_request', 'approve_expense_request')
  cancelRequest(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: ReasonBody) { return this.s.cancelRequest(ctx, i, b); }
  @Post('expense-requests/:id/approve') @HttpCode(200) @RequirePermission('approve_expense_request')
  approveRequest(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: ApproveBody) { return this.s.approveRequest(ctx, i, b); }
  @Post('expense-requests/:id/reject') @HttpCode(200) @RequirePermission('approve_expense_request')
  rejectRequest(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: RejectBody) { return this.s.rejectRequest(ctx, i, b); }

  @Get('expense-vouchers') @RequirePermission('manage_chi_ledger')
  vouchers(@Auth() ctx: AuthCtx, @Query() q: RequestQuery) { return this.s.vouchers(ctx, q); }
  @Post('expense-vouchers') @RequirePermission('manage_chi_ledger')
  createVoucher(@Auth() ctx: AuthCtx, @Body() b: VoucherBody) { return this.s.createVoucher(ctx, b); }
  @Post('expense-vouchers/:id/void') @HttpCode(200) @RequirePermission('manage_chi_ledger')
  voidVoucher(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: ReasonBody) { return this.s.voidVoucher(ctx, i, b); }

  @Get('reports/profit-loss') @RequirePermission('view_revenue_overview')
  profitLoss(@Auth() ctx: AuthCtx, @Query() q: ReportQuery) { return this.s.profitLoss(ctx, q); }

  @Get('fuel-logs') @RequirePermission(...K.ledgerRead)
  fuel(@Auth() ctx: AuthCtx) { return this.s.fuelLogs(ctx); }
  @Post('fuel-logs') @RequirePermission('manage_ledgers')
  createFuel(@Auth() ctx: AuthCtx, @Body() b: FuelBody) { return this.s.createFuel(ctx, b); }
  @Get('fixed-assets') @RequirePermission(...K.ledgerRead)
  assets(@Auth() ctx: AuthCtx) { return this.s.assets(ctx); }
  @Post('fixed-assets') @RequirePermission('manage_ledgers')
  createAsset(@Auth() ctx: AuthCtx, @Body() b: AssetBody) { return this.s.createAsset(ctx, b); }

  @Get('partner-debts') @RequirePermission(...K.ledgerRead)
  debts(@Auth() ctx: AuthCtx, @Query() q: DebtQuery) { return this.s.partnerDebts(ctx, q); }
  @Get('partner-debts/:id') @RequirePermission(...K.ledgerRead)
  debt(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.partnerDebt(ctx, i); }
  @Post('partner-debts') @RequirePermission('manage_ledgers')
  createDebt(@Auth() ctx: AuthCtx, @Body() b: DebtBody) { return this.s.createPartnerDebt(ctx, b); }
  @Post('partner-debts/:id/payments') @RequirePermission('manage_ledgers')
  pay(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: DebtPaymentBody) { return this.s.addPartnerPayment(ctx, i, b); }
  @Post('partner-debts/:id/payments/:pid/void') @HttpCode(200) @RequirePermission('manage_ledgers')
  voidPay(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Param('pid', id()) pid: number, @Body() b: ReasonBody) { return this.s.voidPartnerPayment(ctx, i, pid, b); }
  @Post('partner-debts/:id/cancel') @HttpCode(200) @RequirePermission('manage_ledgers')
  cancelDebt(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.cancelPartnerDebt(ctx, i); }

  @Get('vehicle-compliance') @RequirePermission(...K.ledgerRead)
  compliance(@Auth() ctx: AuthCtx) { return this.s.compliance(ctx); }
  @Put('vehicle-compliance/:id') @RequirePermission('manage_ledgers')
  putCompliance(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: ComplianceBody) { return this.s.putCompliance(ctx, i, b); }
}
