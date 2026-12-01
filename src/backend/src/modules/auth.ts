import { Body, Controller, Get, HttpCode, Injectable, OnModuleDestroy, OnModuleInit, Post, Req, Res } from '@nestjs/common';
import { IsString, MaxLength, MinLength } from 'class-validator';
import argon2 from 'argon2';
import type { Request, Response } from 'express';
import { PrismaService } from '../prisma.service';
import { ApiError, badRequest, invalid } from '../common/api-error';
import { ActivityService, revokeSessions } from '../common/activity';
import {
  Auth, AuthCtx, Authenticated, Public, USER_ACCESS_INCLUDE, accountBlockReason, clearSessionCookie, effectivePermissions, hashToken, newToken,
  DEVICE_COOKIE, idleTimeoutMs, readCookie, requestMeta, sessionTtlMs, setDeviceCookie, setSessionCookie,
} from '../common/auth';
import { dormantDays, dormantReason, isDormant } from '../common/dormant';
import { assertNotLimited, clearFailures, recordFailure } from '../common/rate-limit';
import { passwordError } from '../common/rules';

// Body đăng nhập: tên đăng nhập + mật khẩu (giới hạn độ dài để chặn payload khổng lồ).
class LoginDto {
  @IsString() @MinLength(1) @MaxLength(100) username: string;
  @IsString() @MinLength(1) @MaxLength(256) password: string;
}

// Body đổi mật khẩu: mật khẩu hiện tại + mật khẩu mới.
class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(256) current_password: string;
  @IsString() @MinLength(1) @MaxLength(256) new_password: string;
}

// Nghiệp vụ phiên đăng nhập: đăng nhập (giới hạn thử sai), đăng xuất (thu hồi phiên), đổi mật khẩu, mô tả phiên cho frontend.
@Injectable()
export class AuthService implements OnModuleInit, OnModuleDestroy {
  private dummyHash?: Promise<string>;

  private sweepTimer: NodeJS.Timeout | null = null;

  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  // Quét khóa tài khoản lâu không đăng nhập mỗi 6 giờ (không quét ngay lúc khởi động: tránh khóa hàng loạt bất ngờ khi vừa triển khai).
  onModuleInit() {
    this.sweepTimer = setInterval(() => void this.sweepDormant().catch(() => undefined), 6 * 3_600_000);
    this.sweepTimer.unref();
  }
  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  /** Khóa một tài khoản vì lâu không đăng nhập: thu hồi phiên còn sống (nếu có), ghi lý do. */
  private async lockDormant(userId: string, days: number) {
    await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { user_id: userId }, data: { is_active: false, locked_at: new Date(), locked_by: null, lock_reason: dormantReason(days) } });
      await revokeSessions(tx, userId, 'account_locked');
    });
  }

  /** Khóa mọi tài khoản đang hoạt động quá hạn không đăng nhập (trừ admin gốc). Trả số tài khoản vừa khóa. */
  async sweepDormant(): Promise<number> {
    const days = dormantDays();
    if (!days) return 0;
    const rows = await this.db.user.findMany({ where: { is_active: true, is_root: false }, select: { user_id: true, username: true, is_root: true, last_login_at: true, reactivated_at: true, created_at: true } });
    let n = 0;
    for (const u of rows.filter((x) => isDormant(x, days))) {
      await this.lockDormant(u.user_id, days);
      await this.activity.log({ username: u.username }, { category: 'admin', event_type: 'lock', entity: 'account', entity_id: u.user_id, summary: `Tự khóa tài khoản ${u.username}: không đăng nhập quá ${days} ngày`, detail: { reason: 'dormant', days } });
      n += 1;
    }
    return n;
  }

  /** SessionDto của hợp đồng: dùng chung cho login / session / change-password. */
  async sessionDto(sessionId: string) {
    const s = await this.db.userSession.findUniqueOrThrow({ where: { id: sessionId }, include: { user: { include: USER_ACCESS_INCLUDE } } });
    const { user } = s;
    // `role` của hợp đồng frontend: admin gốc → code 'admin' (frontend nhận admin gốc theo mã này); người khác → LOẠI nhân viên của hồ sơ.
    const role = user.is_root || !user.employee
      ? { id: 0, code: 'admin', name: user.display_name ?? 'Quản trị viên hệ thống' }
      : { id: user.employee.type.id, code: user.employee.type.code, name: user.employee.type.name };
    // C2: quyền được phép cấp cho người khác (trần ủy quyền, ERD e / n): admin gốc = toàn bộ danh mục; người khác = employee_type_grantable_permissions của LOẠI mình.
    const grantable = user.is_root
      ? (await this.db.permission.findMany({ select: { key: true } })).map((p) => p.key)
      : user.employee ? (await this.db.employeeTypeGrantable.findMany({ where: { employee_type_id: user.employee.type.id } })).map((g) => g.permission_key) : [];
    return {
      session: { id: s.id, expires_at: s.expires_at.toISOString() },
      user: { user_id: user.user_id, username: user.username, must_change_password: user.must_change_password, role },
      permissions: await effectivePermissions(this.db, user),
      grantable_permissions: grantable.sort(),
    };
  }

  // Đăng nhập: chặn khi thử sai quá nhiều, kiểm mật khẩu argon2 (luôn băm một lần để không lộ username), kiểm khóa tài khoản,
  // tạo phiên + cookie httpOnly trong một giao dịch, ghi nhật ký (cả khi thất bại).
  async login(dto: LoginDto, req: Request, res: Response) {
    const meta = requestMeta(req);
    const username = dto.username.trim();
    const limitKey = `login|${meta.ip}|${username.toLowerCase()}`;
    assertNotLimited(limitKey);

    const user = await this.db.user.findUnique({ where: { username }, include: USER_ACCESS_INCLUDE });
    // Luôn băm/so sánh một lần kể cả khi user không tồn tại → thời gian phản hồi không lộ username.
    const hash = user?.password_hash ?? (await (this.dummyHash ??= argon2.hash('khong-ton-tai-0')));
    const passwordOk = await argon2.verify(hash, dto.password).catch(() => false);
    const who = { userId: user?.user_id, username, ...meta };

    if (!user || !passwordOk) {
      recordFailure(limitKey);
      // ERD_NhatKyHoatDong B4: 5 lần sai liên tiếp trong 15 phút → khóa tài khoản (áp cả admin gốc) cho tới khi có người mở khóa.
      let detail: object | undefined;
      if (user) {
        const fresh = user.failed_login_at && Date.now() - user.failed_login_at.getTime() < 15 * 60_000;
        const count = (fresh ? user.failed_login_count : 0) + 1;
        const locked = count >= 5;
        await this.db.user.update({ where: { user_id: user.user_id }, data: { failed_login_count: count, failed_login_at: new Date(), ...(locked && !user.failed_login_locked_at ? { failed_login_locked_at: new Date() } : {}) } });
        detail = { failed_count: count, locked };
      }
      await this.activity.log(who, { category: 'auth', event_type: 'login_failed', summary: 'Sai tên đăng nhập hoặc mật khẩu', detail });
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Sai tên đăng nhập hoặc mật khẩu.');
    }
    if (user.failed_login_locked_at) {
      await this.activity.log(who, { category: 'auth', event_type: 'login_failed', summary: 'Tài khoản khóa do nhập sai mật khẩu', detail: { reason: 'failed_login_locked', locked: true } });
      throw new ApiError(403, 'ACCOUNT_INACTIVE', 'Tài khoản bị khóa do nhập sai mật khẩu nhiều lần. Liên hệ quản trị viên để mở khóa.');
    }
    // Khóa thủ công, hoặc nhân viên đang ở trạng thái khóa tài khoản (nghỉ việc, tạm ngưng...); admin gốc không xét trạng thái nhân viên.
    const blocked = accountBlockReason(user);
    if (blocked) {
      await this.activity.log(who, { category: 'auth', event_type: 'login_failed', summary: user.is_active ? 'Trạng thái nhân viên khóa đăng nhập' : 'Tài khoản đã bị khóa' });
      throw new ApiError(403, 'ACCOUNT_INACTIVE', blocked);
    }

    // Lâu không đăng nhập (DORMANT_LOCK_DAYS, mặc định 30 ngày; admin gốc miễn): khóa tài khoản, admin mở khóa thì tính lại từ lúc mở.
    const days = dormantDays();
    if (isDormant(user, days)) {
      await this.lockDormant(user.user_id, days);
      await this.activity.log(who, { category: 'auth', event_type: 'login_failed', summary: 'Tài khoản bị khóa do lâu không đăng nhập', detail: { reason: 'dormant', days } });
      throw new ApiError(403, 'ACCOUNT_INACTIVE', dormantReason(days));
    }

    // Thiết bị: nhận ra bằng cookie hn_device (chưa có thì cấp mới); thiết bị bị chặn thì từ chối (login_blocked).
    const deviceToken = readCookie(req, DEVICE_COOKIE) ?? newToken();
    const ua = meta.userAgent ?? '';
    const platform = /Windows/i.test(ua) ? 'Windows' : /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Mac OS|Macintosh/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '';
    const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
    const label = [browser, platform].filter(Boolean).join(' / ') || ua.slice(0, 40);
    const deviceHash = hashToken(deviceToken);
    const device = await this.db.userDevice.upsert({
      where: { user_id_token_hash: { user_id: user.user_id, token_hash: deviceHash } },
      update: { last_seen_at: new Date(), last_ip: meta.ip },
      create: { user_id: user.user_id, token_hash: deviceHash, label, platform, first_ip: meta.ip, last_ip: meta.ip },
    });
    if (device.status === 'blocked') {
      await this.activity.log(who, { category: 'auth', event_type: 'login_blocked', summary: 'Thiết bị bị chặn', detail: { reason: 'device_blocked', device_id: device.id } });
      throw new ApiError(403, 'DEVICE_BLOCKED', 'Thiết bị này đã bị chặn đăng nhập. Liên hệ quản trị viên.');
    }

    const token = newToken();
    const expires = new Date(Date.now() + sessionTtlMs());
    // ERD_NhatKyHoatDong v4.2 bước 4-6: một tài khoản chỉ một thiết bị có phiên sống. Khóa dòng users để hai đăng nhập đồng thời không cùng lọt.
    const session = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM users WHERE user_id = ${user.user_id}::uuid FOR UPDATE`;
      const now = Date.now();
      const open = await tx.userSession.findMany({ where: { user_id: user.user_id, revoked_at: null } });
      let blocker: string | null = null;
      for (const o of open) {
        const ended = o.expires_at.getTime() <= now ? 'expired' : o.last_seen_at.getTime() + idleTimeoutMs() <= now ? 'idle_timeout' : null;
        if (ended) await tx.userSession.update({ where: { id: o.id }, data: { revoked_at: new Date(), revoke_reason: ended } });
        else if (o.device_id === device.id) await tx.userSession.update({ where: { id: o.id }, data: { revoked_at: new Date(), revoke_reason: 'relogin' } });
        else if (process.env.SINGLE_DEVICE_LOGIN !== 'off') blocker = o.id; // 'off' CHỈ cho E2E / test (mỗi context trình duyệt là một thiết bị mới)
      }
      if (blocker) return blocker;
      const s = await tx.userSession.create({
        data: { user_id: user.user_id, token_hash: hashToken(token), expires_at: expires, ip: meta.ip, user_agent: meta.userAgent, device_id: device.id },
      });
      await tx.user.update({ where: { user_id: user.user_id }, data: { last_login_at: new Date(), failed_login_count: 0, failed_login_at: null } });
      await this.activity.log({ ...who, sessionId: s.id }, { category: 'auth', event_type: 'login_success', summary: 'Đăng nhập' }, tx);
      return s;
    });
    if (typeof session === 'string') {
      await this.activity.log(who, { category: 'auth', event_type: 'login_blocked', summary: 'Tài khoản đang đăng nhập ở thiết bị khác', detail: { reason: 'session_active_other_device', session_id: session, device_id: device.id } });
      throw new ApiError(409, 'SESSION_ACTIVE_OTHER_DEVICE', 'Tài khoản đang đăng nhập ở thiết bị khác. Vui lòng đăng xuất ở thiết bị đó hoặc liên hệ quản trị viên.');
    }
    clearFailures(limitKey);
    setDeviceCookie(res, deviceToken); // trước cookie phiên: client đọc cookie cuối vẫn là cookie phiên
    setSessionCookie(res, token, expires);
    return this.sessionDto(session.id);
  }

  // Đăng xuất: thu hồi phiên hiện tại (revoked_at) và xóa cookie, ghi nhật ký cùng giao dịch.
  async logout(ctx: AuthCtx, res: Response) {
    await this.db.$transaction(async (tx) => {
      await tx.userSession.update({ where: { id: ctx.sessionId }, data: { revoked_at: new Date(), revoke_reason: 'logout' } });
      await this.activity.log({ ...ctx, userId: ctx.userId }, { category: 'auth', event_type: 'logout', summary: 'Đăng xuất' }, tx);
    });
    clearSessionCookie(res);
  }

  // Đổi mật khẩu của chính mình: kiểm mật khẩu cũ (có giới hạn thử sai), mật khẩu mới đủ mạnh và khác cũ,
  // thu hồi các phiên khác, bỏ cờ must_change_password, ghi nhật ký.
  async changePassword(ctx: AuthCtx, dto: ChangePasswordDto) {
    const limitKey = `pw|${ctx.userId}`;
    assertNotLimited(limitKey);
    const user = await this.db.user.findUniqueOrThrow({ where: { user_id: ctx.userId } });

    if (!(await argon2.verify(user.password_hash, dto.current_password).catch(() => false))) {
      recordFailure(limitKey);
      throw badRequest('INVALID_CURRENT_PASSWORD', 'Mật khẩu hiện tại không đúng.');
    }
    const weak = passwordError(dto.new_password) ?? (dto.new_password === dto.current_password ? 'Mật khẩu mới phải khác mật khẩu hiện tại.' : null);
    if (weak) throw invalid('WEAK_PASSWORD', weak);

    const password_hash = await argon2.hash(dto.new_password);
    await this.db.$transaction(async (tx) => {
      await tx.user.update({ where: { user_id: ctx.userId }, data: { password_hash, must_change_password: false, password_changed_at: new Date() } });
      await revokeSessions(tx, ctx.userId, 'password_changed', ctx.sessionId);
      await this.activity.log(ctx, { category: 'auth', event_type: 'password_changed', summary: 'Đổi mật khẩu' }, tx);
    });
    clearFailures(limitKey);
    return this.sessionDto(ctx.sessionId);
  }
}

// Route /api/auth: login (công khai); session / logout / change-password chỉ cần đăng nhập (vẫn dùng được khi đang bị bắt đổi mật khẩu).
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @Post('login') @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.auth.login(dto, req, res);
  }

  @Authenticated() @Get('session')
  session(@Auth() ctx: AuthCtx) {
    return this.auth.sessionDto(ctx.sessionId);
  }

  @Authenticated() @Post('logout') @HttpCode(204)
  logout(@Auth() ctx: AuthCtx, @Res({ passthrough: true }) res: Response) {
    return this.auth.logout(ctx, res);
  }

  @Authenticated() @Post('change-password') @HttpCode(200)
  changePassword(@Auth() ctx: AuthCtx, @Body() dto: ChangePasswordDto) {
    return this.auth.changePassword(ctx, dto);
  }
}
