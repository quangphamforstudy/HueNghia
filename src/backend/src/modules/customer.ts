// Tài khoản khách hàng (BACKEND_TODO C35) + gửi vé / OTP qua Zalo ZNS (C36).
// Khách: đăng ký bằng SĐT + OTP Zalo, đăng nhập SĐT + mật khẩu (cookie HttpOnly riêng `hn_customer`), quên mật khẩu bằng OTP, xem đơn của mình, gửi lại tin vé.
// Admin: khóa / mở khóa, buộc đặt lại mật khẩu, đổi SĐT, gửi lại tin vé của đơn (khóa manage_customer_accounts).
// ZNS: OTP gửi ngay; tin vé xếp hàng trong zalo_messages (online.ts ghi dòng khi đơn thành paid), job nền gửi + thử lại tối đa 3 lần. Lỗi gửi KHÔNG làm đơn thất bại.
// Chế độ thử: ZALO_ZNS_MODE=mock (không bao giờ chạy khi NODE_ENV=production) không gọi Zalo; ZALO_MOCK_OTP=123456 cố định mã OTP để test; ZALO_MOCK_FAIL_PHONES=09..,09.. giả lập số không có Zalo.
// ponytail: access token ZNS lấy thẳng từ biến môi trường (token OA hết hạn thì thay biến + khởi động lại); tự làm mới bằng refresh_token khi cần.
import { createHash, randomInt, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import { Body, Controller, Get, HttpCode, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import type { Request, Response } from 'express';
import { PrismaService } from '../prisma.service';
import { ActivityService } from '../common/activity';
import { ApiError, badRequest, conflict, forbidden, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, AnyStaff, Public, RequirePermission } from '../common/auth';
import { PHONE_RE, normalizePhone } from '../common/booking-rules';
import { checkPassword, checkTurnstile, clearCustomerCookie, readCustomer, revokeAccountSessions, revokeCurrentSession, startCustomerSession, zaloStatusOf, type CustomerCtx } from '../common/customer-auth';
import { IdPipe } from '../common/id.pipe';
import { clientIp } from '../common/online';
import { assertNotLimited, clearFailures, recordFailure } from '../common/rate-limit';
import { customerOf } from '../common/ticket-core';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const blank = (s: string | null | undefined) => (s ?? '').trim();
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const OTP_TTL_SEC = 300;
const OTP_MAX_ATTEMPTS = 5;
const OTP_PHONE_PER_DAY = 5; // mỗi tin ZNS tốn tiền: giới hạn mỗi SĐT / IP trong 24 giờ
const OTP_IP_PER_DAY = 20;
const CAPTCHA_PHONE_AFTER = 3; // từ ngưỡng này bắt buộc captcha
const CAPTCHA_IP_AFTER = 10;
const RESEND_ZALO_PER_HOUR = 3;
const ZNS_MAX_ATTEMPTS = 3;
const resendSec = () => Math.max(1, Number(process.env.CUSTOMER_OTP_RESEND_SEC) || 60); // CUSTOMER_OTP_RESEND_SEC: chỉ để test rút ngắn
const znsMock = () => process.env.ZALO_ZNS_MODE === 'mock' && process.env.NODE_ENV !== 'production';

class OtpBody {
  @IsString() @MaxLength(30) phone: string;
  @IsIn(['register', 'reset']) purpose: 'register' | 'reset';
  @IsOptional() @IsString() @MaxLength(4000) captcha_token?: string | null;
}
class RegisterBody {
  @IsString() @MaxLength(30) phone: string;
  @IsString() @Matches(/^\d{6}$/, { message: 'Mã xác thực gồm 6 chữ số.' }) otp: string;
  @IsString() @MaxLength(200) full_name: string;
  @IsString() @MaxLength(200) password: string;
  @IsBoolean() consent: boolean;
}
class LoginBody {
  @IsString() @MaxLength(30) phone: string;
  @IsString() @MaxLength(200) password: string;
}
class ResetBody {
  @IsString() @MaxLength(30) phone: string;
  @IsString() @Matches(/^\d{6}$/, { message: 'Mã xác thực gồm 6 chữ số.' }) otp: string;
  @IsString() @MaxLength(200) password: string;
}
class MeBody {
  @IsOptional() @IsString() @MaxLength(200) full_name?: string;
  @IsOptional() @IsString() @MaxLength(200) email?: string | null;
}
class OrdersQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
}
class LockBody {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}
class PhoneBody {
  @IsString() @MaxLength(30) phone: string;
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

type Zns = { ok: true } | { ok: false; code: string; text: string; permanent: boolean };

@Injectable()
export class CustomerService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Customer');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private dummyHash: string | null = null;
  private lastPurge = 0;
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  onModuleInit() {
    if (process.env.ZALO_JOBS_DISABLED === '1') return;
    this.timer = setInterval(() => void this.jobs(), Math.max(500, Number(process.env.ZALO_JOB_MS) || 15_000));
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- ZNS ----------

  /** Gửi một tin ZNS. Mã lỗi Zalo -118 / -108 / -119 = số không dùng Zalo / sai dạng / từ chối: không thử lại. */
  private async zns(kind: 'otp' | 'ticket', phone: string, data: Record<string, string>): Promise<Zns> {
    if (znsMock()) {
      if ((process.env.ZALO_MOCK_FAIL_PHONES ?? '').split(',').map((s) => s.trim()).includes(phone)) return { ok: false, code: '-118', text: 'Số điện thoại không dùng Zalo (giả lập)', permanent: true };
      this.log.log(`[ZNS mock] ${kind} → ${phone}`);
      return { ok: true };
    }
    const token = process.env.ZALO_ZNS_ACCESS_TOKEN;
    const template = kind === 'otp' ? process.env.ZALO_ZNS_TEMPLATE_OTP : process.env.ZALO_ZNS_TEMPLATE_TICKET;
    if (!token || !template) return { ok: false, code: 'NOT_CONFIGURED', text: 'Chưa cấu hình Zalo ZNS (ZALO_ZNS_ACCESS_TOKEN / ZALO_ZNS_TEMPLATE_*).', permanent: true };
    try {
      const r = await fetch(process.env.ZALO_ZNS_URL ?? 'https://business.openapi.zalo.me/message/template', {
        method: 'POST', headers: { 'Content-Type': 'application/json', access_token: token },
        body: JSON.stringify({ phone: `84${phone.slice(1)}`, template_id: template, template_data: data, tracking_id: randomUUID() }), signal: AbortSignal.timeout(10_000),
      });
      const j = (await r.json().catch(() => null)) as { error?: number; message?: string } | null;
      if (j?.error === 0) return { ok: true };
      const code = String(j?.error ?? r.status);
      return { ok: false, code, text: String(j?.message ?? `HTTP ${r.status}`).slice(0, 300), permanent: ['-118', '-108', '-119'].includes(code) };
    } catch (e) {
      return { ok: false, code: 'NETWORK', text: (e as Error).message.slice(0, 300), permanent: false };
    }
  }

  /** Dữ liệu cho mẫu tin vé (khóa phải khớp mẫu ZNS đã duyệt): order_code, ticket_nos, route, depart_time, seats, pickup, link. */
  private async ticketData(orderId: bigint): Promise<Record<string, string> | null> {
    const [o] = await this.db.$queryRaw<{ status: string; order_code: string; route: string; depart: string; pickup: string | null; ticket_nos: string | null; seats: string | null }[]>`
      SELECT o.status, o.order_code, COALESCE(r.label, tr.name) AS route, to_char(tr.departure_time, 'HH24:MI') || ' ' || to_char(tr.trip_date, 'DD/MM/YYYY') AS depart, ps.name AS pickup,
        (SELECT string_agg(t.ticket_no, ', ' ORDER BY t.id) FROM tickets t WHERE t.payment_order_id = o.id) AS ticket_nos,
        (SELECT string_agg(ts.seat_code, ', ' ORDER BY ts.id) FROM trip_seats ts JOIN tickets t ON t.id = ts.ticket_id WHERE t.payment_order_id = o.id) AS seats
      FROM payment_orders o JOIN trips tr ON tr.id = o.trip_id LEFT JOIN routes r ON r.id = tr.route_id LEFT JOIN stations ps ON ps.id = o.pickup_station_id WHERE o.id = ${orderId}`;
    if (!o || o.status !== 'paid') return null;
    const web = (process.env.PUBLIC_WEB_URL ?? '').replace(/\/+$/, '');
    return { order_code: o.order_code, ticket_nos: o.ticket_nos ?? '', route: o.route, depart_time: o.depart, seats: o.seats ?? '', pickup: o.pickup ?? '', link: `${web}/khach/thanh-toan/ket-qua?ma=${o.order_code}` };
  }

  /** Gửi các tin vé đến hạn (nhiều bản API cùng chạy: UPDATE ... SKIP LOCKED để mỗi tin chỉ một bản nhận). Trả số tin đã xử lý. */
  async drain(): Promise<number> {
    const due = await this.db.$queryRaw<{ id: bigint; phone: string; payment_order_id: bigint | null; attempts: number }[]>`
      UPDATE zalo_messages SET next_attempt_at = now() + interval '2 minutes'
      WHERE id IN (SELECT id FROM zalo_messages WHERE status = 'pending' AND kind = 'ticket' AND next_attempt_at <= now() ORDER BY id LIMIT 20 FOR UPDATE SKIP LOCKED)
      RETURNING id, phone, payment_order_id, attempts`;
    for (const m of due) {
      const data = m.payment_order_id == null ? null : await this.ticketData(m.payment_order_id);
      const r: Zns = data ? await this.zns('ticket', m.phone, data) : { ok: false, code: 'ORDER_NOT_PAID', text: 'Đơn không còn ở trạng thái đã thanh toán.', permanent: true };
      const attempts = m.attempts + 1;
      if (r.ok) await this.db.$executeRaw`UPDATE zalo_messages SET status = 'sent', attempts = ${attempts}, sent_at = now(), error_code = NULL, error_text = NULL WHERE id = ${m.id}`;
      else if (r.permanent || attempts >= ZNS_MAX_ATTEMPTS) await this.db.$executeRaw`UPDATE zalo_messages SET status = 'failed', attempts = ${attempts}, error_code = ${r.code}, error_text = ${r.text} WHERE id = ${m.id}`;
      else await this.db.$executeRaw`UPDATE zalo_messages SET attempts = ${attempts}, error_code = ${r.code}, error_text = ${r.text}, next_attempt_at = now() + make_interval(mins => ${attempts === 1 ? 1 : 5}) WHERE id = ${m.id}`;
    }
    return due.length;
  }

  private async jobs() {
    if (this.running) return;
    this.running = true;
    try {
      await this.drain();
      if (Date.now() - this.lastPurge > 3_600_000) {
        this.lastPurge = Date.now();
        await this.db.$executeRaw`DELETE FROM customer_otps WHERE created_at < now() - interval '2 days'`;
        await this.db.$executeRaw`DELETE FROM customer_sessions WHERE expires_at < now() - interval '30 days' OR revoked_at < now() - interval '30 days'`;
      }
    } catch (e) {
      this.log.warn(`Job Zalo lỗi: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  // ---------- OTP ----------

  private otpHash = (phone: string, purpose: string, code: string) => createHash('sha256').update(`${phone}|${purpose}|${code}|${process.env.OTP_PEPPER ?? ''}`).digest('hex');
  private phoneOf(raw: string) {
    const p = normalizePhone(raw);
    if (!PHONE_RE.test(p)) throw invalid('VALIDATION_ERROR', 'Số điện thoại không hợp lệ (9–11 số).');
    return p;
  }
  private accountByPhone(phone: string) {
    return this.db.$queryRaw<{ id: bigint; customer_id: bigint; password_hash: string | null; status: string; locked_reason: string | null }[]>`
      SELECT a.id, a.customer_id, a.password_hash, a.status, a.locked_reason FROM customer_accounts a JOIN customers c ON c.id = a.customer_id WHERE c.phone = ${phone}`.then((r) => r[0] ?? null);
  }

  async requestOtp(req: Request, b: OtpBody) {
    const phone = this.phoneOf(b.phone);
    const ip = clientIp(req);
    const reply = { resend_after_sec: resendSec(), expires_in_sec: OTP_TTL_SEC };
    const acc = await this.accountByPhone(phone);
    if (b.purpose === 'register' && acc) throw new ApiError(409, 'PHONE_REGISTERED', 'Số điện thoại này đã có tài khoản, vui lòng đăng nhập.');
    if (b.purpose === 'reset' && !acc) return reply; // luôn 200 như nhau: không lộ SĐT nào có tài khoản
    const [s] = await this.db.$queryRaw<{ last: Date | null; phone_n: number; ip_n: number }[]>`
      SELECT (SELECT max(created_at) FROM customer_otps WHERE phone = ${phone}) AS last,
             (SELECT count(*)::int FROM customer_otps WHERE phone = ${phone} AND created_at > now() - interval '24 hours') AS phone_n,
             (SELECT count(*)::int FROM customer_otps WHERE client_ip = ${ip}::inet AND created_at > now() - interval '24 hours') AS ip_n`;
    const wait = s.last ? Math.ceil(resendSec() - (Date.now() - s.last.getTime()) / 1000) : 0;
    if (wait > 0) throw new ApiError(429, 'RATE_LIMITED', `Vui lòng chờ ${wait} giây rồi gửi lại mã.`, { retry_after_sec: wait });
    if (s.phone_n >= OTP_PHONE_PER_DAY || s.ip_n >= OTP_IP_PER_DAY) throw new ApiError(429, 'RATE_LIMITED', 'Bạn đã yêu cầu mã xác thực quá nhiều lần, vui lòng thử lại sau.', { retry_after_sec: 3600 });
    if (s.phone_n >= CAPTCHA_PHONE_AFTER || s.ip_n >= CAPTCHA_IP_AFTER) await checkTurnstile(b.captcha_token, ip, 400, (m) => this.log.warn(m));
    const code = znsMock() && /^\d{6}$/.test(process.env.ZALO_MOCK_OTP ?? '') ? (process.env.ZALO_MOCK_OTP as string) : String(randomInt(0, 1_000_000)).padStart(6, '0');
    const [o] = await this.db.$queryRaw<{ id: bigint }[]>`
      INSERT INTO customer_otps (phone, purpose, code_hash, expires_at, client_ip) VALUES (${phone}, ${b.purpose}, ${this.otpHash(phone, b.purpose, code)}, ${new Date(Date.now() + OTP_TTL_SEC * 1000)}, ${ip}::inet) RETURNING id`;
    const r = await this.zns('otp', phone, { otp: code });
    await this.db.$executeRaw`INSERT INTO zalo_messages (kind, phone, status, attempts, error_code, error_text, sent_at) VALUES ('otp', ${phone}, ${r.ok ? 'sent' : 'failed'}, 1, ${r.ok ? null : r.code}, ${r.ok ? null : r.text}, ${r.ok ? new Date() : null})`;
    if (!r.ok) {
      await this.db.$executeRaw`UPDATE customer_otps SET consumed_at = now() WHERE id = ${o.id}`;
      throw invalid('ZALO_UNAVAILABLE', r.permanent && r.code !== 'NOT_CONFIGURED' ? 'Số điện thoại này không nhận được tin Zalo. Vui lòng dùng số có đăng ký Zalo.' : 'Hiện chưa gửi được mã xác thực qua Zalo, vui lòng thử lại sau.');
    }
    return reply;
  }

  /** Kiểm và tiêu thụ OTP mới nhất của (SĐT, mục đích). Sai quá 5 lần thì hủy mã. */
  private async verifyOtp(phone: string, purpose: 'register' | 'reset', code: string) {
    const bad = (left: number) => new ApiError(400, 'OTP_INVALID', left > 0 ? `Mã xác thực không đúng, còn ${left} lần thử.` : 'Mã xác thực không đúng hoặc đã bị hủy, vui lòng gửi lại mã.', { attempts_left: left });
    const [o] = await this.db.$queryRaw<{ id: bigint; code_hash: string; expired: boolean }[]>`
      SELECT id, code_hash, expires_at <= now() AS expired FROM customer_otps WHERE phone = ${phone} AND purpose = ${purpose} AND consumed_at IS NULL ORDER BY id DESC LIMIT 1`;
    if (!o) throw bad(0);
    if (o.expired) {
      await this.db.$executeRaw`UPDATE customer_otps SET consumed_at = now() WHERE id = ${o.id}`;
      throw new ApiError(410, 'OTP_EXPIRED', 'Mã xác thực đã hết hạn, vui lòng gửi lại mã.');
    }
    const [t] = await this.db.$queryRaw<{ attempts: number }[]>`UPDATE customer_otps SET attempts = attempts + 1 WHERE id = ${o.id} AND consumed_at IS NULL AND attempts < ${OTP_MAX_ATTEMPTS} RETURNING attempts`;
    if (!t) throw bad(0);
    if (this.otpHash(phone, purpose, code) === o.code_hash) {
      const used = await this.db.$executeRaw`UPDATE customer_otps SET consumed_at = now() WHERE id = ${o.id} AND consumed_at IS NULL`;
      if (used === 1) return;
      throw bad(0);
    }
    if (t.attempts >= OTP_MAX_ATTEMPTS) await this.db.$executeRaw`UPDATE customer_otps SET consumed_at = now() WHERE id = ${o.id}`;
    throw bad(Math.max(0, OTP_MAX_ATTEMPTS - t.attempts));
  }

  // ---------- tài khoản ----------

  private async profile(customerId: bigint) {
    const [r] = await this.db.$queryRaw<{ customer_id: bigint; customer_code: string; phone: string; full_name: string | null; email: string | null; phone_verified_at: Date }[]>`
      SELECT c.id AS customer_id, c.customer_code, c.phone, c.full_name, c.email, a.phone_verified_at FROM customers c JOIN customer_accounts a ON a.customer_id = c.id WHERE c.id = ${customerId}`;
    return { customer_id: Number(r.customer_id), customer_code: r.customer_code, phone: r.phone, full_name: r.full_name ?? '', email: r.email, phone_verified_at: iso(r.phone_verified_at) };
  }

  async register(req: Request, res: Response, b: RegisterBody) {
    const phone = this.phoneOf(b.phone);
    const name = blank(b.full_name);
    if (!name) throw invalid('VALIDATION_ERROR', 'Nhập họ tên.');
    checkPassword(b.password);
    if (b.consent !== true) throw invalid('CONSENT_REQUIRED', 'Bạn cần đồng ý cho nhà xe lưu và dùng số điện thoại để đăng ký tài khoản.');
    if (await this.accountByPhone(phone)) throw new ApiError(409, 'PHONE_REGISTERED', 'Số điện thoại này đã có tài khoản, vui lòng đăng nhập.');
    await this.verifyOtp(phone, 'register', b.otp);
    const hash = await argon2.hash(b.password);
    let made: { accountId: bigint; customerId: bigint };
    try {
      made = await this.db.$transaction(async (tx) => {
        const customerId = (await customerOf(tx, phone, name)) as bigint;
        const [a] = await tx.$queryRaw<{ id: bigint }[]>`
          INSERT INTO customer_accounts (customer_id, password_hash, phone_verified_at, consent_at, last_login_at) VALUES (${customerId}, ${hash}, now(), now(), now()) RETURNING id`;
        await this.activity.log({ ip: clientIp(req) }, { category: 'auth', event_type: 'register', entity: 'customer_account', entity_id: String(a.id), summary: `Khách ${phone} đăng ký tài khoản`, detail: { customer_id: Number(customerId) } }, tx);
        return { accountId: a.id, customerId };
      });
    } catch (e) {
      if (/P2002|P2010|23505|duplicate key|Unique constraint/i.test(String(e))) throw new ApiError(409, 'PHONE_REGISTERED', 'Số điện thoại này đã có tài khoản, vui lòng đăng nhập.');
      throw e;
    }
    await startCustomerSession(this.db, res, made.accountId, clientIp(req));
    return this.profile(made.customerId);
  }

  async login(req: Request, res: Response, b: LoginBody) {
    const phone = normalizePhone(b.phone);
    const ip = clientIp(req);
    const key = `custlogin|${ip}|${phone}`;
    try {
      assertNotLimited(key);
    } catch {
      throw new ApiError(429, 'RATE_LIMITED', 'Bạn đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút.', { retry_after_sec: 900 });
    }
    const a = PHONE_RE.test(phone) ? await this.accountByPhone(phone) : null;
    const hash = a?.password_hash ?? (this.dummyHash ??= await argon2.hash('khong-ton-tai-0')); // luôn băm một lần để thời gian trả lời như nhau
    const ok = (await argon2.verify(hash, b.password).catch(() => false)) && a?.password_hash != null;
    if (!a || !ok) {
      recordFailure(key);
      if (a) await this.db.$executeRaw`UPDATE customer_accounts SET failed_login_count = failed_login_count + 1 WHERE id = ${a.id}`;
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Số điện thoại hoặc mật khẩu không đúng.');
    }
    if (a.status === 'locked') throw new ApiError(403, 'ACCOUNT_LOCKED', `Tài khoản đang bị khóa${a.locked_reason ? `: ${a.locked_reason}` : ''}. Vui lòng liên hệ nhà xe.`, { reason: a.locked_reason });
    clearFailures(key);
    await this.db.$executeRaw`UPDATE customer_accounts SET failed_login_count = 0, last_login_at = now() WHERE id = ${a.id}`;
    await startCustomerSession(this.db, res, a.id, ip);
    return this.profile(a.customer_id);
  }

  async logout(req: Request, res: Response) {
    await revokeCurrentSession(this.db, req);
    clearCustomerCookie(res);
  }

  async me(req: Request, res: Response) {
    const c = await readCustomer(this.db, req, res);
    if (!c) throw new ApiError(401, 'UNAUTHENTICATED', 'Bạn chưa đăng nhập.');
    return this.profile(c.customerId);
  }

  async resetPassword(req: Request, res: Response, b: ResetBody) {
    const phone = this.phoneOf(b.phone);
    checkPassword(b.password);
    await this.verifyOtp(phone, 'reset', b.otp);
    const a = await this.accountByPhone(phone);
    if (!a) throw new ApiError(400, 'OTP_INVALID', 'Mã xác thực không đúng hoặc đã bị hủy, vui lòng gửi lại mã.', { attempts_left: 0 });
    if (a.status === 'locked') throw new ApiError(403, 'ACCOUNT_LOCKED', `Tài khoản đang bị khóa${a.locked_reason ? `: ${a.locked_reason}` : ''}. Vui lòng liên hệ nhà xe.`, { reason: a.locked_reason });
    const hash = await argon2.hash(b.password);
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE customer_accounts SET password_hash = ${hash}, password_changed_at = now(), failed_login_count = 0, last_login_at = now(), updated_at = now() WHERE id = ${a.id}`;
      await revokeAccountSessions(tx, a.id);
      await this.activity.log({ ip: clientIp(req) }, { category: 'auth', event_type: 'reset_password', entity: 'customer_account', entity_id: String(a.id), summary: `Khách ${phone} đặt lại mật khẩu` }, tx);
    });
    await startCustomerSession(this.db, res, a.id, clientIp(req));
    return this.profile(a.customer_id);
  }

  async patchMe(c: CustomerCtx, b: MeBody) {
    const name = b.full_name === undefined ? undefined : blank(b.full_name);
    if (name === '') throw invalid('VALIDATION_ERROR', 'Họ tên không được để trống.');
    const email = b.email === undefined ? undefined : blank(b.email) || null;
    if (email && !EMAIL_RE.test(email)) throw invalid('VALIDATION_ERROR', 'Email không hợp lệ.');
    if (name !== undefined) await this.db.$executeRaw`UPDATE customers SET full_name = ${name} WHERE id = ${c.customerId}`;
    if (email !== undefined) await this.db.$executeRaw`UPDATE customers SET email = ${email} WHERE id = ${c.customerId}`;
    return this.profile(c.customerId);
  }

  // ---------- đơn của khách + gửi lại Zalo ----------

  async myOrders(c: CustomerCtx, q: OrdersQuery, res: Response) {
    const [{ n }] = await this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM payment_orders WHERE customer_id = ${c.customerId}`;
    const rows = await this.db.$queryRaw<{
      order_code: string; status: string; total_amount_vnd: bigint; created_at: Date; hold_expires_at: Date | null; route_label: string; depart_date: string; depart_time: string; ticket_nos: string[] | null; seat_codes: string[] | null; zalo_status: string | null;
    }[]>`
      SELECT o.order_code, o.status, o.total_amount_vnd, o.created_at, COALESCE(r.label, tr.name) AS route_label, to_char(tr.trip_date, 'YYYY-MM-DD') AS depart_date, to_char(tr.departure_time, 'HH24:MI') AS depart_time,
        (SELECT min(t.hold_expires_at) FROM tickets t WHERE t.payment_order_id = o.id AND t.status = 'hold') AS hold_expires_at,
        (SELECT array_agg(t.ticket_no ORDER BY t.id) FROM tickets t WHERE t.payment_order_id = o.id) AS ticket_nos,
        (SELECT array_agg(u.s ORDER BY t.id, u.ord) FROM tickets t, LATERAL unnest(string_to_array(COALESCE(
            NULLIF((SELECT string_agg(ts.seat_code, ',' ORDER BY ts.id) FROM trip_seats ts WHERE ts.ticket_id = t.id), ''),
            (SELECT h.seat_codes FROM ticket_history h WHERE h.ticket_id = t.id AND h.seat_count > 0 ORDER BY h.version_no DESC LIMIT 1), ''), ',')) WITH ORDINALITY AS u(s, ord)
          WHERE t.payment_order_id = o.id AND u.s <> '') AS seat_codes,
        (SELECT z.status FROM zalo_messages z WHERE z.payment_order_id = o.id AND z.kind = 'ticket' ORDER BY z.id DESC LIMIT 1) AS zalo_status
      FROM payment_orders o JOIN trips tr ON tr.id = o.trip_id LEFT JOIN routes r ON r.id = tr.route_id
      WHERE o.customer_id = ${c.customerId} ORDER BY o.id DESC LIMIT ${q.limit ?? 20} OFFSET ${q.offset ?? 0}`;
    res.setHeader('X-Total-Count', String(n));
    return rows.map((r) => ({
      order_code: r.order_code, status: r.status, total_amount_vnd: Number(r.total_amount_vnd), created_at: iso(r.created_at), hold_expires_at: iso(r.hold_expires_at),
      trip: { route_label: r.route_label, depart_date: r.depart_date, depart_time: r.depart_time }, ticket_nos: r.ticket_nos ?? [], seat_codes: r.seat_codes ?? [], zalo_status: r.zalo_status ?? 'none',
    }));
  }

  /** Xếp lại tin vé (đơn đã trả). Tối đa 3 lần gửi lại mỗi giờ mỗi đơn. */
  private async enqueueTicket(orderId: bigint, phone: string) {
    const [{ n }] = await this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM zalo_messages WHERE payment_order_id = ${orderId} AND kind = 'ticket' AND resend AND created_at > now() - interval '1 hour'`;
    if (n >= RESEND_ZALO_PER_HOUR) throw new ApiError(429, 'RATE_LIMITED', 'Bạn đã gửi lại quá 3 lần trong một giờ, vui lòng thử lại sau.', { retry_after_sec: 3600 });
    await this.db.$executeRaw`INSERT INTO zalo_messages (kind, phone, payment_order_id, resend) VALUES ('ticket', ${phone}, ${orderId}, TRUE)`;
    void this.drain().catch((e: Error) => this.log.warn(`Gửi Zalo lỗi: ${e.message}`));
    return { zalo_status: await zaloStatusOf(this.db, orderId) };
  }

  async resendMine(c: CustomerCtx, code: string) {
    const [o] = await this.db.$queryRaw<{ id: bigint; status: string; contact_phone: string }[]>`SELECT id, status, contact_phone FROM payment_orders WHERE order_code = ${blank(code).toUpperCase()} AND customer_id = ${c.customerId}`;
    if (!o) throw notFound('Không tìm thấy đơn của bạn.');
    if (o.status !== 'paid') throw conflict('ORDER_NOT_PAID', 'Chỉ gửi lại vé cho đơn đã thanh toán.');
    return this.enqueueTicket(o.id, o.contact_phone);
  }

  async resendAdmin(ctx: AuthCtx, orderId: number) {
    if (!ctx.isAdmin && !(ctx.permissions.includes('view_online_orders') && ctx.permissions.includes('manage_customer_accounts'))) throw forbidden();
    const [o] = await this.db.$queryRaw<{ id: bigint; order_code: string; status: string; contact_phone: string }[]>`SELECT id, order_code, status, contact_phone FROM payment_orders WHERE id = ${BigInt(orderId)}`;
    if (!o) throw notFound('Không tìm thấy đơn.');
    if (o.status !== 'paid') throw conflict('ORDER_NOT_PAID', 'Chỉ gửi lại vé cho đơn đã thanh toán.');
    const r = await this.enqueueTicket(o.id, o.contact_phone);
    await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'payment_order', entity_id: String(o.id), summary: `Gửi lại tin vé Zalo cho đơn ${o.order_code}` });
    return r;
  }

  // ---------- quản trị tài khoản khách ----------

  private async accountOf(customerId: number) {
    const [a] = await this.db.$queryRaw<{ id: bigint; status: string; phone: string }[]>`SELECT a.id, a.status, c.phone FROM customer_accounts a JOIN customers c ON c.id = a.customer_id WHERE a.customer_id = ${BigInt(customerId)}`;
    if (!a) throw notFound('Khách này chưa có tài khoản đăng nhập.');
    return a;
  }

  async lock(ctx: AuthCtx, customerId: number, b: LockBody) {
    const reason = blank(b.reason);
    if (!reason) throw badRequest('REASON_REQUIRED', 'Nhập lý do khóa tài khoản.');
    const a = await this.accountOf(customerId);
    if (a.status === 'locked') throw conflict('ALREADY_LOCKED', 'Tài khoản đã bị khóa.');
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE customer_accounts SET status = 'locked', locked_reason = ${reason}, locked_at = now(), updated_at = now() WHERE id = ${a.id}`;
      await revokeAccountSessions(tx, a.id);
      await this.activity.log(ctx, { category: 'admin', event_type: 'lock', entity: 'customer_account', entity_id: String(a.id), summary: `Khóa tài khoản khách ${a.phone}: ${reason}`, detail: { customer_id: customerId, reason } }, tx);
    });
  }

  async unlock(ctx: AuthCtx, customerId: number) {
    const a = await this.accountOf(customerId);
    if (a.status !== 'locked') throw conflict('NOT_LOCKED', 'Tài khoản không bị khóa.');
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE customer_accounts SET status = 'active', locked_reason = NULL, locked_at = NULL, failed_login_count = 0, updated_at = now() WHERE id = ${a.id}`;
      await this.activity.log(ctx, { category: 'admin', event_type: 'unlock', entity: 'customer_account', entity_id: String(a.id), summary: `Mở khóa tài khoản khách ${a.phone}`, detail: { customer_id: customerId } }, tx);
    });
  }

  /** Thu hồi phiên + vô hiệu mật khẩu hiện tại; khách dùng "Quên mật khẩu" (OTP Zalo). Không trả mật khẩu tạm cho nhân viên. */
  async forceReset(ctx: AuthCtx, customerId: number) {
    const a = await this.accountOf(customerId);
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE customer_accounts SET password_hash = NULL, updated_at = now() WHERE id = ${a.id}`;
      await revokeAccountSessions(tx, a.id);
      await this.activity.log(ctx, { category: 'admin', event_type: 'reset_password', entity: 'customer_account', entity_id: String(a.id), summary: `Buộc khách ${a.phone} đặt lại mật khẩu`, detail: { customer_id: customerId } }, tx);
    });
  }

  async changePhone(ctx: AuthCtx, customerId: number, b: PhoneBody) {
    const reason = blank(b.reason);
    if (!reason) throw badRequest('REASON_REQUIRED', 'Nhập lý do đổi số điện thoại.');
    const phone = this.phoneOf(b.phone);
    const [c] = await this.db.$queryRaw<{ phone: string }[]>`SELECT phone FROM customers WHERE id = ${BigInt(customerId)}`;
    if (!c) throw notFound('Không tìm thấy khách hàng.');
    if (c.phone === phone) return;
    try {
      await this.db.$transaction(async (tx) => {
        await tx.$executeRaw`UPDATE customers SET phone = ${phone} WHERE id = ${BigInt(customerId)}`;
        const [a] = await tx.$queryRaw<{ id: bigint }[]>`SELECT id FROM customer_accounts WHERE customer_id = ${BigInt(customerId)}`;
        if (a) await revokeAccountSessions(tx, a.id);
        await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'customer', entity_id: String(customerId), summary: `Đổi SĐT khách ${c.phone} → ${phone}: ${reason}`, detail: { from: c.phone, to: phone, reason } }, tx);
      });
    } catch (e) {
      if (/P2002|P2010|23505|duplicate key|Unique constraint/i.test(String(e))) throw conflict('PHONE_IN_USE', 'Số điện thoại mới đã thuộc về một khách khác.');
      throw e;
    }
  }
}

@Controller('customer')
export class CustomerAuthController {
  constructor(private readonly s: CustomerService, private readonly db: PrismaService) {}

  @Public() @Post('auth/otp') @HttpCode(200)
  otp(@Req() req: Request, @Body() b: OtpBody) { return this.s.requestOtp(req, b); }
  @Public() @Post('auth/register') @HttpCode(201)
  register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() b: RegisterBody) { return this.s.register(req, res, b); }
  @Public() @Post('auth/login') @HttpCode(200)
  login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() b: LoginBody) { return this.s.login(req, res, b); }
  @Public() @Post('auth/logout') @HttpCode(204)
  logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.s.logout(req, res); }
  @Public() @Post('auth/reset-password') @HttpCode(200)
  reset(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() b: ResetBody) { return this.s.resetPassword(req, res, b); }

  @Public() @Get('me')
  me(@Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.s.me(req, res); }
  @Public() @Patch('me')
  async patchMe(@Req() req: Request, @Body() b: MeBody) { return this.s.patchMe(await this.who(req), b); }

  @Public() @Get('orders')
  async orders(@Req() req: Request, @Query() q: OrdersQuery, @Res({ passthrough: true }) res: Response) { return this.s.myOrders(await this.who(req), q, res); }
  @Public() @Post('orders/:code/resend-zalo') @HttpCode(200)
  async resend(@Req() req: Request, @Param('code') code: string) { return this.s.resendMine(await this.who(req), code); }

  private async who(req: Request) {
    const c = await readCustomer(this.db, req);
    if (!c) throw new ApiError(401, 'UNAUTHENTICATED', 'Bạn chưa đăng nhập.');
    return c;
  }
}

const id = () => new IdPipe(Number.MAX_SAFE_INTEGER);

@Controller('admin')
export class CustomerAdminController {
  constructor(private readonly s: CustomerService) {}

  @RequirePermission('manage_customer_accounts') @Post('customers/:id/account/lock') @HttpCode(204)
  lock(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: LockBody) { return this.s.lock(ctx, i, b); }
  @RequirePermission('manage_customer_accounts') @Post('customers/:id/account/unlock') @HttpCode(204)
  unlock(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.unlock(ctx, i); }
  @RequirePermission('manage_customer_accounts') @Post('customers/:id/account/force-reset') @HttpCode(204)
  forceReset(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.forceReset(ctx, i); }
  @RequirePermission('manage_customer_accounts') @Put('customers/:id/phone') @HttpCode(204)
  phone(@Auth() ctx: AuthCtx, @Param('id', id()) i: number, @Body() b: PhoneBody) { return this.s.changePhone(ctx, i, b); }

  // Cần CẢ HAI khóa view_online_orders + manage_customer_accounts (kiểm trong service; admin gốc có cả hai).
  @AnyStaff() @Post('online-orders/:id/resend-zalo') @HttpCode(200)
  resend(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.s.resendAdmin(ctx, i); }
}
