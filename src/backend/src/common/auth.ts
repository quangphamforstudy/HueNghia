import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { PrismaService } from '../prisma.service';
import { ApiError, forbidden } from './api-error';

export const COOKIE_NAME = 'hn_session';
export const sessionTtlMs = () => Number(process.env.SESSION_TTL_HOURS ?? 12) * 3_600_000;
/** Không thao tác quá ngần này thì phiên coi như kết thúc (ERD idle_timeout_minutes = 60) — để phiên bỏ quên không chặn thiết bị khác mãi. */
export const idleTimeoutMs = () => Number(process.env.IDLE_TIMEOUT_MINUTES ?? 30) * 60_000;

/**
 * Request NỀN do trang tự gửi (tải lại sơ đồ ghế / danh sách phơi mỗi 3–30 giây, chuông thông báo, gia hạn giữ ghế, luồng SSE): KHÔNG tính là người dùng thao tác,
 * nếu không tab bỏ quên vẫn tự gia hạn phiên mãi và "không thao tác thì đăng xuất" không bao giờ xảy ra.
 */
export function isBackgroundPoll(method: string, url: string): boolean {
  const path = url.split('?')[0].replace(/\/+$/, '');
  if (method === 'GET') return /^\/api\/(booking\/trips(\/\d+\/seat-map)?|events|trips\/\d+\/events|transship\/notices)$/.test(path);
  return method === 'POST' && /^\/api\/booking\/trips\/\d+\/holds$/.test(path);
}

const PUBLIC = 'public';
const AUTHENTICATED = 'authenticated';
const PERMS = 'perms';
const STAFF = 'staff';

/** Không cần đăng nhập (chỉ /auth/login). */
export const Public = () => SetMetadata(PUBLIC, true);
/** Chỉ cần đăng nhập — dùng cho API tự phục vụ của chính người dùng (kể cả khi đang bị bắt đổi mật khẩu). */
export const Authenticated = () => SetMetadata(AUTHENTICATED, true);
/**
 * Chỉ cần đăng nhập và đã đổi mật khẩu; quyền cụ thể do SERVICE kiểm (Đặt vé: khóa book/sell... chỉ bắt buộc khi cài đặt
 * ticket_permission_enforced bật, ERD_DatVe B16/B26). Khác @Authenticated: vẫn chặn tài khoản đang bị bắt đổi mật khẩu.
 */
export const AnyStaff = () => SetMetadata(STAFF, true);
/** Cần MỘT TRONG các quyền liệt kê. Handler không gắn decorator nào ở trên → từ chối (403). */
export const RequirePermission = (...keys: string[]) => SetMetadata(PERMS, keys);
/** Quyền phơi xe: màn Phơi xe đọc tuyến / trạm / xe / nhân sự lái để lập chuyến, nên người có quyền phơi được đọc (không được ghi) các danh mục đó. */
export const TRIP_SCREEN = ['create_trip', 'edit_trip', 'delete_trip', 'print_trip', 'assign_depart_reopen', 'manage_trip_templates'] as const;

export interface AuthCtx {
  userId: string;
  username: string;
  sessionId: string;
  ip: string | null;
  userAgent: string | null;
  /** Người thao tác là admin gốc (users.is_root): mọi quyền, không có hồ sơ nhân viên. */
  isAdmin: boolean;
  /** Hồ sơ nhân viên của người thao tác (null với admin gốc). */
  employeeId: number | null;
  /** Quyền hiệu lực của người thao tác (quyền của LOẠI nhân viên; admin gốc: mọi quyền). */
  permissions: string[];
}

/** Tham số `@Auth()` → người đang đăng nhập + phiên hiện tại. */
export const Auth = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthCtx => ctx.switchToHttp().getRequest().auth);

export const requestMeta = (req: Request) => ({
  ip: req.ip?.replace(/^::ffff:/, '') ?? null, // IPv4 qua socket IPv6 hiện dạng ::ffff:1.2.3.4
  userAgent: req.headers['user-agent']?.slice(0, 500) ?? null,
});

export const hashToken = (token: string) => createHash('sha256').update(token).digest();
export const newToken = () => randomBytes(32).toString('base64url');

const cookieOptions = () => ({
  httpOnly: true,
  secure: (process.env.COOKIE_SECURE ?? String(process.env.NODE_ENV === 'production')) === 'true',
  sameSite: 'lax' as const,
  path: '/',
});
export const setSessionCookie = (res: Response, token: string, expires: Date) => res.cookie(COOKIE_NAME, token, { ...cookieOptions(), expires });
export const DEVICE_COOKIE = 'hn_device';
/** Cookie thiết bị sống lâu (2 năm), đặt TRƯỚC cookie phiên để client chỉ đọc cookie cuối vẫn thấy cookie phiên. */
export const setDeviceCookie = (res: Response, token: string) => res.cookie(DEVICE_COOKIE, token, { ...cookieOptions(), maxAge: 2 * 365 * 86_400_000 });
export const clearSessionCookie = (res: Response) => res.clearCookie(COOKIE_NAME, cookieOptions());

// Đọc cookie `name` từ header Cookie (không dùng cookie-parser).
export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** Quan hệ cần nạp cùng user để tính quyền và trạng thái đăng nhập (dùng chung guard / đăng nhập / phiên). */
export const USER_ACCESS_INCLUDE = { employee: { include: { status: true, type: { include: { permissions: true } } } } } as const;

export interface UserAccess {
  is_root: boolean;
  is_active: boolean;
  employee: { status: { locks_account: boolean }; type: { permissions: { permission_key: string }[] } } | null;
}

/**
 * Quyền hiệu lực = (admin gốc: toàn bộ danh mục) | (quyền của LOẠI nhân viên hiện tại). Không có quyền riêng từng người.
 * Tính lúc dùng, không chụp bản sao: sửa quyền của loại là đổi ngay cho mọi nhân viên thuộc loại.
 */
export async function effectivePermissions(db: PrismaService, user: UserAccess): Promise<string[]> {
  if (user.is_root) return (await db.permission.findMany({ orderBy: [{ group_key: 'asc' }, { sort_order: 'asc' }] })).map((p) => p.key);
  return user.employee?.type.permissions.map((p) => p.permission_key) ?? [];
}

/** Lý do tài khoản không đăng nhập / dùng phiên được (khóa thủ công, trạng thái nhân viên khóa), hoặc null. Admin gốc không xét trạng thái nhân viên. */
export function accountBlockReason(user: UserAccess): string | null {
  if (!user.is_active) return 'Tài khoản đã bị khóa, vui lòng liên hệ quản trị viên.';
  if (!user.is_root && (!user.employee || user.employee.status.locks_account)) return 'Nhân viên đang ở trạng thái không được đăng nhập, vui lòng liên hệ nhân sự.';
  return null;
}

const unauthenticated = () => new ApiError(401, 'UNAUTHENTICATED', 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');

// Guard toàn cục: mọi route phải đăng nhập (trừ @Public), kiểm phiên chưa hết hạn / chưa thu hồi, tài khoản chưa khóa, bắt đổi mật khẩu nếu cần, và có ít nhất một quyền trong @RequirePermission.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly db: PrismaService) {}

  // Quyết định cho request đi tiếp hay không; gắn AuthCtx (người dùng, phiên, quyền hiệu lực) vào request.
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { auth?: AuthCtx }>();
    const token = readCookie(req, COOKIE_NAME);
    if (!token) throw unauthenticated();

    const now = new Date();
    const session = await this.db.userSession.findUnique({
      where: { token_hash: hashToken(token) },
      include: { user: { include: USER_ACCESS_INCLUDE } },
    });
    // Mỗi lần dùng phiên kiểm lại: chưa thu hồi, chưa hết hạn, tài khoản chưa khóa, trạng thái nhân viên không khóa.
    if (!session || session.revoked_at || session.expires_at <= now || session.last_seen_at.getTime() + idleTimeoutMs() <= now.getTime() || accountBlockReason(session.user)) throw unauthenticated();

    // Ghi last_seen_at tối đa 1 lần/phút để không ghi DB ở mỗi request; request nền của trang (isBackgroundPoll) không làm mới.
    if (now.getTime() - session.last_seen_at.getTime() > 60_000 && !isBackgroundPoll(req.method, req.originalUrl)) {
      this.db.userSession.update({ where: { id: session.id }, data: { last_seen_at: now } }).catch(() => undefined);
    }
    const have = await effectivePermissions(this.db, session.user);
    req.auth = {
      userId: session.user_id, username: session.user.username, sessionId: session.id, ...requestMeta(req),
      isAdmin: session.user.is_root, employeeId: session.user.employee_id == null ? null : Number(session.user.employee_id), permissions: have,
    };

    if (this.reflector.getAllAndOverride<boolean>(AUTHENTICATED, targets)) return true;
    if (session.user.must_change_password) throw new ApiError(403, 'PASSWORD_CHANGE_REQUIRED', 'Bạn cần đổi mật khẩu trước khi tiếp tục.');

    if (this.reflector.getAllAndOverride<boolean>(STAFF, targets)) return true;

    const required = this.reflector.getAllAndOverride<string[] | undefined>(PERMS, targets);
    if (!required?.length) throw forbidden();
    if (!required.some((k) => have.includes(k))) throw forbidden();
    return true;
  }
}
