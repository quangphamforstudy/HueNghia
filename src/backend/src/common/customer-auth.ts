// Tài khoản khách (C35): phiên khách (cookie HttpOnly RIÊNG, khác phiên nhân viên), chính sách mật khẩu, captcha Turnstile, trạng thái tin Zalo của đơn.
// Dùng chung cho modules/customer.ts (đăng ký / đăng nhập / quản trị) và modules/online.ts (đơn gắn chủ đơn) — hai module không import chéo nhau.
import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import type { Db } from '../prisma.service';
import { ApiError, invalid } from './api-error';
import { newToken, readCookie } from './auth';

export const CUSTOMER_COOKIE = 'hn_customer';
const sessionMs = () => Number(process.env.CUSTOMER_SESSION_DAYS ?? 30) * 86_400_000;
const hashOf = (t: string) => createHash('sha256').update(t).digest('hex');
const cookieOpts = () => ({ httpOnly: true, sameSite: 'lax' as const, path: '/', secure: (process.env.COOKIE_SECURE ?? String(process.env.NODE_ENV === 'production')) === 'true' });

export interface CustomerCtx { accountId: bigint; customerId: bigint; phone: string; fullName: string | null }

/** Khách đang đăng nhập (cookie còn hạn, chưa thu hồi, tài khoản không bị khóa); không có → null. Phiên trượt: dùng sau hơn 1 giờ thì gia hạn lại (và làm mới cookie nếu có `res`). */
export async function readCustomer(db: Db, req: Request, res?: Response): Promise<CustomerCtx | null> {
  const token = readCookie(req, CUSTOMER_COOKIE);
  if (!token || token.length > 200) return null;
  const [r] = await db.$queryRaw<{ session_id: bigint; account_id: bigint; customer_id: bigint; phone: string; full_name: string | null; last_seen_at: Date }[]>`
    SELECT s.id AS session_id, a.id AS account_id, c.id AS customer_id, c.phone, c.full_name, s.last_seen_at
    FROM customer_sessions s JOIN customer_accounts a ON a.id = s.account_id JOIN customers c ON c.id = a.customer_id
    WHERE s.token_hash = ${hashOf(token)} AND s.revoked_at IS NULL AND s.expires_at > now() AND a.status = 'active'`;
  if (!r) return null;
  if (Date.now() - r.last_seen_at.getTime() > 3_600_000) {
    const expires = new Date(Date.now() + sessionMs());
    await db.$executeRaw`UPDATE customer_sessions SET last_seen_at = now(), expires_at = ${expires} WHERE id = ${r.session_id}`;
    res?.cookie(CUSTOMER_COOKIE, token, { ...cookieOpts(), expires });
  }
  return { accountId: r.account_id, customerId: r.customer_id, phone: r.phone, fullName: r.full_name };
}

/** API đặt vé online: chưa đăng nhập → 401 LOGIN_REQUIRED. */
export async function requireCustomer(db: Db, req: Request): Promise<CustomerCtx> {
  const c = await readCustomer(db, req);
  if (!c) throw new ApiError(401, 'LOGIN_REQUIRED', 'Vui lòng đăng nhập tài khoản khách hàng để đặt vé.');
  return c;
}

/** Mở phiên mới cho tài khoản và đặt cookie. */
export async function startCustomerSession(db: Db, res: Response, accountId: bigint, ip: string) {
  const token = newToken();
  const expires = new Date(Date.now() + sessionMs());
  await db.$executeRaw`INSERT INTO customer_sessions (account_id, token_hash, client_ip, expires_at) VALUES (${accountId}, ${hashOf(token)}, ${ip}::inet, ${expires})`;
  res.cookie(CUSTOMER_COOKIE, token, { ...cookieOpts(), expires });
}

export const clearCustomerCookie = (res: Response) => res.clearCookie(CUSTOMER_COOKIE, cookieOpts());

/** Thu hồi một phiên (đăng xuất) theo cookie. */
export async function revokeCurrentSession(db: Db, req: Request) {
  const token = readCookie(req, CUSTOMER_COOKIE);
  if (token && token.length <= 200) await db.$executeRaw`UPDATE customer_sessions SET revoked_at = now() WHERE token_hash = ${hashOf(token)} AND revoked_at IS NULL`;
}

/** Thu hồi mọi phiên của tài khoản (khóa, đặt lại mật khẩu, đổi SĐT). */
export const revokeAccountSessions = (db: Db, accountId: bigint) => db.$executeRaw`UPDATE customer_sessions SET revoked_at = now() WHERE account_id = ${accountId} AND revoked_at IS NULL`;

/** Mật khẩu tối thiểu 8 ký tự, có chữ và số (C35 cần xác nhận a: chính sách này là mặc định đề xuất). */
export function checkPassword(p: string) {
  if (p.length < 8 || p.length > 200 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) throw invalid('WEAK_PASSWORD', 'Mật khẩu tối thiểu 8 ký tự, gồm cả chữ và số.');
}

/** Cloudflare Turnstile: chưa cấu hình TURNSTILE_SECRET_KEY thì không kiểm được → bỏ qua. Thiếu / sai token → lỗi `status` CAPTCHA_REQUIRED. */
export async function checkTurnstile(token: string | null | undefined, ip: string, status: number, warn: (m: string) => void) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    warn('Cần captcha nhưng chưa cấu hình TURNSTILE_SECRET_KEY: bỏ qua.');
    return;
  }
  if (!token) throw new ApiError(status, 'CAPTCHA_REQUIRED', 'Vui lòng xác nhận bạn không phải người máy để tiếp tục.');
  let ok = false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000) });
    ok = ((await r.json()) as { success?: boolean }).success === true;
  } catch {
    ok = false;
  }
  if (!ok) throw new ApiError(status, 'CAPTCHA_REQUIRED', 'Xác nhận captcha không hợp lệ, vui lòng thử lại.');
}

export type ZaloStatus = 'none' | 'pending' | 'sent' | 'failed';
/** Trạng thái tin vé Zalo của đơn = tin `ticket` mới nhất (chưa có tin → none). */
export async function zaloStatusOf(db: Db, orderId: bigint): Promise<ZaloStatus> {
  const [z] = await db.$queryRaw<{ status: ZaloStatus }[]>`SELECT status FROM zalo_messages WHERE payment_order_id = ${orderId} AND kind = 'ticket' ORDER BY id DESC LIMIT 1`;
  return z?.status ?? 'none';
}
