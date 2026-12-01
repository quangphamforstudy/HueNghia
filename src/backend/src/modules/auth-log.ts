// Nhật ký đăng nhập (Admin > Nhật ký; khóa view_activity_logs) — hợp đồng ở src/frontend/entities/activity-log/api/authLogApi.ts, dữ liệu theo Plan/ERD_NhatKyHoatDong v4.2.
// ĐÃ CÓ: danh sách phiên (user_sessions) với trạng thái suy ra (hết hạn tính ngay, không chờ job), sự kiện đăng nhập (activity_logs category = auth), thu hồi phiên (revoke_sessions).
// Khóa nhập sai (users.failed_login_*), thiết bị (user_devices, cookie hn_device) với chặn / mở chặn, mở khóa; sự kiện ghi vào activity_logs (category auth, detail: reason / failed_count / locked / by).
import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Query } from '@nestjs/common';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { conflict, forbidden, invalid, notFound } from '../common/api-error';
import { ActivityService } from '../common/activity';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { clearFailuresFor } from '../common/rate-limit';

const REVOKE_REASONS = ['logout', 'expired', 'idle_timeout', 'browser_closed', 'relogin', 'admin_revoke', 'account_locked', 'employee_status', 'password_changed', 'username_changed', 'device_blocked'];
const EVENT_TYPES = ['login_failed', 'login_blocked', 'account_unlocked', 'device_unblocked'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Query danh sách phiên.
class SessionQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(30) reason?: string;
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
  @IsOptional() @IsString() @MaxLength(10) limit?: string;
  @IsOptional() @IsString() @MaxLength(10) offset?: string;
}
// Query danh sách sự kiện đăng nhập.
class EventQuery extends SessionQuery {
  @IsOptional() @IsString() @MaxLength(30) event_type?: string;
}
// Body chặn thiết bị: ghi chú bắt buộc.
class BlockBody {
  @IsString() @MinLength(1) @MaxLength(500) note: string;
}
// Query thiết bị.
class DeviceQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(10) status?: string;
}

const day = (v: string | undefined, what: string) => {
  if (v == null || v === '') return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw invalid('VALIDATION_ERROR', `${what} không hợp lệ (dd/mm/yyyy).`);
  return d;
};
const page = (q: SessionQuery) => ({ limit: Math.min(200, Math.max(1, Number(q.limit) || 20)), offset: Math.max(0, Number(q.offset) || 0) });
const like = (q: string | undefined) => (q?.trim() ? `%${q.trim().toLowerCase().replace(/[\\%_]/g, '\\$&')}%` : null);
/** Nhãn thiết bị + nền tảng đoán từ User-Agent (đủ để nhận biết máy; không có bảng thiết bị). */
const device = (ua: string | null) => {
  const s = ua ?? '';
  const platform = /Windows/i.test(s) ? 'Windows' : /Android/i.test(s) ? 'Android' : /iPhone|iPad|iOS/i.test(s) ? 'iOS' : /Mac OS|Macintosh/i.test(s) ? 'macOS' : /Linux/i.test(s) ? 'Linux' : '';
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Chrome\//.test(s) ? 'Chrome' : /Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : '';
  return { label: [browser, platform].filter(Boolean).join(' / ') || (s ? s.slice(0, 40) : ''), platform };
};

// Nghiệp vụ đọc nhật ký đăng nhập + thu hồi phiên.
@Injectable()
export class AuthLogService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  async sessions(q: SessionQuery) {
    const [from, to, kw] = [day(q.from, 'Từ ngày'), day(q.to, 'Đến ngày'), like(q.q)];
    const reason = q.reason || null;
    if (reason && reason !== 'active' && !REVOKE_REASONS.includes(reason)) throw invalid('VALIDATION_ERROR', 'Lý do không hợp lệ.');
    const { limit, offset } = page(q);
    // Trạng thái hiệu lực: đã thu hồi → revoke_reason; chưa thu hồi mà quá expires_at → expired (suy ngay, không chờ job); còn lại = đang hoạt động.
    const state = Prisma.sql`CASE WHEN s.revoked_at IS NOT NULL THEN s.revoke_reason WHEN s.expires_at <= now() THEN 'expired' ELSE 'active' END`;
    const where = Prisma.sql`(${from}::date IS NULL OR (s.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= ${from}::date) AND (${to}::date IS NULL OR (s.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= ${to}::date)
      AND (${kw}::text IS NULL OR lower(u.username) LIKE ${kw} OR lower(COALESCE(e.full_name, '')) LIKE ${kw} OR lower(COALESCE(s.user_agent, '')) LIKE ${kw} OR host(s.ip) LIKE ${kw})
      AND (${reason}::text IS NULL OR ${state} = ${reason}::text)`;
    const [rows, [{ n }]] = await Promise.all([
      this.db.$queryRaw<{ session_id: string; username: string; full_name: string | null; user_agent: string | null; ip: string | null; created_at: Date; revoked_at: Date | null; revoke_reason: string | null; expires_at: Date; last_seen_at: Date; revoked_by_name: string | null }[]>`
        SELECT s.id::text AS session_id, u.username, e.full_name, s.user_agent, host(s.ip) AS ip, s.created_at, s.revoked_at, s.revoke_reason, s.expires_at, s.last_seen_at,
               COALESCE(re.full_name, rb.username) AS revoked_by_name
        FROM user_sessions s JOIN users u ON u.user_id = s.user_id LEFT JOIN employees e ON e.id = u.employee_id
        LEFT JOIN users rb ON rb.user_id = s.revoked_by LEFT JOIN employees re ON re.id = rb.employee_id
        WHERE ${where} ORDER BY s.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM user_sessions s JOIN users u ON u.user_id = s.user_id LEFT JOIN employees e ON e.id = u.employee_id WHERE ${where}`,
    ]);
    const now = Date.now();
    return {
      items: rows.map((r) => {
        const ended = r.revoked_at == null && r.expires_at.getTime() <= now;
        const d = device(r.user_agent);
        return { session_id: r.session_id, username: r.username, full_name: r.full_name, device_label: d.label, platform: d.platform, ip: r.ip, created_at: r.created_at.toISOString(), revoked_at: (ended ? r.expires_at : r.revoked_at)?.toISOString() ?? null, revoke_reason: ended ? 'expired' : r.revoke_reason, revoked_by_name: r.revoked_by_name, last_seen_at: r.last_seen_at.toISOString() };
      }),
      total: n,
    };
  }

  /** Sự kiện đăng nhập thất bại / bị chặn / mở khóa (activity_logs category = auth); các sự kiện khác (đăng nhập thành công, đổi mật khẩu…) không thuộc danh sách này. */
  async events(q: EventQuery) {
    const [from, to, kw] = [day(q.from, 'Từ ngày'), day(q.to, 'Đến ngày'), like(q.q)];
    const type = q.event_type || null;
    if (type && !EVENT_TYPES.includes(type)) throw invalid('VALIDATION_ERROR', 'Loại sự kiện không hợp lệ.');
    const reason = q.reason || null;
    const { limit, offset } = page(q);
    const where = Prisma.sql`l.category = 'auth' AND l.event_type = ANY(${EVENT_TYPES}::text[]) AND (${type}::text IS NULL OR l.event_type = ${type}::text)
      AND (${from}::date IS NULL OR (l.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= ${from}::date) AND (${to}::date IS NULL OR (l.occurred_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= ${to}::date)
      AND (${kw}::text IS NULL OR lower(COALESCE(l.username, '')) LIKE ${kw} OR lower(COALESCE(l.user_agent, '')) LIKE ${kw} OR COALESCE(l.ip, '') LIKE ${kw})
      AND (${reason}::text IS NULL OR l.detail->>'reason' = ${reason}::text)`;
    const [rows, [{ n }]] = await Promise.all([
      this.db.$queryRaw<{ event_id: string; occurred_at: Date; username: string | null; event_type: string; user_agent: string | null; ip: string | null; detail: Record<string, unknown> | null }[]>`
        SELECT l.id::text AS event_id, l.occurred_at, l.username, l.event_type, l.user_agent, l.ip AS ip, l.detail FROM activity_logs l WHERE ${where} ORDER BY l.occurred_at DESC, l.id DESC LIMIT ${limit} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM activity_logs l WHERE ${where}`,
    ]);
    return {
      items: rows.map((r) => ({
        event_id: r.event_id, occurred_at: r.occurred_at.toISOString(), username: r.username, event_type: r.event_type, device_label: device(r.user_agent).label, ip: r.ip, user_agent: r.user_agent,
        reason: (r.detail?.reason as string | undefined) ?? null, failed_count: (r.detail?.failed_count as number | undefined) ?? null, locked: r.detail?.locked === true, by_name: (r.detail?.by as string | undefined) ?? null,
      })),
      total: n,
    };
  }

  /** Thu hồi phiên (revoke_sessions): không thu hồi phiên của chính mình, của admin gốc hoặc của nhóm HR được bảo vệ; phiên đã kết thúc → 409 NOT_ACTIVE. */
  async revoke(ctx: AuthCtx, sessionId: string) {
    if (!UUID.test(sessionId)) throw notFound('Không tìm thấy phiên.');
    const s = await this.db.userSession.findUnique({ where: { id: sessionId }, include: { user: { include: { employee: { include: { type: { include: { permissions: true } } } } } } } });
    if (!s) throw notFound('Không tìm thấy phiên.');
    if (s.id === ctx.sessionId || s.user_id === ctx.userId) throw forbidden('Không thu hồi được phiên của chính bạn.');
    const holders = new Set(['manage_hr', 'manage_accounts']);
    if (!ctx.isAdmin && (s.user.is_root || s.user.employee?.type.permissions.some((p) => holders.has(p.permission_key)))) throw forbidden('Chỉ admin gốc được thu hồi phiên của admin gốc hoặc nhóm nhân sự được bảo vệ.');
    if (s.revoked_at || s.expires_at.getTime() <= Date.now()) throw conflict('NOT_ACTIVE', 'Phiên đã kết thúc.');
    await this.db.$transaction(async (tx) => {
      await tx.userSession.update({ where: { id: s.id }, data: { revoked_at: new Date(), revoke_reason: 'admin_revoke', revoked_by: ctx.userId } });
      await this.activity.log(ctx, { category: 'auth', event_type: 'session_revoked', entity: 'session', entity_id: s.id, summary: `Thu hồi phiên của ${s.user.username}`, detail: { reason: 'admin_revoke', target: s.user.username } }, tx);
    });
  }

  // ---------- khóa nhập sai ----------

  private async guard(ctx: AuthCtx, userId: string) {
    const u = await this.db.user.findUnique({ where: { user_id: userId }, include: { employee: { include: { type: { include: { permissions: true } } } } } });
    if (!u) throw notFound('Không tìm thấy tài khoản.');
    const protectedHolder = u.employee?.type.permissions.some((p) => p.permission_key === 'manage_hr' || p.permission_key === 'manage_accounts');
    // Tài khoản HR chỉ admin gốc mở; tài khoản admin gốc chỉ admin gốc khác mở (không tự mở).
    if (u.is_root ? !ctx.isAdmin || u.user_id === ctx.userId : protectedHolder && !ctx.isAdmin) throw forbidden('Bạn không có quyền với tài khoản này.');
    return u;
  }

  async lockedAccounts() {
    return this.db.$queryRaw`
      SELECT u.user_id::text AS user_id, u.username, e.full_name, u.is_root, u.failed_login_count, u.failed_login_locked_at
      FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.failed_login_locked_at IS NOT NULL ORDER BY u.failed_login_locked_at DESC`;
  }
  async unlock(ctx: AuthCtx, userId: string) {
    if (!UUID.test(userId)) throw notFound('Không tìm thấy tài khoản.');
    const u = await this.guard(ctx, userId);
    if (!u.failed_login_locked_at) throw conflict('NOT_LOCKED', 'Tài khoản không bị khóa do nhập sai.');
    clearFailuresFor(u.username);
    await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { user_id: userId }, data: { failed_login_count: 0, failed_login_at: null, failed_login_locked_at: null } });
      await this.activity.log(ctx, { category: 'auth', event_type: 'account_unlocked', entity: 'account', entity_id: userId, summary: `Mở khóa nhập sai cho ${u.username}`, detail: { by: ctx.username, target: u.username } }, tx);
    });
  }

  // ---------- thiết bị ----------

  async devices(q: DeviceQuery) {
    const kw = like(q.q);
    const status = q.status || null;
    if (status && !['active', 'blocked'].includes(status)) throw invalid('VALIDATION_ERROR', 'Trạng thái không hợp lệ.');
    return this.db.$queryRaw`
      SELECT d.id::text AS device_id, u.username, e.full_name, d.label, d.platform, d.first_ip, d.last_ip, d.first_seen_at, d.last_seen_at, d.status,
             COALESCE(be.full_name, bu.username) AS blocked_by_name, d.blocked_at, d.block_note,
             (SELECT count(DISTINCT o.user_id)::int FROM user_devices o WHERE o.token_hash = d.token_hash AND o.user_id <> d.user_id) AS shared_with
      FROM user_devices d JOIN users u ON u.user_id = d.user_id LEFT JOIN employees e ON e.id = u.employee_id LEFT JOIN users bu ON bu.user_id = d.blocked_by LEFT JOIN employees be ON be.id = bu.employee_id
      WHERE (${status}::text IS NULL OR d.status = ${status}::text) AND (${kw}::text IS NULL OR lower(u.username) LIKE ${kw} OR lower(COALESCE(e.full_name, '')) LIKE ${kw} OR lower(COALESCE(d.label, '')) LIKE ${kw} OR COALESCE(d.last_ip, '') LIKE ${kw})
      ORDER BY d.last_seen_at DESC LIMIT 500`;
  }
  /** Chặn thiết bị: ghi chú bắt buộc; thu hồi mọi phiên đang sống của thiết bị với lý do device_blocked. */
  async block(ctx: AuthCtx, deviceId: string, b: BlockBody) {
    if (!UUID.test(deviceId)) throw notFound('Không tìm thấy thiết bị.');
    const note = b.note.trim();
    if (!note) throw invalid('VALIDATION_ERROR', 'Nhập ghi chú chặn thiết bị.');
    const d = await this.db.userDevice.findUnique({ where: { id: deviceId }, include: { user: true } });
    if (!d) throw notFound('Không tìm thấy thiết bị.');
    await this.guard(ctx, d.user_id);
    if (d.user_id === ctx.userId) throw forbidden('Không chặn được thiết bị của chính bạn.');
    if (d.status === 'blocked') throw conflict('ALREADY_BLOCKED', 'Thiết bị đã bị chặn.');
    await this.db.$transaction(async (tx) => {
      await tx.userDevice.update({ where: { id: d.id }, data: { status: 'blocked', blocked_by: ctx.userId, blocked_at: new Date(), block_note: note } });
      const r = await tx.userSession.updateMany({ where: { device_id: d.id, revoked_at: null }, data: { revoked_at: new Date(), revoke_reason: 'device_blocked', revoked_by: ctx.userId } });
      await this.activity.log(ctx, { category: 'auth', event_type: 'device_blocked', entity: 'device', entity_id: d.id, summary: `Chặn thiết bị ${d.label ?? ''} của ${d.user.username}: ${note}`, detail: { by: ctx.username, revoked_sessions: r.count } }, tx);
    });
  }
  async unblock(ctx: AuthCtx, deviceId: string) {
    if (!UUID.test(deviceId)) throw notFound('Không tìm thấy thiết bị.');
    const d = await this.db.userDevice.findUnique({ where: { id: deviceId }, include: { user: true } });
    if (!d) throw notFound('Không tìm thấy thiết bị.');
    await this.guard(ctx, d.user_id);
    if (d.status !== 'blocked') throw conflict('NOT_BLOCKED', 'Thiết bị không bị chặn.');
    await this.db.$transaction(async (tx) => {
      await tx.userDevice.update({ where: { id: d.id }, data: { status: 'active', blocked_by: null, blocked_at: null, block_note: null } });
      await this.activity.log(ctx, { category: 'auth', event_type: 'device_unblocked', entity: 'device', entity_id: d.id, summary: `Mở chặn thiết bị ${d.label ?? ''} của ${d.user.username}`, detail: { by: ctx.username } }, tx);
    });
  }
}

// Route /api/admin/auth-log/*.
@Controller('admin/auth-log')
export class AuthLogController {
  constructor(private readonly s: AuthLogService) {}

  @Get('sessions') @RequirePermission('view_activity_logs')
  sessions(@Query() q: SessionQuery) { return this.s.sessions(q); }
  @Get('events') @RequirePermission('view_activity_logs')
  events(@Query() q: EventQuery) { return this.s.events(q); }
  @Post('sessions/:id/revoke') @HttpCode(200) @RequirePermission('revoke_sessions')
  revoke(@Auth() ctx: AuthCtx, @Param('id') i: string) { return this.s.revoke(ctx, i); }

  @Get('locked-accounts') @RequirePermission('view_activity_logs', 'manage_accounts')
  locked() { return this.s.lockedAccounts(); }
  @Post('locked-accounts/:id/unlock') @HttpCode(200) @RequirePermission('manage_accounts')
  unlock(@Auth() ctx: AuthCtx, @Param('id') i: string) { return this.s.unlock(ctx, i); }
  @Get('devices') @RequirePermission('manage_devices', 'view_activity_logs')
  devices(@Query() q: DeviceQuery) { return this.s.devices(q); }
  @Post('devices/:id/block') @HttpCode(200) @RequirePermission('manage_devices')
  block(@Auth() ctx: AuthCtx, @Param('id') i: string, @Body() b: BlockBody) { return this.s.block(ctx, i, b); }
  @Post('devices/:id/unblock') @HttpCode(200) @RequirePermission('manage_devices')
  unblock(@Auth() ctx: AuthCtx, @Param('id') i: string) { return this.s.unblock(ctx, i); }
}
