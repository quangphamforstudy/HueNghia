// Module Đại lý (Admin > Đại lý) — hợp đồng ở src/frontend/entities/agent/api/agentApi.ts, dữ liệu theo Plan/ERD_DaiLy (đã chốt 31/10/2026).
// Thiết lập (xoá mềm, tên duy nhất trong đại lý đang hoạt động) · thống kê SỐNG (v_agent_trip_stats, chỉ vé đã bán) · chốt kỳ (bản chụp, cần phơi đã đóng băng)
// · công nợ (số phải nộp = doanh thu − hoa hồng; nộp tiền / hủy nộp / điều chỉnh chỉ thêm dòng). Mọi ghi là MỘT giao dịch + nhật ký (entity agent | agent_period | agent_debt).
import { Body, Controller, Get, HttpCode, Injectable, Param, Patch, Post, Query } from '@nestjs/common';
import { IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { Db, PrismaService } from '../prisma.service';
import { conflict, forbidden, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { IdPipe } from '../common/id.pipe';
import { blankToNull } from '../common/rules';
import { adjustmentError, cleanRate, debtStatusOf, periodRangeError, vnToday } from '../common/agent-rules';
import { dbError } from '../common/db-error';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const MAX_MONEY = 2_000_000_000;
const LOCK_PERIOD = 7_426_031; // khóa tư vấn: chốt / mở lại kỳ chạy tuần tự (kiểm chồng ngày + phơi đóng băng nhất quán)
const METHODS = ['Tiền mặt', 'Chuyển khoản'] as const;
const DEBT_STATUSES = ['open', 'settled', 'cancelled'];
const DEBT_CATEGORY = 'Vé đặt bán hộ';
const num = (v: bigint | null | undefined) => (v == null ? null : Number(v));
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const id = () => new IdPipe(MAX_ID);

// ---------- DTO ----------

// Thông tin đại lý (thêm / sửa): tên bắt buộc, SĐT / ghi chú tùy chọn, tỷ lệ hoa hồng 0..100.
class AgentBody {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsOptional() @IsString() @MaxLength(50) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  @IsOptional() @IsNumber() @Min(0) @Max(100) commission_rate?: number | null;
}
// Query thống kê đại lý: đại lý + khoảng ngày thực tế phơi chạy.
class StatsQuery {
  @IsOptional() @IsString() @MaxLength(20) agent_id?: string;
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
}
// Body chốt kỳ: tên + khoảng ngày + ghi chú.
class ClosePeriodBody {
  @IsString() @MinLength(1) @MaxLength(200) name: string;
  @IsDateString({ strict: true }) date_from: string;
  @IsDateString({ strict: true }) date_to: string;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
// Query danh sách công nợ.
class DebtQuery {
  @IsOptional() @IsString() @MaxLength(20) agent_id?: string;
  @IsOptional() @IsString() @MaxLength(20) status?: string;
}
// Tạo công nợ: từ dòng tổng hợp (summary_id) hoặc nhập tay (agent_id + category + amount_due).
class CreateDebtBody {
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) summary_id?: number;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) agent_id?: number;
  @IsOptional() @IsString() @MaxLength(200) category?: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_MONEY) amount_due?: number;
  @IsOptional() @IsDateString({ strict: true }) due_date?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
// Ghi nhận đại lý nộp tiền cho một khoản nợ.
class PaymentBody {
  @IsInt() @Min(1) @Max(MAX_MONEY) amount: number;
  @IsIn(METHODS) method: string;
  @IsOptional() @IsString() @MaxLength(200) reference?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
}
// Lý do (hủy dòng nộp nhầm).
class ReasonBody {
  @IsString() @MinLength(1) @MaxLength(500) reason: string;
}
// Điều chỉnh số phải nộp (admin gốc): khác 0, âm = giảm.
class AdjustBody {
  @IsInt() @Min(-MAX_MONEY) @Max(MAX_MONEY) amount: number;
  @IsString() @MinLength(1) @MaxLength(500) reason: string;
}

const optId = (v: string | undefined, what: string) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_ID) throw invalid('VALIDATION_ERROR', `${what} không hợp lệ.`);
  return BigInt(n);
};
const optDate = (v: string | undefined, what: string) => {
  if (v == null || v === '') return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw invalid('VALIDATION_ERROR', `${what} không hợp lệ (dd/mm/yyyy).`);
  return d;
};
const nameOf = (u: { username: string; employee: { full_name: string } | null } | null | undefined) => u?.employee?.full_name ?? u?.username ?? '';

// Nghiệp vụ Đại lý: thiết lập, thống kê, chốt kỳ, công nợ.
@Injectable()
export class AgentsService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  private run<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    return this.db.$transaction(fn, { timeout: 30_000 }).catch((e) => {
      throw dbError(e);
    });
  }
  private log(tx: Db, ctx: AuthCtx, event: string, entity: string, entityId: bigint, summary: string, detail: object = {}) {
    return this.activity.log(ctx, { category: 'admin', event_type: event, entity, entity_id: String(entityId), summary, detail }, tx);
  }
  private need(ctx: AuthCtx, ...keys: string[]) {
    if (!ctx.isAdmin && !keys.some((k) => ctx.permissions.includes(k))) throw forbidden(`Bạn không có quyền thực hiện thao tác này (cần ${keys.join(' hoặc ')}).`);
  }

  // ---------- thiết lập ----------

  private agentJson(g: { id: bigint; code: string; name: string; phone: string | null; note: string | null; commission_rate: Prisma.Decimal; active: boolean; deactivated_at: Date | null }) {
    return { agent_id: Number(g.id), code: g.code, name: g.name, phone: g.phone, note: g.note, commission_rate: Number(g.commission_rate), is_active: g.active, deactivated_at: iso(g.deactivated_at) };
  }

  /** Tên không trùng (không phân biệt hoa thường, bỏ khoảng trắng đầu / cuối) trong các đại lý ĐANG HOẠT ĐỘNG (A2). */
  private async assertNameFree(tx: Db, name: string, exceptId?: bigint) {
    const except = exceptId ?? null;
    const [dup] = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM agents WHERE active AND lower(btrim(name::text)) = lower(btrim(${name})) AND (${except}::bigint IS NULL OR id <> ${except}::bigint) LIMIT 1`;
    if (dup) throw conflict('NAME_TAKEN', 'Tên đại lý đã được dùng cho một đại lý đang hoạt động.');
  }

  async list(ctx: AuthCtx) {
    this.need(ctx, 'manage_agents', 'view_agent_stats', 'close_agent_period', 'manage_agent_debt');
    return (await this.db.agent.findMany({ orderBy: { code: 'asc' } })).map((g) => this.agentJson(g));
  }

  async create(ctx: AuthCtx, b: AgentBody) {
    this.need(ctx, 'manage_agents');
    const name = b.name.trim();
    const rate = cleanRate(b.commission_rate);
    if (!name) throw invalid('VALIDATION_ERROR', 'Nhập tên đại lý.');
    if (rate == null) throw invalid('VALIDATION_ERROR', 'Tỷ lệ hoa hồng phải từ 0 đến 100.');
    return this.run(async (tx) => {
      await this.assertNameFree(tx, name);
      const [{ code }] = await tx.$queryRaw<{ code: string }[]>`SELECT 'DL' || lpad(nextval('agent_code_seq')::text, 3, '0') AS code`;
      const g = await tx.agent.create({ data: { code, name, phone: blankToNull(b.phone), note: blankToNull(b.note), commission_rate: rate, created_by: ctx.userId, updated_by: ctx.userId } });
      await this.log(tx, ctx, 'create', 'agent', g.id, `Thêm đại lý ${g.code} - ${g.name} (hoa hồng ${rate}%)`, { name, commission_rate: rate });
      return this.agentJson(g);
    });
  }

  async update(ctx: AuthCtx, agentId: number, b: AgentBody) {
    this.need(ctx, 'manage_agents');
    const name = b.name.trim();
    const rate = cleanRate(b.commission_rate);
    if (!name) throw invalid('VALIDATION_ERROR', 'Nhập tên đại lý.');
    if (rate == null) throw invalid('VALIDATION_ERROR', 'Tỷ lệ hoa hồng phải từ 0 đến 100.');
    return this.run(async (tx) => {
      const old = await tx.agent.findUnique({ where: { id: BigInt(agentId) } });
      if (!old) throw notFound('Không tìm thấy đại lý.');
      if (old.active) await this.assertNameFree(tx, name, old.id);
      const g = await tx.agent.update({ where: { id: old.id }, data: { name, phone: blankToNull(b.phone), note: blankToNull(b.note), commission_rate: rate, updated_by: ctx.userId } });
      // Đổi tỷ lệ ghi cả tỷ lệ cũ và mới (A4); KHÔNG đổi vé cũ (A3: vé đã chụp tỷ lệ lúc đặt).
      const oldRate = Number(old.commission_rate);
      await this.log(tx, ctx, 'update', 'agent', g.id, `Sửa đại lý ${g.code} - ${g.name}${oldRate !== rate ? ` (hoa hồng ${oldRate}% → ${rate}%)` : ''}`, { old: { name: old.name, commission_rate: oldRate }, new: { name, commission_rate: rate } });
      return this.agentJson(g);
    });
  }

  async setActive(ctx: AuthCtx, agentId: number, active: boolean) {
    this.need(ctx, 'manage_agents');
    return this.run(async (tx) => {
      const old = await tx.agent.findUnique({ where: { id: BigInt(agentId) } });
      if (!old) throw notFound('Không tìm thấy đại lý.');
      if (old.active === active) return this.agentJson(old);
      if (active) await this.assertNameFree(tx, old.name, old.id); // kích hoạt lại cũng phải qua kiểm trùng tên (A2)
      const g = await tx.agent.update({
        where: { id: old.id },
        data: active ? { active: true, deactivated_at: null, deactivated_by: null, updated_by: ctx.userId } : { active: false, deactivated_at: new Date(), deactivated_by: ctx.userId, updated_by: ctx.userId },
      });
      await this.log(tx, ctx, active ? 'activate' : 'deactivate', 'agent', g.id, `${active ? 'Kích hoạt lại' : 'Ngừng hoạt động'} đại lý ${g.code} - ${g.name}`, { commission_rate: Number(g.commission_rate) });
      return this.agentJson(g);
    });
  }

  // ---------- thống kê sống ----------

  async stats(ctx: AuthCtx, q: StatsQuery) {
    this.need(ctx, 'view_agent_stats', 'close_agent_period');
    const agent = optId(q.agent_id, 'Đại lý');
    const from = optDate(q.from, 'Từ ngày');
    const to = optDate(q.to, 'Đến ngày');
    return this.db.$queryRaw`
      SELECT s.agent_id::int AS agent_id, COALESCE(g.name::text, '') AS agent_name, s.trip_id::int AS trip_id, to_char(s.trip_date, 'YYYY-MM-DD') AS trip_date,
             to_char(s.departure_time, 'HH24:MI') AS departure_time, s.route_name, s.plate, s.seat_count, s.revenue_amount, s.commission_amount
      FROM v_agent_trip_stats s JOIN agents g ON g.id = s.agent_id
      WHERE (${agent}::bigint IS NULL OR s.agent_id = ${agent}::bigint) AND (${from}::date IS NULL OR s.trip_date >= ${from}::date) AND (${to}::date IS NULL OR s.trip_date <= ${to}::date)
      ORDER BY s.trip_date DESC, s.departure_time DESC, s.agent_id`;
  }

  // ---------- kỳ chốt ----------

  async periods(ctx: AuthCtx) {
    this.need(ctx, 'view_agent_stats', 'close_agent_period', 'manage_agent_debt');
    return this.db.$queryRaw`
      SELECT p.id::int AS period_id, p.name, to_char(p.date_from, 'YYYY-MM-DD') AS date_from, to_char(p.date_to, 'YYYY-MM-DD') AS date_to, p.status, p.closed_at, COALESCE(e.full_name, u.username) AS closed_by_name, p.note,
             EXISTS (SELECT 1 FROM agent_summaries s JOIN agent_debts d ON d.summary_id = s.id JOIN agent_debt_payments y ON y.debt_id = d.id AND y.voided_at IS NULL WHERE s.period_id = p.id) AS has_payment
      FROM agent_periods p LEFT JOIN users u ON u.user_id = p.closed_by LEFT JOIN employees e ON e.id = u.employee_id
      ORDER BY p.date_to DESC, p.id DESC`;
  }

  /** Chốt kỳ (A6, C13): kỳ đã qua, không chồng kỳ đã chốt, MỌI phơi trong kỳ đã đóng băng; ghi bản chụp từ v_agent_trip_stats trong một giao dịch. */
  async closePeriod(ctx: AuthCtx, b: ClosePeriodBody) {
    this.need(ctx, 'close_agent_period');
    const err = periodRangeError(b.date_from, b.date_to, vnToday());
    if (err) throw invalid('VALIDATION_ERROR', err);
    const name = b.name.trim();
    if (!name) throw invalid('VALIDATION_ERROR', 'Nhập tên kỳ.');
    return this.run(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_PERIOD})`;
      const from = new Date(`${b.date_from}T00:00:00Z`);
      const to = new Date(`${b.date_to}T00:00:00Z`);
      const [clash] = await tx.$queryRaw<{ name: string }[]>`SELECT name FROM agent_periods WHERE status = 'closed' AND daterange(date_from, date_to, '[]') && daterange(${from}::date, ${to}::date, '[]') LIMIT 1`;
      if (clash) throw conflict('PERIOD_OVERLAP', `Khoảng ngày chồng với kỳ đã chốt "${clash.name}".`);
      // Phơi (không mẫu, không hủy) có ngày thực tế trong kỳ mà chưa đóng băng → chưa chốt được (C3, C13).
      const open = await tx.$queryRaw<{ name: string; d: string }[]>`
        SELECT tr.name, to_char(COALESCE(m.trip_date, tr.trip_date), 'YYYY-MM-DD') AS d
        FROM trips tr LEFT JOIN trip_manifests m ON m.trip_id = tr.id
        WHERE NOT tr.is_template AND tr.status <> 'cancelled' AND COALESCE(m.trip_date, tr.trip_date) BETWEEN ${from}::date AND ${to}::date AND m.frozen_at IS NULL
        ORDER BY 2, tr.id LIMIT 11`;
      if (open.length) throw conflict('TRIPS_NOT_FROZEN', `Còn phơi chưa đóng băng trong kỳ: ${open.slice(0, 10).map((t) => `${t.name} (${t.d})`).join(', ')}${open.length > 10 ? '…' : ''}.`);
      const p = await tx.agentPeriod.create({ data: { name, date_from: from, date_to: to, note: blankToNull(b.note), status: 'closed', closed_at: new Date(), closed_by: ctx.userId, created_by: ctx.userId } });
      const rows = await tx.$queryRaw<{ agent_id: bigint; agent_name: string; trip_id: bigint; seat_count: number; revenue_amount: number; commission_amount: number }[]>`
        SELECT s.agent_id, g.name::text AS agent_name, s.trip_id, s.seat_count, s.revenue_amount, s.commission_amount
        FROM v_agent_trip_stats s JOIN agents g ON g.id = s.agent_id WHERE s.trip_date BETWEEN ${from}::date AND ${to}::date ORDER BY s.agent_id, s.trip_date, s.trip_id`;
      const byAgent = new Map<bigint, typeof rows>();
      for (const r of rows) byAgent.set(r.agent_id, [...(byAgent.get(r.agent_id) ?? []), r]);
      for (const [agentId, list] of byAgent) {
        await tx.agentSummary.create({
          data: {
            period_id: p.id, agent_id: agentId, agent_name: list[0].agent_name, trip_count: list.length, seat_count: list.reduce((a, r) => a + r.seat_count, 0),
            revenue_amount: list.reduce((a, r) => a + r.revenue_amount, 0), commission_amount: list.reduce((a, r) => a + r.commission_amount, 0),
            trips: { create: list.map((r) => ({ trip_id: r.trip_id, seat_count: r.seat_count, revenue_amount: r.revenue_amount, commission_amount: r.commission_amount })) },
          },
        });
      }
      await this.log(tx, ctx, 'close', 'agent_period', p.id, `Chốt kỳ đại lý "${name}" (${b.date_from} → ${b.date_to}), ${byAgent.size} đại lý`, { date_from: b.date_from, date_to: b.date_to, agents: byAgent.size });
      return { period_id: Number(p.id), name: p.name, date_from: b.date_from, date_to: b.date_to, status: p.status };
    });
  }

  /** Mở lại kỳ (chỉ admin gốc, C8, C12): có tiền đại lý đã nộp (chưa hủy) thì không mở được; công nợ sinh từ kỳ chuyển cancelled, bản chụp bị xóa. */
  async reopenPeriod(ctx: AuthCtx, periodId: number) {
    if (!ctx.isAdmin) throw forbidden('Chỉ admin gốc được mở lại kỳ đã chốt.');
    return this.run(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LOCK_PERIOD})`;
      const p = await tx.agentPeriod.findUnique({ where: { id: BigInt(periodId) }, include: { summaries: { select: { id: true } } } });
      if (!p) throw notFound('Không tìm thấy kỳ.');
      if (p.status !== 'closed') throw conflict('PERIOD_OPEN', 'Kỳ chưa chốt.');
      const sids = p.summaries.map((s) => s.id);
      const paid = await tx.agentDebtPayment.count({ where: { voided_at: null, debt: { summary_id: { in: sids } } } });
      if (paid > 0) throw conflict('PERIOD_HAS_PAYMENT', 'Công nợ của kỳ đã có tiền đại lý nộp, không mở lại được. Hãy điều chỉnh công nợ.');
      const cancelled = await tx.agentDebt.updateMany({ where: { summary_id: { in: sids }, status: { not: 'cancelled' } }, data: { status: 'cancelled' } });
      await tx.agentSummary.deleteMany({ where: { period_id: p.id } });
      await tx.agentPeriod.update({ where: { id: p.id }, data: { status: 'open', closed_at: null, closed_by: null } });
      await this.log(tx, ctx, 'reopen', 'agent_period', p.id, `Mở lại kỳ đại lý "${p.name}" (hủy ${cancelled.count} công nợ, xóa bản chụp)`, { cancelled_debts: cancelled.count });
    });
  }

  async periodSummary(ctx: AuthCtx, periodId: number) {
    this.need(ctx, 'view_agent_stats', 'close_agent_period', 'manage_agent_debt');
    return this.db.$queryRaw`
      SELECT s.id::int AS summary_id, s.agent_id::int AS agent_id, s.agent_name, s.trip_count, s.seat_count, s.revenue_amount, s.commission_amount,
             (SELECT d.id::int FROM agent_debts d WHERE d.summary_id = s.id AND d.status <> 'cancelled') AS debt_id
      FROM agent_summaries s WHERE s.period_id = ${BigInt(periodId)} ORDER BY s.agent_name, s.id`;
  }

  async periodTrips(ctx: AuthCtx, periodId: number) {
    this.need(ctx, 'view_agent_stats', 'close_agent_period', 'manage_agent_debt');
    return this.db.$queryRaw`
      SELECT st.summary_id::int AS summary_id, s.agent_id::int AS agent_id, s.agent_name, st.trip_id::int AS trip_id,
             to_char(COALESCE(m.trip_date, tr.trip_date), 'YYYY-MM-DD') AS trip_date, to_char(tr.departure_time, 'HH24:MI') AS departure_time, rt.label AS route_name, v.plate,
             st.seat_count, st.revenue_amount, st.commission_amount
      FROM agent_summary_trips st JOIN agent_summaries s ON s.id = st.summary_id JOIN trips tr ON tr.id = st.trip_id
      LEFT JOIN trip_manifests m ON m.trip_id = tr.id LEFT JOIN routes rt ON rt.id = tr.route_id LEFT JOIN vehicles v ON v.id = tr.vehicle_id
      WHERE s.period_id = ${BigInt(periodId)} ORDER BY s.agent_name, 5, 6`;
  }

  // ---------- công nợ ----------

  private static readonly DEBT_SELECT = Prisma.sql`
    SELECT d.id::int AS debt_id, d.agent_id::int AS agent_id, g.name::text AS agent_name, d.category, p.name AS period_name, d.amount_due, v.adjusted_amount, v.due_now, v.paid_amount, v.remaining_amount,
           to_char(d.due_date, 'YYYY-MM-DD') AS due_date, d.status, d.note
    FROM agent_debts d JOIN v_agent_debt v ON v.debt_id = d.id JOIN agents g ON g.id = d.agent_id
    LEFT JOIN agent_summaries s ON s.id = d.summary_id LEFT JOIN agent_periods p ON p.id = s.period_id`;

  async debts(ctx: AuthCtx, q: DebtQuery) {
    this.need(ctx, 'manage_agent_debt');
    const agent = optId(q.agent_id, 'Đại lý');
    const status = q.status || null;
    if (status && !DEBT_STATUSES.includes(status)) throw invalid('VALIDATION_ERROR', 'Trạng thái không hợp lệ.');
    return this.db.$queryRaw`${AgentsService.DEBT_SELECT}
      WHERE (${agent}::bigint IS NULL OR d.agent_id = ${agent}::bigint) AND (${status}::text IS NULL OR d.status = ${status}::text) ORDER BY d.id DESC`;
  }

  async debt(ctx: AuthCtx, debtId: number) {
    this.need(ctx, 'manage_agent_debt');
    const [d] = await this.db.$queryRaw<Record<string, unknown>[]>`${AgentsService.DEBT_SELECT} WHERE d.id = ${BigInt(debtId)}`;
    if (!d) throw notFound('Không tìm thấy khoản nợ.');
    const [pays, adjs] = await Promise.all([
      this.db.agentDebtPayment.findMany({ where: { debt_id: BigInt(debtId) }, orderBy: { id: 'asc' } }),
      this.db.agentDebtAdjustment.findMany({ where: { debt_id: BigInt(debtId) }, orderBy: { id: 'asc' } }),
    ]);
    const users = await this.db.user.findMany({
      where: { user_id: { in: [...new Set([...pays.flatMap((p) => [p.created_by, p.voided_by]), ...adjs.map((a) => a.created_by)].filter((x): x is string => !!x))] } },
      select: { user_id: true, username: true, employee: { select: { full_name: true } } },
    });
    const who = new Map(users.map((u) => [u.user_id, nameOf(u)]));
    return {
      ...d,
      payments: pays.map((p) => ({ payment_id: Number(p.id), amount: p.amount, method: p.method, reference: p.reference, note: p.note, paid_at: iso(p.paid_at), created_by_name: who.get(p.created_by) ?? '', voided_at: iso(p.voided_at), voided_by_name: p.voided_by ? (who.get(p.voided_by) ?? '') : null, void_reason: p.void_reason })),
      adjustments: adjs.map((a) => ({ adjustment_id: Number(a.id), amount: a.amount, reason: a.reason, created_at: iso(a.created_at), created_by_name: who.get(a.created_by) ?? '' })),
    };
  }

  /** Dòng tổng hợp của kỳ ĐÃ CHỐT chưa có công nợ chưa hủy, doanh thu − hoa hồng > 0 (dùng cho "Tạo công nợ từ kỳ"). */
  async creatable(ctx: AuthCtx) {
    this.need(ctx, 'manage_agent_debt');
    return this.db.$queryRaw`
      SELECT s.id::int AS summary_id, s.agent_id::int AS agent_id, s.agent_name, s.trip_count, s.seat_count, s.revenue_amount, s.commission_amount, NULL::int AS debt_id, p.name AS period_name
      FROM agent_summaries s JOIN agent_periods p ON p.id = s.period_id AND p.status = 'closed'
      WHERE s.revenue_amount - s.commission_amount > 0 AND NOT EXISTS (SELECT 1 FROM agent_debts d WHERE d.summary_id = s.id AND d.status <> 'cancelled')
      ORDER BY p.date_to DESC, s.agent_name`;
  }

  async createDebt(ctx: AuthCtx, b: CreateDebtBody) {
    this.need(ctx, 'manage_agent_debt');
    return this.run(async (tx) => {
      let data: Prisma.AgentDebtUncheckedCreateInput;
      if (b.summary_id != null) {
        const s = await tx.agentSummary.findUnique({ where: { id: BigInt(b.summary_id) }, include: { period: true } });
        if (!s || s.period.status !== 'closed') throw invalid('VALIDATION_ERROR', 'Dòng tổng hợp không tồn tại hoặc kỳ chưa chốt.');
        const due = s.revenue_amount - s.commission_amount; // A7: số đại lý phải nộp = doanh thu − hoa hồng, KHÔNG sửa tay
        if (due <= 0) throw invalid('VALIDATION_ERROR', 'Doanh thu trừ hoa hồng không dương nên không có gì để thu.');
        if (await tx.agentDebt.count({ where: { summary_id: s.id, status: { not: 'cancelled' } } })) throw conflict('DEBT_EXISTS', 'Dòng tổng hợp này đã có công nợ.');
        data = { agent_id: s.agent_id, summary_id: s.id, category: DEBT_CATEGORY, amount_due: due, note: blankToNull(b.note), created_by: ctx.userId };
      } else {
        const category = (b.category ?? '').trim();
        if (b.agent_id == null || !category || b.amount_due == null) throw invalid('VALIDATION_ERROR', 'Nhập đại lý, hạng mục và số phải nộp.');
        if (!(await tx.agent.count({ where: { id: BigInt(b.agent_id) } }))) throw invalid('VALIDATION_ERROR', 'Đại lý không tồn tại.');
        data = { agent_id: BigInt(b.agent_id), category, amount_due: b.amount_due, due_date: b.due_date ? new Date(`${b.due_date}T00:00:00Z`) : null, note: blankToNull(b.note), created_by: ctx.userId };
      }
      const d = await tx.agentDebt.create({ data });
      await this.log(tx, ctx, 'create', 'agent_debt', d.id, `Tạo công nợ đại lý #${d.id}: ${d.category}, phải nộp ${d.amount_due}đ`, { agent_id: Number(d.agent_id), amount_due: d.amount_due, summary_id: num(d.summary_id) });
      return { debt_id: Number(d.id) };
    });
  }

  /** Khóa dòng nợ + đọc số liệu hiện hành (gốc, điều chỉnh, đã nộp, còn lại) để kiểm trước khi ghi. */
  private async lockDebt(tx: Db, debtId: number) {
    const [d] = await tx.$queryRaw<{ id: bigint; status: string; amount_due: number; adjusted: number; paid: number }[]>`
      SELECT d.id, d.status, d.amount_due, v.adjusted_amount AS adjusted, v.paid_amount AS paid FROM agent_debts d JOIN v_agent_debt v ON v.debt_id = d.id WHERE d.id = ${BigInt(debtId)} FOR UPDATE OF d`;
    if (!d) throw notFound('Không tìm thấy khoản nợ.');
    return { ...d, remaining: d.amount_due + d.adjusted - d.paid };
  }

  async addPayment(ctx: AuthCtx, debtId: number, b: PaymentBody) {
    this.need(ctx, 'manage_agent_debt');
    return this.run(async (tx) => {
      const d = await this.lockDebt(tx, debtId);
      if (d.status === 'cancelled') throw conflict('DEBT_CANCELLED', 'Khoản nợ đã hủy.');
      if (b.amount > d.remaining) throw invalid('VALIDATION_ERROR', `Số tiền nộp vượt số còn phải nộp (${d.remaining}đ).`);
      const p = await tx.agentDebtPayment.create({ data: { debt_id: d.id, amount: b.amount, method: b.method, reference: blankToNull(b.reference), note: blankToNull(b.note), created_by: ctx.userId } });
      await tx.agentDebt.update({ where: { id: d.id }, data: { status: debtStatusOf(d.remaining - b.amount) } });
      await this.log(tx, ctx, 'payment', 'agent_debt', d.id, `Đại lý nộp ${b.amount}đ (${b.method}) cho công nợ #${d.id}`, { payment_id: Number(p.id), amount: b.amount, method: b.method });
      return { payment_id: Number(p.id) };
    });
  }

  async voidPayment(ctx: AuthCtx, debtId: number, paymentId: number, b: ReasonBody) {
    this.need(ctx, 'manage_agent_debt');
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do hủy.');
    return this.run(async (tx) => {
      const d = await this.lockDebt(tx, debtId);
      const p = await tx.agentDebtPayment.findFirst({ where: { id: BigInt(paymentId), debt_id: d.id } });
      if (!p) throw notFound('Không tìm thấy dòng nộp tiền.');
      if (p.voided_at) throw conflict('ALREADY_VOIDED', 'Dòng nộp tiền đã hủy.');
      await tx.agentDebtPayment.update({ where: { id: p.id }, data: { voided_at: new Date(), voided_by: ctx.userId, void_reason: reason } });
      if (d.status !== 'cancelled') await tx.agentDebt.update({ where: { id: d.id }, data: { status: debtStatusOf(d.remaining + p.amount) } });
      await this.log(tx, ctx, 'void_payment', 'agent_debt', d.id, `Hủy dòng nộp ${p.amount}đ của công nợ #${d.id}: ${reason}`, { payment_id: paymentId, amount: p.amount, reason });
    });
  }

  async adjust(ctx: AuthCtx, debtId: number, b: AdjustBody) {
    if (!ctx.isAdmin) throw forbidden('Chỉ admin gốc được điều chỉnh công nợ.');
    const reason = b.reason.trim();
    if (!reason) throw invalid('VALIDATION_ERROR', 'Nhập lý do điều chỉnh.');
    return this.run(async (tx) => {
      const d = await this.lockDebt(tx, debtId);
      if (d.status === 'cancelled') throw conflict('DEBT_CANCELLED', 'Khoản nợ đã hủy.');
      const err = adjustmentError(d.amount_due, d.adjusted, d.paid, b.amount);
      if (err) throw invalid('VALIDATION_ERROR', err);
      const a = await tx.agentDebtAdjustment.create({ data: { debt_id: d.id, amount: b.amount, reason, created_by: ctx.userId } });
      await tx.agentDebt.update({ where: { id: d.id }, data: { status: debtStatusOf(d.remaining + b.amount) } });
      await this.log(tx, ctx, 'adjust', 'agent_debt', d.id, `Điều chỉnh công nợ #${d.id}: ${b.amount > 0 ? '+' : ''}${b.amount}đ (${reason})`, { adjustment_id: Number(a.id), amount: b.amount, reason });
      return { adjustment_id: Number(a.id) };
    });
  }

  async cancelDebt(ctx: AuthCtx, debtId: number) {
    this.need(ctx, 'manage_agent_debt');
    return this.run(async (tx) => {
      const d = await this.lockDebt(tx, debtId);
      if (d.status === 'cancelled') return;
      if (await tx.agentDebtPayment.count({ where: { debt_id: d.id, voided_at: null } })) throw conflict('DEBT_HAS_PAYMENT', 'Khoản nợ đã có tiền nộp, không hủy được (hủy các dòng nộp trước).');
      await tx.agentDebt.update({ where: { id: d.id }, data: { status: 'cancelled' } });
      await this.log(tx, ctx, 'cancel', 'agent_debt', d.id, `Hủy công nợ đại lý #${d.id}`);
    });
  }
}

// Route /api/admin: agents (thiết lập), agent-stats, agent-periods, agent-debts; khóa quyền kiểm lại trong service (A11, nhiều khóa cùng đọc).
@Controller('admin')
export class AgentsController {
  constructor(private readonly s: AgentsService) {}

  @Get('agents') @RequirePermission('manage_agents', 'view_agent_stats', 'close_agent_period', 'manage_agent_debt')
  agents(@Auth() ctx: AuthCtx) { return this.s.list(ctx); }
  @Post('agents') @RequirePermission('manage_agents')
  createAgent(@Auth() ctx: AuthCtx, @Body() b: AgentBody) { return this.s.create(ctx, b); }
  @Patch('agents/:id') @RequirePermission('manage_agents')
  updateAgent(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: AgentBody) { return this.s.update(ctx, i, b); }
  @Post('agents/:id/deactivate') @HttpCode(200) @RequirePermission('manage_agents')
  deactivate(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.setActive(ctx, i, false); }
  @Post('agents/:id/activate') @HttpCode(200) @RequirePermission('manage_agents')
  activate(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.setActive(ctx, i, true); }

  @Get('agent-stats') @RequirePermission('view_agent_stats', 'close_agent_period')
  stats(@Auth() ctx: AuthCtx, @Query() q: StatsQuery) { return this.s.stats(ctx, q); }

  @Get('agent-periods') @RequirePermission('view_agent_stats', 'close_agent_period', 'manage_agent_debt')
  periods(@Auth() ctx: AuthCtx) { return this.s.periods(ctx); }
  @Post('agent-periods/close') @HttpCode(200) @RequirePermission('close_agent_period')
  close(@Auth() ctx: AuthCtx, @Body() b: ClosePeriodBody) { return this.s.closePeriod(ctx, b); }
  @Post('agent-periods/:id/reopen') @HttpCode(200) @RequirePermission('close_agent_period')
  reopen(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.reopenPeriod(ctx, i); }
  @Get('agent-periods/:id/summary') @RequirePermission('view_agent_stats', 'close_agent_period', 'manage_agent_debt')
  summary(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.periodSummary(ctx, i); }
  @Get('agent-periods/:id/trips') @RequirePermission('view_agent_stats', 'close_agent_period', 'manage_agent_debt')
  periodTrips(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.periodTrips(ctx, i); }

  @Get('agent-debts') @RequirePermission('manage_agent_debt')
  debts(@Auth() ctx: AuthCtx, @Query() q: DebtQuery) { return this.s.debts(ctx, q); }
  @Get('agent-debts/creatable') @RequirePermission('manage_agent_debt')
  creatable(@Auth() ctx: AuthCtx) { return this.s.creatable(ctx); }
  @Get('agent-debts/:id') @RequirePermission('manage_agent_debt')
  debt(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.debt(ctx, i); }
  @Post('agent-debts') @RequirePermission('manage_agent_debt')
  createDebt(@Auth() ctx: AuthCtx, @Body() b: CreateDebtBody) { return this.s.createDebt(ctx, b); }
  @Post('agent-debts/:id/payments') @RequirePermission('manage_agent_debt')
  pay(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: PaymentBody) { return this.s.addPayment(ctx, i, b); }
  @Post('agent-debts/:id/payments/:pid/void') @HttpCode(200) @RequirePermission('manage_agent_debt')
  voidPay(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Param('pid', id()) pid: number, @Body() b: ReasonBody) { return this.s.voidPayment(ctx, i, pid, b); }
  @Post('agent-debts/:id/adjustments') @RequirePermission('manage_agent_debt')
  adjust(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: AdjustBody) { return this.s.adjust(ctx, i, b); }
  @Post('agent-debts/:id/cancel') @HttpCode(200) @RequirePermission('manage_agent_debt')
  cancel(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.cancelDebt(ctx, i); }
}
