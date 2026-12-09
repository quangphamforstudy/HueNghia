// Đặt vé + thanh toán ONLINE qua VNPAY (BACKEND_TODO C32, Plan/ERD_ThanhToanOnline R1..R21): chọn tạm ghế theo chặng, đơn thanh toán (giữ chỗ cứng 15 phút),
// bắt đầu thanh toán, IPN / return / QueryDr / hoàn tiền ngoại lệ, hết hạn nhả ghế, tra đơn, trang đơn cho nhân viên.
// Mọi ghi là MỘT giao dịch DB; khóa theo thứ tự: đơn → giao dịch → vé → ghế (id tăng dần) để IPN, job và khách bấm cùng lúc không khóa chéo.
// Vé online chỉ có hai kết quả: sold (trả đủ trong hạn) hoặc cancelled (hết hạn / hủy / phơi đóng). Không cọc, không trả thiếu (R21).
// ponytail: bộ đếm thử sai của tra cứu nằm trong bộ nhớ tiến trình (common/rate-limit.ts); chạy nhiều bản API thì giới hạn nhân theo số bản.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Body, Controller, Delete, Get, HttpCode, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import type { Request, Response } from 'express';
import { Db, PrismaService } from '../prisma.service';
import { ActivityService } from '../common/activity';
import { ApiError, conflict, invalid, notFound } from '../common/api-error';
import { Public, RequirePermission } from '../common/auth';
import { PHONE_RE, departAt, normalizePhone, segOf, segOverlap, ticketNoOf } from '../common/booking-rules';
import { assertSegment, clientIp, ensureGuest, loadOnlineSettings, maskPhone, newOrderCode, publicSeats, readGuest, requireGuest, seatEvents, seatPrice, stationFare, stopsOf, systemActor, systemUser, type Guest, type OnlineSettings } from '../common/online';
import { readCustomer, requireCustomer, zaloStatusOf, type CustomerCtx } from '../common/customer-auth';
import { assertNotLimited, recordFailure } from '../common/rate-limit';
import { customerOf, snapshotTicket } from '../common/ticket-core';
import { buildPayUrl, buildQueryBody, buildRefundBody, isPaid, verifyApiResponse, verifyQuery, type Params } from '../common/vnpay';
import * as qr from '../common/vnpayqr';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const blank = (s: string | null | undefined) => (s ?? '').trim();
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const HHMM = (d: Date) => d.toISOString().slice(11, 16);
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const JOB_EVERY_MS = 60_000;
const CAPTCHA_PASS_MS = 30 * 60_000;
const num = (v: bigint | number | null | undefined) => (v == null ? null : Number(v));

function idParam(v: string | undefined, label: string): bigint {
  if (!v || !/^\d{1,15}$/.test(v) || Number(v) < 1) throw invalid('VALIDATION_ERROR', `${label} không hợp lệ.`);
  return BigInt(v);
}

class PickBody {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(20, { each: true }) seat_codes: string[];
  @IsInt() @Min(1) @Max(MAX_ID) pickup_station_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) dropoff_station_id: number;
}
class UnpickBody {
  @IsOptional() @IsArray() @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(20, { each: true }) seat_codes?: string[];
}
class OrderBody {
  @IsInt() @Min(1) @Max(MAX_ID) trip_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(20, { each: true }) seat_codes: string[];
  @IsInt() @Min(1) @Max(MAX_ID) pickup_station_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) dropoff_station_id: number;
  /** Điểm trung chuyển = ĐIỂM DỪNG (stop_stations) của trạm đón / trả đã chọn. `*_station_id` là tên cũ, vẫn nhận và hiểu là id điểm dừng. */
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_pickup_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_dropoff_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_pickup_station_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_dropoff_station_id?: number | null;
  /** C34: tên gọn `pickup_stop_id` / `dropoff_stop_id` = cùng điểm dừng như `shuttle_*_stop_id`. */
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) pickup_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) dropoff_stop_id?: number | null;
  @IsString() @MaxLength(200) contact_name: string;
  /** C35: SĐT liên hệ luôn là SĐT của tài khoản đang đăng nhập; gửi lên thì phải trùng (khác → 422), bỏ trống được. */
  @IsOptional() @IsString() @MaxLength(30) contact_phone?: string;
  @IsOptional() @IsString() @MaxLength(200) contact_email?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  @IsString() @MinLength(8) @MaxLength(100) @Matches(/^[A-Za-z0-9_-]+$/, { message: 'idempotency_key chỉ gồm chữ, số, gạch.' }) idempotency_key: string;
  @IsOptional() @IsString() @MaxLength(4000) captcha_token?: string | null;
}
/** Hợp đồng đặt vé của frontend hiện tại (storefrontApi.createBooking): một lần gọi, trả vé đang giữ chỗ. Bên trong vẫn là đơn thanh toán (giữ 15 phút). */
class BookingBody {
  @IsInt() @Min(1) @Max(MAX_ID) trip_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(20, { each: true }) seat_codes: string[];
  @IsInt() @Min(1) @Max(MAX_ID) pickup_station_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) dropoff_station_id: number;
  /** Điểm trung chuyển = ĐIỂM DỪNG (stop_stations) của trạm đón / trả đã chọn. `*_station_id` là tên cũ, vẫn nhận và hiểu là id điểm dừng. */
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_pickup_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_dropoff_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_pickup_station_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) shuttle_dropoff_station_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) pickup_stop_id?: number | null;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_ID) dropoff_stop_id?: number | null;
  @IsString() @MaxLength(200) passenger_name: string;
  /** C35: luôn dùng SĐT của tài khoản đăng nhập; gửi lên thì phải trùng (khác → 422). */
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(200) email?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
  @IsOptional() @IsString() @MaxLength(4000) captcha_token?: string | null;
}
class AdminOrdersQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
  @IsOptional() @IsString() @MaxLength(30) status?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
}

type QrCfg = { appId: string; merchantName: string; merchantType: string; masterMerCode: string; terminalId: string; createPath: string; checkPath: string; refundPath: string; createSecret: string; checkSecret: string; refundSecret: string; notifySecret: string; notifyIps: string[] };
type Provider = { kind: 'redirect' | 'qr'; qr?: QrCfg; id: number; env: string; base: string; payPath: string; apiPath: string; tmn: string; secret: string; version: string; locale: string; orderType: string; returnUrl: string; timeoutMs: number; minAmount: number | null; maxAmount: number | null };
type Fields = { paidAt?: Date | null; txnRef: string; amountVnd: number; paid: boolean; userCancelled: boolean; transNo: string | null; channel: string | null; code: string; message: string; tmn: string | null };
type OrderRow = { id: bigint; order_code: string; guest_session_id: bigint; customer_id: bigint | null; trip_id: bigint; contact_phone: string; contact_name: string; contact_email: string | null; status: string; total_amount_vnd: bigint; client_ip: string; paid_at: Date | null; created_at: Date };
const ORDER_COLS = 'id, order_code, guest_session_id, customer_id, trip_id, contact_phone, contact_name, contact_email, status, total_amount_vnd, client_ip::text AS client_ip, paid_at, created_at';
/** Người gọi: khách đã đăng nhập và / hoặc phiên khách ẩn danh. Đơn có chủ (customer_id) chỉ chủ tài khoản được thao tác; đơn cũ (không chủ) vẫn theo phiên khách. */
type Who = { guestId: bigint | null; customerId: bigint | null; ip: string };
const owns = (o: OrderRow, w: Who) => (o.customer_id != null ? w.customerId === o.customer_id : w.guestId != null && w.guestId === o.guest_session_id);

@Injectable()
export class OnlineService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Online');
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastPurge = 0;
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  onModuleInit() {
    if (process.env.ONLINE_JOBS_DISABLED === '1') return;
    this.timer = setInterval(() => void this.jobs(), Math.max(1000, Number(process.env.ONLINE_JOB_MS) || JOB_EVERY_MS)); // ONLINE_JOB_MS: chỉ để test rút ngắn chu kỳ
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- cổng thanh toán ----------

  /** Cổng đang bật của môi trường hiện tại (ONLINE_PAYMENT_ENV, mặc định sandbox; production khi NODE_ENV=production). Khóa bí mật lấy từ biến môi trường `${secret_ref}_HASH_SECRET` (R17). */
  private async provider(): Promise<Provider> {
    const env = process.env.ONLINE_PAYMENT_ENV ?? (process.env.NODE_ENV === 'production' ? 'production' : 'sandbox');
    // ONLINE_PAYMENT_PROVIDER=VNPAY_QR: thanh toán bằng QR của MMS (khách quét QR bằng app ngân hàng); mặc định VNPAY (chuyển sang cổng VNPAY).
    if ((process.env.ONLINE_PAYMENT_PROVIDER ?? '').toUpperCase() === 'VNPAY_QR') return this.qrProvider(env);
    const p = await this.db.paymentProvider.findFirst({ where: { code: 'VNPAY', environment: env, is_active: true } });
    const secret = p ? process.env[`${p.secret_ref}_HASH_SECRET`] : undefined;
    const tmn = p ? (p.merchant_code ?? process.env[`${p.secret_ref}_TMN_CODE`]) : undefined;
    if (!p || !secret || !tmn) throw new ApiError(503, 'UNAVAILABLE', 'Cổng thanh toán chưa được cấu hình, vui lòng thử lại sau.');
    const cfg = (p.config ?? {}) as Record<string, string>;
    const api = (process.env.PUBLIC_API_URL ?? `http://localhost:${process.env.PORT ?? 8080}`).replace(/\/+$/, '');
    return {
      kind: 'redirect' as const, id: p.id, env, base: p.api_base_url, payPath: cfg.pay_path ?? '/paymentv2/vpcpay.html', apiPath: cfg.api_path ?? '/merchant_webapi/api/transaction', tmn, secret, version: cfg.version ?? '2.1.0',
      locale: cfg.locale ?? 'vn', orderType: cfg.order_type ?? 'other', returnUrl: p.return_url ?? `${api}/api/payments/vnpay/return`, timeoutMs: p.request_timeout_seconds * 1000, minAmount: p.min_amount_vnd, maxAmount: p.max_amount_vnd,
    };
  }

  /** Cổng VNPAY-QR của môi trường hiện tại. Khóa nằm trong biến môi trường `${secret_ref}_APP_ID / _CREATE_SECRET / _CHECK_SECRET / _REFUND_SECRET / _NOTIFY_SECRET` (+ `_NOTIFY_IPS` tùy chọn, ngăn cách bằng dấu phẩy). */
  private async qrProvider(env: string): Promise<Provider> {
    const p = await this.db.paymentProvider.findFirst({ where: { code: 'VNPAY_QR', environment: env, is_active: true } });
    const ref = p?.secret_ref ?? '';
    const e = (k: string) => process.env[`${ref}_${k}`] ?? '';
    const cfg = (p?.config ?? {}) as Record<string, string>;
    const q: QrCfg = {
      appId: e('APP_ID'), merchantName: cfg.merchant_name ?? '', merchantType: cfg.merchant_type ?? '', masterMerCode: cfg.master_mer_code ?? 'A000000775', terminalId: cfg.terminal_id ?? '',
      createPath: cfg.create_path ?? '/QRCreateAPIRestV2/rest/CreateQrcodeApi/createQrcode', checkPath: cfg.check_path ?? '/CheckTransaction/rest/api/CheckTrans', refundPath: cfg.refund_path ?? '/mms/refund',
      createSecret: e('CREATE_SECRET'), checkSecret: e('CHECK_SECRET'), refundSecret: e('REFUND_SECRET'), notifySecret: e('NOTIFY_SECRET'), notifyIps: e('NOTIFY_IPS').split(',').map((x) => x.trim()).filter(Boolean),
    };
    if (!p || !p.merchant_code || !q.appId || !q.createSecret || !q.checkSecret || !q.notifySecret || !q.terminalId || !q.merchantType || !q.merchantName) throw new ApiError(503, 'UNAVAILABLE', 'Cổng thanh toán chưa được cấu hình, vui lòng thử lại sau.');
    return { kind: 'qr', qr: q, id: p.id, env, base: p.api_base_url, payPath: '', apiPath: '', tmn: p.merchant_code, secret: q.createSecret, version: '', locale: '', orderType: '', returnUrl: '', timeoutMs: p.request_timeout_seconds * 1000, minAmount: p.min_amount_vnd, maxAmount: p.max_amount_vnd };
  }

  /** Tạo QR cho một lần thử thanh toán (CreateQRCode, payType 03, billNumber = mã lần thử); trả chuỗi QR để frontend vẽ. */
  private async createQr(p: Provider, ref: string, amountVnd: number, expiresAt: Date): Promise<string> {
    const q = p.qr as QrCfg;
    const body = qr.buildCreateQrBody({ appId: q.appId, secret: q.createSecret, merchantName: q.merchantName, merchantCode: p.tmn, terminalId: q.terminalId, merchantType: q.merchantType, masterMerCode: q.masterMerCode, billNumber: ref, amountVnd, expiresAt });
    const r = await this.callApi(p, body as Params, q.createPath, 'text/plain');
    const j = (r.kind === 'http' ? r.json : null) as qr.Dict | null;
    const sigOk = !!j && qr.verifyCreateQrResponse(j, q.createSecret);
    await this.apiLog(p, { operation: 'build_checkout', method: 'POST', status: r.kind === 'http' ? r.status : null, req: { bill_number: ref, amount_vnd: String(amountVnd), exp_date: String(body.expDate) }, res: j ? { code: j.code, message: j.message } : undefined, ms: r.ms, result: r.kind !== 'http' ? (r.kind === 'timeout' ? 'timeout' : 'network_error') : !j ? 'provider_error' : sigOk ? 'ok' : 'bad_signature', error: r.kind !== 'http' ? r.error : undefined });
    if (!j || r.kind !== 'http') throw new ApiError(503, 'UNAVAILABLE', 'Cổng thanh toán đang bận, vui lòng thử lại sau.');
    if (!sigOk) throw new ApiError(502, 'PROVIDER_ERROR', 'Cổng thanh toán trả dữ liệu không hợp lệ, vui lòng thử lại sau.');
    if (j.code !== '00' || typeof j.data !== 'string' || !j.data) throw new ApiError(502, 'PROVIDER_ERROR', `Cổng thanh toán từ chối tạo mã QR (${String(j.code)}).`);
    return j.data;
  }

  private payResponse(p: Provider, stored: string, expiresAt: Date) {
    return p.kind === 'qr' ? { provider: 'vnpay_qr', checkout_url: null, qr_data: stored, expires_at: expiresAt.toISOString() } : { provider: 'vnpay', checkout_url: stored, expires_at: expiresAt.toISOString() };
  }

  private async apiLog(p: Provider, o: { txnId?: bigint | null; refundId?: bigint | null; operation: 'build_checkout' | 'query_payment' | 'refund'; method?: string; status?: number | null; req?: Params; res?: unknown; ms?: number; result: 'ok' | 'provider_error' | 'timeout' | 'network_error' | 'bad_signature'; error?: string }) {
    const { vnp_SecureHash: _h, ...req } = o.req ?? {}; // R18: không lưu chữ ký
    await this.db.paymentApiLog.create({
      data: { provider_id: p.id, payment_txn_id: o.txnId ?? null, refund_id: o.refundId ?? null, operation: o.operation, http_method: o.method ?? null, http_status: o.status ?? null, request_body: o.req ? req : undefined, response_body: o.res ? (({ vnp_SecureHash: _r, ...rest }) => rest)(o.res as Params) : undefined, duration_ms: o.ms ?? null, result: o.result, error_text: o.error ?? null },
    }).catch((e: Error) => this.log.warn(`Ghi nhật ký API lỗi: ${e.message}`));
  }

  /** POST JSON tới API cổng (QueryDr / Refund) có hạn chờ; trả { status, json } hoặc loại lỗi. */
  private async callApi(p: Provider, body: Params, path = p.apiPath, contentType = 'application/json') {
    const t0 = Date.now();
    try {
      const r = await fetch(`${p.base.replace(/\/+$/, '')}${path}`, { method: 'POST', headers: { 'Content-Type': contentType }, body: JSON.stringify(body), signal: AbortSignal.timeout(p.timeoutMs) });
      const json = (await r.json().catch(() => null)) as Params | null;
      return { kind: 'http' as const, status: r.status, json, ms: Date.now() - t0 };
    } catch (e) {
      const name = (e as Error).name;
      return { kind: name === 'TimeoutError' || name === 'AbortError' ? ('timeout' as const) : ('network' as const), ms: Date.now() - t0, error: (e as Error).message };
    }
  }

  // ---------- đơn: đọc ----------

  private async orderByCode(code: string): Promise<OrderRow | null> {
    const [o] = await this.db.$queryRawUnsafe<OrderRow[]>(`SELECT ${ORDER_COLS} FROM payment_orders WHERE order_code = $1`, code);
    return o ?? null;
  }

  /** Dạng đơn trả cho khách (R15): chỉ thông tin cần thiết; SĐT che 4 số giữa, không trả email. */
  private async orderView(o: OrderRow) {
    const trip = await this.db.trip.findUniqueOrThrow({ where: { id: o.trip_id } });
    const [type, route, tickets] = await Promise.all([
      this.db.vehicleType.findUnique({ where: { id: trip.vehicle_type_id }, select: { name: true } }),
      trip.route_id == null ? null : this.db.route.findUnique({ where: { id: trip.route_id }, select: { label: true } }),
      this.db.ticket.findMany({ where: { payment_order_id: o.id }, orderBy: { id: 'asc' } }),
    ]);
    const seatRows = tickets.length ? await this.db.tripSeat.findMany({ where: { ticket_id: { in: tickets.map((t) => t.id) } }, select: { ticket_id: true, seat_code: true }, orderBy: { id: 'asc' } }) : [];
    const out = [];
    for (const t of tickets) {
      let codes = seatRows.filter((s) => s.ticket_id === t.id).map((s) => s.seat_code);
      if (!codes.length) {
        const h = await this.db.ticketHistory.findFirst({ where: { ticket_id: t.id, seat_count: { gt: 0 } }, orderBy: { version_no: 'desc' }, select: { seat_codes: true } });
        codes = (h?.seat_codes ?? '').split(',').filter(Boolean);
      }
      out.push({ ticket_no: t.ticket_no, seat_codes: codes, amount: t.unit_price * Math.max(1, codes.length) });
    }
    const po = await this.db.paymentOrder.findUniqueOrThrow({ where: { id: o.id }, select: { pickup_station_id: true, dropoff_station_id: true } });
    const ids = [po.pickup_station_id, po.dropoff_station_id].filter((x): x is bigint => x != null);
    const names = new Map<bigint | null, string>((ids.length ? await this.db.station.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((x) => [x.id, x.name]));
    const hold = tickets.filter((t) => t.status === 'hold').map((t) => t.hold_expires_at).filter((d): d is Date => d != null).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    return {
      order_code: o.order_code, status: o.status, total_amount_vnd: Number(o.total_amount_vnd), hold_expires_at: iso(hold), paid_at: iso(o.paid_at),
      trip: { route_label: route?.label ?? trip.name, depart_date: ymd(trip.trip_date), depart_time: HHMM(trip.departure_time), vehicle_type: type?.name ?? '' },
      contact_name: o.contact_name, contact_phone: maskPhone(o.contact_phone), pickup_name: names.get(po.pickup_station_id) ?? tickets[0]?.first_stop ?? '', shuttle_pickup_name: tickets[0]?.pickup_stop_id == null ? null : tickets[0].pickup_address,
      shuttle_dropoff_name: tickets[0]?.dropoff_stop_id == null ? null : tickets[0].dropoff_address, dropoff_name: names.get(po.dropoff_station_id) ?? tickets[0]?.last_stop ?? '', tickets: out,
      zalo_status: await zaloStatusOf(this.db, o.id),
    };
  }

  /** Đọc đơn: đúng phiên tạo đơn, hoặc kèm SĐT khớp. Sai không phân biệt mã / SĐT; thử sai nhiều lần bị chặn tạm theo IP và theo mã (R20). */
  async getOrder(req: Request, code: string, phone: string | undefined) {
    const c = blank(code).toUpperCase();
    const o = c ? await this.orderByCode(c) : null;
    const [sess, cust] = [await readGuest(this.db, req), await readCustomer(this.db, req)];
    if (o && owns(o, { guestId: sess?.id ?? null, customerId: cust?.customerId ?? null, ip: '' })) return this.orderView(o); // chủ đơn: không bị giới hạn thử sai (người lạ đoán sai không khóa được chủ đơn)
    const keys = [`ordread|${clientIp(req)}`, `ordread|code|${c}`];
    keys.forEach(assertNotLimited);
    const ph = normalizePhone(phone);
    if (!o || !PHONE_RE.test(ph) || ph !== o.contact_phone) {
      keys.forEach(recordFailure);
      throw notFound('Không tìm thấy đơn khớp mã và số điện thoại.');
    }
    return this.orderView(o);
  }

  // ---------- chọn tạm ghế (R2) ----------

  /** Bán online đang bật, phơi còn mở và còn trước mốc đóng bán (R1). Trả phơi + hạn đóng bán. */
  private async sellableTrip(db: Db, st: OnlineSettings, tripId: bigint) {
    if (!st.online_payment_enabled) throw new ApiError(503, 'UNAVAILABLE', 'Đặt vé online tạm ngưng, vui lòng đặt tại quầy hoặc gọi hotline.');
    const t = await db.trip.findFirst({ where: { id: tripId, is_template: false, status: 'open', manifest: null } });
    const dep = t ? departAt(t.trip_date, t.departure_time).getTime() : 0;
    if (!t || dep <= Date.now()) throw conflict('TRIP_CLOSED', 'Chuyến đã khởi hành hoặc không còn nhận đặt vé.');
    const deadline = dep - st.online_booking_cutoff_minutes * 60_000;
    if (deadline <= Date.now()) throw conflict('ONLINE_CLOSED', 'Chuyến đã đóng bán online, vui lòng liên hệ quầy vé hoặc hotline.');
    return { trip: t, deadline };
  }

  private cleanCodes(raw: string[], max: number) {
    const codes = [...new Set(raw.map((c) => c.trim()).filter(Boolean))];
    if (!codes.length || codes.length > max) throw invalid('VALIDATION_ERROR', `Mỗi lần đặt tối đa ${max} ghế.`);
    return codes;
  }

  /** Khóa dòng ghế theo id tăng dần (B19, R2), kiểm ghế tồn tại và không chồng chặng với vé / lượt giữ của người khác. */
  private async lockAndCheck(tx: Db, tripId: bigint, codes: string[], seg: { from: number; to: number }, stops: number[], mine: bigint) {
    const rows = await tx.$queryRaw<{ id: bigint; seat_code: string; floor_type: string; price: number; is_hidden: boolean; is_extra: boolean; ticket_id: bigint | null }[]>`
      SELECT id, seat_code, floor_type, price, is_hidden, is_extra, ticket_id FROM trip_seats WHERE trip_id = ${tripId} AND seat_code = ANY(${codes}::text[]) ORDER BY id FOR UPDATE`;
    const base = new Map(rows.filter((r) => !r.is_extra).map((r) => [r.seat_code, r]));
    for (const c of codes) {
      const b = base.get(c);
      if (!b || b.is_hidden || b.floor_type === 'extra') throw invalid('VALIDATION_ERROR', `Ghế ${c} không tồn tại.`);
    }
    const owners = [...new Set(rows.filter((r) => r.ticket_id != null).map((r) => r.ticket_id as bigint))];
    const segOfTicket = new Map<bigint, ReturnType<typeof segOf>>();
    if (owners.length) {
      for (const t of await tx.ticket.findMany({ where: { id: { in: owners }, status: { in: ['hold', 'sold'] } }, select: { id: true, from_station_id: true, to_station_id: true } })) segOfTicket.set(t.id, segOf(stops, num(t.from_station_id), num(t.to_station_id)));
    }
    for (const r of rows) {
      if (r.ticket_id != null && segOfTicket.has(r.ticket_id) && segOverlap(seg, segOfTicket.get(r.ticket_id) ?? null)) throw conflict('SEAT_TAKEN', `Ghế ${r.seat_code} vừa có người đặt, vui lòng chọn ghế khác.`);
    }
    const holds = await tx.$queryRaw<{ seat_code: string; from_station_id: bigint | null; to_station_id: bigint | null; guest_session_id: bigint | null }[]>`
      SELECT seat_code, from_station_id, to_station_id, guest_session_id FROM seat_holds WHERE trip_id = ${tripId} AND seat_code = ANY(${codes}::text[]) AND expires_at > now()`;
    for (const h of holds) {
      if (h.guest_session_id === mine) continue;
      if (segOverlap(seg, segOf(stops, num(h.from_station_id), num(h.to_station_id)))) throw conflict('SEAT_TAKEN', `Ghế ${h.seat_code} đang có người khác chọn, vui lòng chọn ghế khác.`);
    }
    return { base };
  }

  /** Chọn tạm / gia hạn ghế của phiên (R2): chưa tạo đơn, chưa giữ cứng. */
  async pick(guest: Guest, tripId: bigint, b: PickBody) {
    const st = await loadOnlineSettings(this.db);
    const { trip } = await this.sellableTrip(this.db, st, tripId);
    const codes = this.cleanCodes(b.seat_codes, st.max_seats);
    const stops = await stopsOf(this.db, trip.id);
    const seg = assertSegment(stops, b.pickup_station_id, b.dropoff_station_id);
    return this.db.$transaction(async (tx) => {
      await this.lockAndCheck(tx, trip.id, codes, seg, stops, guest.id);
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`SELECT count(DISTINCT seat_code)::int AS n FROM seat_holds WHERE trip_id = ${trip.id} AND guest_session_id = ${guest.id} AND expires_at > now() AND seat_code <> ALL(${codes}::text[])`;
      if (n + codes.length > st.max_seats) throw invalid('VALIDATION_ERROR', `Mỗi lần đặt tối đa ${st.max_seats} ghế.`);
      await tx.$executeRaw`DELETE FROM seat_holds WHERE trip_id = ${trip.id} AND guest_session_id = ${guest.id} AND (seat_code = ANY(${codes}::text[]) OR expires_at <= now())`;
      const [r] = await tx.$queryRaw<{ expires_at: Date }[]>`SELECT now() + make_interval(secs => ${st.online_seat_pick_seconds}::int) AS expires_at`;
      for (const c of codes) {
        await tx.$executeRaw`
          INSERT INTO seat_holds (trip_id, seat_code, from_station_id, to_station_id, holder_type, guest_session_id, user_name, expires_at)
          VALUES (${trip.id}, ${c}, ${BigInt(b.pickup_station_id)}, ${BigInt(b.dropoff_station_id)}, 'guest', ${guest.id}, 'Khách online', ${r.expires_at})`;
      }
      await seatEvents(tx, trip.id, codes.map((c) => ({ seat: c, type: 'pick' as const, actor: 'customer' as const, from: seg.from, to: seg.to })));
      return { seat_codes: codes, expires_at: r.expires_at.toISOString() };
    });
  }

  /** Nhả lượt chọn tạm của phiên: `seat_codes` bỏ trống = nhả hết trên chuyến. */
  async unpick(guest: Guest, tripId: bigint, b: UnpickBody) {
    return this.db.$transaction(async (tx) => {
      const codes = b.seat_codes?.length ? b.seat_codes : null;
      const gone = await tx.$queryRaw<{ seat_code: string }[]>`
        DELETE FROM seat_holds WHERE trip_id = ${tripId} AND guest_session_id = ${guest.id} AND (${codes}::text[] IS NULL OR seat_code = ANY(${codes}::text[])) RETURNING seat_code`;
      if (gone.length) await seatEvents(tx, tripId, gone.map((g) => ({ seat: g.seat_code, type: 'unpick' as const, actor: 'customer' as const })));
      return { released: gone.length };
    });
  }

  // ---------- tạo đơn (R3) ----------

  private async tooMany(message: string, detail: object, ip: string): Promise<never> {
    await this.activity.log({ ip }, { category: 'admin', event_type: 'blocked', entity: 'online_rate_limit', summary: message, detail }).catch(() => undefined);
    throw new ApiError(429, 'RATE_LIMITED', message);
  }

  /** Captcha ẩn (R13 f): phiên nghi ngờ phải kèm mã Cloudflare Turnstile. Chưa cấu hình TURNSTILE_SECRET_KEY thì không thể kiểm → bỏ qua (ghi cảnh báo). */
  private async checkCaptcha(guest: Guest, st: OnlineSettings, ip: string, token: string | null | undefined) {
    if (!st.online_captcha_enabled) return;
    let need = guest.captcha_required;
    if (!need) {
      const [s] = await this.db.$queryRaw<{ abandoned: number; recent: number }[]>`
        SELECT (SELECT count(*)::int FROM payment_orders WHERE guest_session_id = ${guest.id} AND status IN ('expired', 'cancelled') AND created_at > now() - interval '24 hours') AS abandoned,
               (SELECT count(*)::int FROM payment_orders WHERE client_ip = ${ip}::inet AND created_at > now() - interval '1 hour') AS recent`;
      need = s.abandoned >= 3 || s.recent >= Math.ceil(st.online_max_orders_per_ip_per_hour * 0.8);
      if (need) await this.db.$executeRaw`UPDATE guest_sessions SET captcha_required = TRUE WHERE id = ${guest.id}`;
    }
    if (!need || (guest.captcha_passed_at && Date.now() - guest.captcha_passed_at.getTime() < CAPTCHA_PASS_MS)) return;
    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      this.log.warn('Phiên bị nghi ngờ nhưng chưa cấu hình TURNSTILE_SECRET_KEY: bỏ qua captcha.');
      return;
    }
    if (!token) throw invalid('CAPTCHA_REQUIRED', 'Vui lòng xác nhận bạn không phải người máy để tiếp tục.');
    let ok = false;
    try {
      const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: new URLSearchParams({ secret, response: token, remoteip: ip }), signal: AbortSignal.timeout(8000) });
      ok = ((await r.json()) as { success?: boolean }).success === true;
    } catch {
      ok = false;
    }
    if (!ok) throw invalid('CAPTCHA_REQUIRED', 'Xác nhận captcha không hợp lệ, vui lòng thử lại.');
    await this.db.$executeRaw`UPDATE guest_sessions SET captcha_passed_at = now() WHERE id = ${guest.id}`;
  }

  private async byIdempotency(guestId: bigint, key: string): Promise<OrderRow | null> {
    const [o] = await this.db.$queryRawUnsafe<OrderRow[]>(`SELECT ${ORDER_COLS} FROM payment_orders WHERE guest_session_id = $1 AND idempotency_key = $2`, guestId, key);
    return o ?? null;
  }

  async createOrder(guest: Guest, cust: CustomerCtx, b: OrderBody) {
    const st = await loadOnlineSettings(this.db);
    if (!st.online_payment_enabled) throw new ApiError(503, 'UNAVAILABLE', 'Đặt vé online tạm ngưng, vui lòng đặt tại quầy hoặc gọi hotline.');
    // idempotency: bấm Thanh toán hai lần không ra hai đơn (trả lại đúng đơn cũ).
    const dup = await this.byIdempotency(guest.id, b.idempotency_key);
    if (dup) return this.createdView(dup);

    // C35: SĐT liên hệ = SĐT tài khoản (không tin SĐT trong body); gửi lên mà khác → 422.
    const given = blank(b.contact_phone);
    if (given && normalizePhone(given) !== cust.phone) throw invalid('PHONE_MISMATCH', 'Số điện thoại liên hệ phải trùng với số điện thoại của tài khoản đang đăng nhập.');
    const phone = cust.phone;
    if (!PHONE_RE.test(phone)) throw invalid('VALIDATION_ERROR', 'Số điện thoại không hợp lệ (9–11 số).');
    const name = blank(b.contact_name);
    if (!name) throw invalid('VALIDATION_ERROR', 'Nhập họ tên hành khách.');
    const email = blank(b.contact_email);
    if (email && !EMAIL_RE.test(email)) throw invalid('VALIDATION_ERROR', 'Email không hợp lệ.');
    const note = blank(b.note) || null;
    const codes = this.cleanCodes(b.seat_codes, st.max_seats);
    const { trip, deadline } = await this.sellableTrip(this.db, st, BigInt(b.trip_id));
    // R3: hạn giữ = min(tạo + 15 phút, giờ chạy − mốc đóng bán); dưới mức tối thiểu thì đóng bán online.
    const holdUntil = new Date(Math.min(Date.now() + st.online_hold_minutes * 60_000, deadline));
    if (holdUntil.getTime() - Date.now() < st.online_min_hold_minutes * 60_000) throw conflict('ONLINE_CLOSED', 'Chuyến đã đóng bán online, vui lòng liên hệ quầy vé hoặc hotline.');

    const stops = await stopsOf(this.db, trip.id);
    const seg = assertSegment(stops, b.pickup_station_id, b.dropoff_station_id); // chặng của vé = chặng khách đã chọn từ đầu
    // Trung chuyển = điểm dừng đang hoạt động của ĐÚNG trạm đón / trả đã chọn; không đổi trạm, không đổi giá.
    const shP = b.shuttle_pickup_stop_id ?? b.pickup_stop_id ?? b.shuttle_pickup_station_id ?? null, shD = b.shuttle_dropoff_stop_id ?? b.dropoff_stop_id ?? b.shuttle_dropoff_station_id ?? null;
    const stopRows = await this.db.stopStation.findMany({ where: { id: { in: [shP, shD].filter((x): x is number => x != null).map(BigInt) }, active: true, station: { active: true, is_system: false } }, select: { id: true, station_id: true, name: true } });
    const stopOf = (id: number | null, station: number, label: string) => {
      if (id == null) return null;
      const s = stopRows.find((x) => Number(x.id) === id);
      if (!s || Number(s.station_id) !== station) throw invalid('VALIDATION_ERROR', `Điểm trung chuyển ${label} không thuộc trạm ${label} đã chọn.`);
      return s;
    };
    const stopP = stopOf(shP, b.pickup_station_id, 'đón'), stopD = stopOf(shD, b.dropoff_station_id, 'trả');

    const ip = guest.ip;
    const [lim] = await this.db.$queryRaw<{ open: number; hour: number }[]>`
      SELECT count(*) FILTER (WHERE status = 'awaiting_payment')::int AS open, count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS hour FROM payment_orders WHERE client_ip = ${ip}::inet`;
    if (lim.open >= st.online_max_open_orders_per_ip) await this.tooMany(`Địa chỉ của bạn đang có ${lim.open} đơn chờ thanh toán. Vui lòng thanh toán hoặc hủy bớt đơn cũ rồi thử lại.`, { ip, open: lim.open }, ip);
    if (lim.hour >= st.online_max_orders_per_ip_per_hour) await this.tooMany('Bạn đã tạo quá nhiều đơn trong một giờ, vui lòng thử lại sau ít phút (khoảng 60 phút).', { ip, hour: lim.hour }, ip);
    await this.checkCaptcha(guest, st, ip, b.captcha_token);

    const mainPickup = BigInt(b.pickup_station_id), mainDropoff = BigInt(b.dropoff_station_id);
    let orderId: bigint;
    try {
      orderId = await this.db.$transaction(async (tx) => {
        const stationRows = await tx.station.findMany({ where: { id: { in: [mainPickup, mainDropoff] }, active: true, is_system: false }, select: { id: true, name: true } });
        if (stationRows.length !== 2) throw invalid('VALIDATION_ERROR', 'Điểm đón / điểm trả không tồn tại.');
        const nameOf = new Map(stationRows.map((s) => [s.id, s.name]));
        const { base } = await this.lockAndCheck(tx, trip.id, codes, seg, stops, guest.id);
        const mainFare = await stationFare(tx, mainPickup, mainDropoff, trip.vehicle_type_id);
        const fullMain = mainPickup === trip.from_station_id && mainDropoff === trip.to_station_id;
        const prices = codes.map((c) => seatPrice(base.get(c) as { seat_code: string; floor_type: string; price: number }, mainFare, fullMain));
        if (prices.some((p) => p <= 0)) throw invalid('VALIDATION_ERROR', 'Chưa có giá vé cho chặng này.');
        const total = prices.reduce((a, p) => a + p, 0);
        const a = await systemActor(tx, 'system_online', mainPickup); // R12: doanh thu về trạm đi CHÍNH (văn phòng thật), không về điểm trung chuyển
        const orderCode = newOrderCode();
        const [o] = await tx.$queryRaw<{ id: bigint }[]>`
          INSERT INTO payment_orders (order_code, guest_session_id, customer_id, trip_id, contact_phone, contact_name, contact_email, total_amount_vnd, idempotency_key, client_ip, pickup_station_id, dropoff_station_id)
          VALUES (${orderCode}, ${guest.id}, ${cust.customerId}, ${trip.id}, ${phone}, ${name}, ${email || null}, ${BigInt(total)}, ${b.idempotency_key}, ${ip}::inet, ${mainPickup}, ${mainDropoff}) RETURNING id`;
        const made: { id: bigint; seat: string }[] = [];
        for (const [i, c] of codes.entries()) {
          const baseRow = base.get(c) as { id: bigint; floor_type: string; ticket_id: bigint | null };
          const t = await tx.ticket.create({
            data: {
              trip_id: trip.id, ticket_no: await this.ticketNo(tx), status: 'hold', channel: 'online', hold_expires_at: holdUntil, payment_order_id: o.id, customer_name: name, phone, phone_extra: [],
              guest_type: stopP ? 'Trung chuyển' : 'Khách trạm', pickup_address: stopP?.name ?? null, pickup_stop_id: stopP?.id ?? null, dropoff_address: stopD?.name ?? null, dropoff_stop_id: stopD?.id ?? null, first_stop: nameOf.get(mainPickup) as string, last_stop: nameOf.get(mainDropoff) as string, from_station_id: mainPickup, to_station_id: mainDropoff, has_luggage: false, note,
              unit_price: prices[i], is_double_seat: false, selling_station_id: mainPickup, sold_by: a.userId, booked_station_id: mainPickup, booked_by: a.userId, sold_phase: 'PRE_DEPART',
            },
          });
          // Ghế đã có vé ở chặng khác (nối tuyến): dùng dòng phụ is_extra như phòng vé.
          let seatId = baseRow.id;
          if (baseRow.ticket_id != null) {
            seatId = (await tx.tripSeat.create({ data: { trip_id: trip.id, seat_code: c, floor_type: baseRow.floor_type, is_hidden: true, is_extra: true, price: 0 } })).id;
          }
          const got = await tx.tripSeat.updateMany({ where: { id: seatId, ticket_id: null }, data: { ticket_id: t.id, qr_text: null } });
          if (got.count !== 1) throw conflict('SEAT_TAKEN', `Ghế ${c} vừa có người đặt, vui lòng chọn ghế khác.`);
          made.push({ id: t.id, seat: c });
        }
        if (made.length > 1) await tx.ticket.updateMany({ where: { id: { in: made.map((m) => m.id) } }, data: { group_ticket_id: made[0].id } });
        await tx.$executeRaw`DELETE FROM seat_holds WHERE trip_id = ${trip.id} AND guest_session_id = ${guest.id} AND seat_code = ANY(${codes}::text[])`; // lượt chọn tạm đã chuyển thành giữ chỗ
        for (const m of made) {
          const log = await tx.activityLog.create({
            data: { category: 'admin', event_type: 'book', entity: 'ticket', entity_id: String(m.id), summary: `Khách đặt online (đơn ${orderCode}) giữ ghế ${m.seat} phơi ${trip.name}`, detail: { trip_id: Number(trip.id), online: true, order_code: orderCode }, user_id: a.userId, username: a.ctx.username, ip },
            select: { id: true },
          });
          await snapshotTicket(tx, a, m.id, 'book', { log: log.id });
        }
        await tx.activityLog.create({
          data: { category: 'admin', event_type: 'create', entity: 'payment_order', entity_id: String(o.id), summary: `Tạo đơn thanh toán ${orderCode} (${codes.length} ghế, ${total}đ)`, detail: { trip_id: Number(trip.id), seats: codes, total }, user_id: a.userId, username: a.ctx.username, ip },
        });
        await seatEvents(tx, trip.id, made.map((m) => ({ seat: m.seat, type: 'hold' as const, actor: 'customer' as const, ticketId: m.id, from: seg.from, to: seg.to })));
        return o.id;
      }, { timeout: 30_000 });
    } catch (e) {
      // Vi phạm duy nhất: hoặc bấm trùng (cùng idempotency_key) hoặc phiên đang có đơn chờ khác. Giao dịch đã rollback nên tra lại được.
      if (/P2002|P2010|23505|duplicate key|Unique constraint/i.test(String(e))) {
        const again = await this.byIdempotency(guest.id, b.idempotency_key);
        if (again) return this.createdView(again);
        const [open] = await this.db.$queryRaw<{ order_code: string }[]>`SELECT order_code FROM payment_orders WHERE guest_session_id = ${guest.id} AND status = 'awaiting_payment'`;
        if (open) throw new ApiError(409, 'ORDER_PENDING', 'Bạn đang có một đơn chờ thanh toán. Vui lòng thanh toán hoặc hủy đơn đó trước khi đặt đơn mới.', { order_code: open.order_code });
      }
      throw e;
    }
    const [o] = await this.db.$queryRawUnsafe<OrderRow[]>(`SELECT ${ORDER_COLS} FROM payment_orders WHERE id = $1`, orderId);
    return this.createdView(o);
  }

  private async ticketNo(tx: Db) {
    const [r] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ticket_no_seq') AS n`;
    return ticketNoOf(Number(r.n));
  }

  /** Bọc createOrder cho hợp đồng POST /public/bookings: không có khóa chống trùng từ frontend nên tự sinh; trả BookedTicket của frontend. */
  async bookCompat(guest: Guest, cust: CustomerCtx, b: BookingBody) {
    // Frontend hiện chưa có nút hủy đơn: khách đặt lại thì đơn chờ cũ của phiên này được thay thế (không kẹt 409 ORDER_PENDING suốt 15 phút).
    const [pending] = await this.db.$queryRaw<{ id: bigint }[]>`SELECT id FROM payment_orders WHERE guest_session_id = ${guest.id} AND status = 'awaiting_payment' ORDER BY id DESC LIMIT 1`;
    if (pending) await this.db.$transaction((tx) => this.closeOrder(tx, pending.id, 'cancelled', 'Khách đặt lại, đơn cũ bị thay thế'), { timeout: 30_000 });
    const created = await this.createOrder(guest, cust, {
      trip_id: b.trip_id, seat_codes: b.seat_codes, pickup_station_id: b.pickup_station_id, dropoff_station_id: b.dropoff_station_id,
      shuttle_pickup_stop_id: b.shuttle_pickup_stop_id ?? b.pickup_stop_id ?? b.shuttle_pickup_station_id, shuttle_dropoff_stop_id: b.shuttle_dropoff_stop_id ?? b.dropoff_stop_id ?? b.shuttle_dropoff_station_id,
      contact_name: b.passenger_name, contact_phone: b.phone, contact_email: b.email, note: b.note, idempotency_key: `b${randomBytes(16).toString('hex')}`, captcha_token: b.captcha_token,
    });
    const v = await this.orderView((await this.orderByCode(created.order_code)) as OrderRow);
    return {
      ticket_no: v.tickets[0]?.ticket_no ?? '', status: 'hold', route_label: v.trip.route_label, depart_date: v.trip.depart_date, depart_time: v.trip.depart_time, vehicle_type: v.trip.vehicle_type,
      seat_codes: v.tickets.flatMap((t) => t.seat_codes), pickup_name: v.pickup_name, shuttle_pickup_name: v.shuttle_pickup_name, shuttle_dropoff_name: v.shuttle_dropoff_name, dropoff_name: v.dropoff_name,
      passenger_name: v.contact_name, phone: v.contact_phone, total: v.total_amount_vnd, hold_until: v.hold_expires_at, order_code: v.order_code,
    };
  }

  private async createdView(o: OrderRow) {
    const v = await this.orderView(o);
    return { order_code: v.order_code, status: v.status, total_amount_vnd: v.total_amount_vnd, hold_expires_at: v.hold_expires_at, tickets: v.tickets };
  }

  // ---------- đóng đơn: hết hạn / hủy / phơi đóng (R6) ----------

  /**
   * Đơn đang chờ → expired | cancelled: thu hồi mọi vé hold của đơn, nhả đúng chặng, lưu lịch sử, đóng lần thanh toán đang mở. Trả true nếu đã đóng.
   * Phơi đã khởi hành / hủy thì chỉ đóng đơn (vé do luồng hủy phơi / kết phơi xử lý, trigger khóa ghi vé).
   */
  private async closeOrder(tx: Db, orderId: bigint, status: 'expired' | 'cancelled', reason: string): Promise<boolean> {
    await tx.$queryRaw`SELECT id FROM payment_orders WHERE id = ${orderId} FOR UPDATE`;
    const o = await tx.paymentOrder.findUniqueOrThrow({ where: { id: orderId } });
    if (o.status !== 'awaiting_payment') return false;
    const trip = await tx.trip.findUniqueOrThrow({ where: { id: o.trip_id }, select: { status: true, manifest: { select: { trip_id: true } } } });
    const tickets = await tx.ticket.findMany({ where: { payment_order_id: orderId, status: 'hold' }, orderBy: { id: 'asc' } });
    const touch = trip.status === 'open' && !trip.manifest;
    if (touch && tickets.length) {
      const a = await systemActor(tx, status === 'expired' ? 'system_scheduler' : 'system_online', tickets[0].from_station_id ?? tickets[0].booked_station_id);
      await tx.$queryRaw`SELECT id FROM tickets WHERE id = ANY(${tickets.map((t) => t.id)}::bigint[]) ORDER BY id FOR UPDATE`;
      const ev: { seat: string; type: 'expire' | 'cancel'; actor: 'system' | 'customer'; ticketId: bigint }[] = [];
      for (const t of tickets) {
        const seats = await tx.tripSeat.findMany({ where: { ticket_id: t.id }, select: { seat_code: true }, orderBy: { id: 'asc' } });
        for (const s of seats) {
          await tx.seatCancellation.create({ data: { ticket_id: t.id, trip_id: t.trip_id, seat_code: s.seat_code, prev_status: 'hold', unit_price: t.unit_price, reason, cancelled_by: a.userId } });
          ev.push({ seat: s.seat_code, type: status === 'expired' ? 'expire' : 'cancel', actor: status === 'expired' ? 'system' : 'customer', ticketId: t.id });
        }
        await tx.tripSeat.updateMany({ where: { ticket_id: t.id }, data: { ticket_id: null, qr_text: null } });
        const log = await tx.activityLog.create({
          data: { category: 'admin', event_type: 'cancel_seat', entity: 'ticket', entity_id: String(t.id), summary: `Thu hồi vé online ${t.ticket_no}: ${reason}`, detail: { trip_id: Number(t.trip_id), reason, order_id: Number(orderId) }, user_id: a.userId, username: a.ctx.username },
          select: { id: true },
        });
        await tx.ticket.update({ where: { id: t.id }, data: { status: 'cancelled', updated_at: new Date() } });
        await snapshotTicket(tx, a, t.id, 'cancel_seat', { log: log.id });
      }
      await tx.tripSeat.deleteMany({ where: { trip_id: o.trip_id, ticket_id: null, is_extra: true } }); // dòng phụ nối tuyến hết vé thì bỏ
      await seatEvents(tx, o.trip_id, ev);
    }
    await tx.paymentOrder.update({ where: { id: orderId }, data: { status, cancel_reason: reason, closed_at: new Date() } });
    await tx.paymentTransaction.updateMany({ where: { payment_order_id: orderId, status: { in: ['created', 'pending'] } }, data: { status: status === 'expired' ? 'expired' : 'cancelled', checkout_url: null } });
    const sys = await systemUser(tx, 'system_scheduler');
    await tx.activityLog.create({ data: { category: 'admin', event_type: 'update', entity: 'payment_order', entity_id: String(orderId), summary: `Đơn ${o.order_code} → ${status}: ${reason}`, detail: { status, reason }, user_id: sys.user_id, username: sys.username } });
    return true;
  }

  async cancel(who: Who, code: string) {
    const o = await this.orderByCode(blank(code).toUpperCase());
    if (!o || !owns(o, who)) throw notFound('Không tìm thấy đơn của bạn.');
    const closed = await this.db.$transaction((tx) => this.closeOrder(tx, o.id, 'cancelled', 'Khách tự hủy đơn'), { timeout: 30_000 });
    if (!closed) throw conflict('ORDER_CLOSED', 'Đơn không còn ở trạng thái chờ thanh toán nên không hủy được.');
    return this.orderView((await this.orderByCode(o.order_code)) as OrderRow);
  }

  /** Đơn chờ đã hết hạn giữ chỗ / phơi đã đóng → đóng (R6). Trả số đơn đã đóng. */
  async expireDue() {
    const due = await this.db.$queryRaw<{ id: bigint; why: string }[]>`
      SELECT o.id, CASE WHEN tr.status <> 'open' OR m.trip_id IS NOT NULL THEN 'closed' ELSE 'expired' END AS why
      FROM payment_orders o JOIN trips tr ON tr.id = o.trip_id LEFT JOIN trip_manifests m ON m.trip_id = o.trip_id
      WHERE o.status = 'awaiting_payment' AND (
        tr.status <> 'open' OR m.trip_id IS NOT NULL
        OR COALESCE((SELECT min(t.hold_expires_at) FROM tickets t WHERE t.payment_order_id = o.id AND t.status = 'hold'), now() - interval '1 second') <= now())
      ORDER BY o.id LIMIT 100`;
    let n = 0;
    for (const d of due) {
      try {
        const ok = await this.db.$transaction((tx) => (d.why === 'closed' ? this.closeOrder(tx, d.id, 'cancelled', 'Phơi đã đóng bán') : this.closeOrder(tx, d.id, 'expired', 'Hết hạn giữ chỗ')), { timeout: 30_000 });
        if (ok) n++;
      } catch (e) {
        this.log.warn(`Không đóng được đơn ${d.id}: ${(e as Error).message}`);
      }
    }
    return n;
  }

  // ---------- bắt đầu / thử lại thanh toán (R4, R8) ----------

  async startPayment(who: Who, code: string) {
    const o = await this.orderByCode(blank(code).toUpperCase());
    if (!o || !owns(o, who)) throw notFound('Không tìm thấy đơn của bạn.');
    const p = await this.provider();
    if (o.status !== 'awaiting_payment') throw conflict('ORDER_CLOSED', 'Đơn không còn ở trạng thái chờ thanh toán.');
    // Lần thử cũ đã quá hạn mà chưa rõ kết quả: hỏi cổng trước khi mở lần mới (R8).
    const stale = await this.db.paymentTransaction.findMany({ where: { payment_order_id: o.id, status: { in: ['created', 'pending'] }, expires_at: { lte: new Date() } }, select: { id: true } });
    for (const s of stale) await this.reconcileTxn(s.id).catch(() => undefined);
    const r = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payment_orders WHERE id = ${o.id} FOR UPDATE`;
      const cur = await tx.paymentOrder.findUniqueOrThrow({ where: { id: o.id } });
      if (cur.status !== 'awaiting_payment') throw conflict('ORDER_CLOSED', 'Đơn không còn ở trạng thái chờ thanh toán.');
      const hold = (await tx.ticket.findMany({ where: { payment_order_id: o.id, status: 'hold' }, select: { hold_expires_at: true } })).map((t) => t.hold_expires_at?.getTime() ?? 0);
      const holdUntil = hold.length ? Math.min(...hold) : 0;
      if (holdUntil - Date.now() < 60_000) {
        await this.closeOrder(tx, o.id, 'expired', 'Hết hạn giữ chỗ');
        return null;
      }
      const open = await tx.paymentTransaction.findFirst({ where: { payment_order_id: o.id, status: { in: ['created', 'pending'] } } });
      if (open && open.expires_at.getTime() > Date.now() + 30_000 && open.checkout_url) return this.payResponse(p, open.checkout_url, open.expires_at);
      if (open) await tx.paymentTransaction.update({ where: { id: open.id }, data: { status: 'expired', checkout_url: null } });
      const amount = Number(cur.total_amount_vnd);
      if ((p.minAmount != null && amount < p.minAmount) || (p.maxAmount != null && amount > p.maxAmount)) throw invalid('VALIDATION_ERROR', 'Số tiền đơn nằm ngoài giới hạn của cổng thanh toán.');
      const n = await tx.paymentTransaction.count({ where: { payment_order_id: o.id } });
      const merchantRef = `${o.order_code}T${n + 1}`;
      const expires = new Date(holdUntil); // không vượt hạn giữ (R4); thử lại không kéo dài hạn giữ
      const url = p.kind === 'qr' ? await this.createQr(p, merchantRef, amount, expires) : buildPayUrl({
        baseUrl: p.base, payPath: p.payPath, tmnCode: p.tmn, secret: p.secret, version: p.version, locale: p.locale, orderType: p.orderType, txnRef: merchantRef, amountVnd: amount,
        orderInfo: `Thanh toan ve Hue Nghia don ${o.order_code}`, returnUrl: p.returnUrl, ip: who.ip, createdAt: new Date(), expiresAt: expires,
      });
      const txn = await tx.paymentTransaction.create({ data: { payment_order_id: o.id, provider_id: p.id, merchant_ref: merchantRef, amount_vnd: BigInt(amount), status: 'pending', checkout_url: url, expires_at: expires } });
      await tx.paymentApiLog.create({ data: { provider_id: p.id, payment_txn_id: txn.id, operation: 'build_checkout', request_body: { txn_ref: merchantRef, amount_vnd: amount, expires_at: expires.toISOString() }, result: 'ok' } });
      return this.payResponse(p, url, expires);
    }, { timeout: 30_000 });
    if (!r) throw conflict('ORDER_EXPIRED', 'Đơn đã hết hạn giữ chỗ, vui lòng chọn ghế lại.');
    return r;
  }

  // ---------- kết quả từ cổng (IPN / QueryDr) — một quy trình (R9) ----------

  private fieldsOf(q: Params): Fields {
    return {
      txnRef: q.vnp_TxnRef ?? '', amountVnd: Math.round(Number(q.vnp_Amount ?? 0) / 100), paid: isPaid(q), userCancelled: q.vnp_ResponseCode === '24', transNo: q.vnp_TransactionNo && q.vnp_TransactionNo !== '0' ? q.vnp_TransactionNo : null,
      channel: q.vnp_CardType || q.vnp_BankCode || null, code: q.vnp_ResponseCode ?? '', message: q.vnp_Message ?? '', tmn: q.vnp_TmnCode ?? null,
    };
  }

  /** Áp kết quả MỘT lần thử thanh toán. Idempotent: gọi lặp không phát vé / ghi tiền lần hai. */
  private async applyResult(p: Provider, f: Fields): Promise<'ok' | 'not_found' | 'amount' | 'already'> {
    const t0 = await this.db.paymentTransaction.findUnique({ where: { provider_id_merchant_ref: { provider_id: p.id, merchant_ref: f.txnRef } } });
    if (!t0) return 'not_found';
    if (f.tmn && f.tmn !== p.tmn) return 'not_found';
    let refundId: bigint | null = null;
    const res = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM payment_orders WHERE id = ${t0.payment_order_id} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment_transactions WHERE id = ${t0.id} FOR UPDATE`;
      const txn = await tx.paymentTransaction.findUniqueOrThrow({ where: { id: t0.id } });
      if (f.amountVnd !== Number(txn.amount_vnd)) {
        await tx.paymentTransaction.update({ where: { id: txn.id }, data: { failure_code: 'AMOUNT_MISMATCH', failure_message: `Cổng báo ${f.amountVnd}, đơn ${txn.amount_vnd}` } }); // R5: ghi lỗi đối soát, không phát vé
        return 'amount' as const;
      }
      if (txn.status === 'succeeded' && txn.disposition) return 'already' as const;
      if (!f.paid) {
        if (txn.status === 'created' || txn.status === 'pending') {
          await tx.paymentTransaction.update({ where: { id: txn.id }, data: { status: f.userCancelled ? 'cancelled' : 'failed', failure_code: f.code, failure_message: f.message || null, checkout_url: null, confirmed_at: new Date() } });
        }
        return 'ok' as const;
      }
      const order = await tx.paymentOrder.findUniqueOrThrow({ where: { id: txn.payment_order_id } });
      const sys = await systemUser(tx, 'system_scheduler');
      const applied = await tx.paymentTransaction.findFirst({ where: { payment_order_id: order.id, disposition: 'applied_to_order' } });
      const tickets = await tx.ticket.findMany({ where: { payment_order_id: order.id, status: 'hold' }, orderBy: { id: 'asc' } });
      const trip = await tx.trip.findUniqueOrThrow({ where: { id: order.trip_id }, select: { status: true, trip_date: true, departure_time: true, manifest: { select: { trip_id: true } } } });
      const now = Date.now();
      const canApply = !applied && order.status === 'awaiting_payment' && tickets.length > 0 && tickets.every((t) => (t.hold_expires_at?.getTime() ?? 0) > now)
        && trip.status === 'open' && !trip.manifest && departAt(trip.trip_date, trip.departure_time).getTime() > now;
      const base = { status: 'succeeded', provider_trans_no: f.transNo, pay_channel: f.channel, checkout_url: null, confirmed_at: f.paidAt ?? new Date(), failure_code: null, failure_message: null };
      if (canApply) {
        const a = await systemActor(tx, 'system_online', tickets[0].from_station_id ?? tickets[0].booked_station_id);
        await tx.paymentTransaction.update({ where: { id: txn.id }, data: { ...base, disposition: 'applied_to_order' } });
        await tx.$queryRaw`SELECT id FROM tickets WHERE id = ANY(${tickets.map((t) => t.id)}::bigint[]) ORDER BY id FOR UPDATE`;
        const customerId = await customerOf(tx, order.contact_phone, order.contact_name); // R20: hồ sơ khách chỉ tạo khi đơn đã trả
        if (customerId != null && order.contact_email) await tx.$executeRaw`UPDATE customers SET email = COALESCE(email, ${order.contact_email}) WHERE id = ${customerId}`;
        const at = new Date();
        const ev: { seat: string; type: 'sold'; actor: 'system'; ticketId: bigint }[] = [];
        let sum = 0;
        for (const t of tickets) {
          const seatCodes = await tx.tripSeat.findMany({ where: { ticket_id: t.id }, select: { seat_code: true } });
          const amount = t.unit_price * Math.max(1, seatCodes.length);
          sum += amount;
          await tx.ticket.update({ where: { id: t.id }, data: { status: 'sold', sold_at: at, sold_by: a.userId, selling_station_id: t.from_station_id ?? t.selling_station_id, customer_id: customerId, updated_at: at } });
          const pay = await tx.ticketPayment.create({ data: { ticket_id: t.id, kind: 'payment', amount, method: 'Chuyển khoản', reference: f.transNo, station_id: t.from_station_id ?? t.selling_station_id, created_by: a.userId, payment_txn_id: txn.id } });
          const log = await tx.activityLog.create({
            data: { category: 'admin', event_type: 'sell', entity: 'ticket', entity_id: String(t.id), summary: `Bán vé online ${t.ticket_no} (đơn ${order.order_code}, VNPAY ${f.transNo ?? ''})`, detail: { order_id: Number(order.id), txn_id: Number(txn.id) }, user_id: a.userId, username: a.ctx.username },
            select: { id: true },
          });
          await snapshotTicket(tx, a, t.id, 'sell', { payment: pay.id, log: log.id });
          for (const s of seatCodes) ev.push({ seat: s.seat_code, type: 'sold', actor: 'system', ticketId: t.id });
        }
        if (sum !== Number(txn.amount_vnd)) throw new Error(`Tổng tiền vé ${sum} lệch số tiền giao dịch ${txn.amount_vnd}`); // rollback: R5
        await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'paid', paid_at: at, closed_at: at } });
        await tx.activityLog.create({ data: { category: 'admin', event_type: 'update', entity: 'payment_order', entity_id: String(order.id), summary: `Đơn ${order.order_code} đã thanh toán (${txn.amount_vnd}đ)`, detail: { txn_id: Number(txn.id) }, user_id: sys.user_id, username: sys.username } });
        await seatEvents(tx, order.trip_id, ev);
        await tx.$executeRaw`INSERT INTO zalo_messages (kind, phone, payment_order_id) VALUES ('ticket', ${order.contact_phone}, ${order.id})`; // C36: xếp tin vé Zalo; job nền gửi, lỗi gửi không ảnh hưởng đơn
        return 'ok' as const;
      }
      // Không áp được: thu trùng (đơn đã có khoản thu áp vào) hoặc thu muộn (đơn hết hạn / hủy / phơi đóng): giữ nguyên thu hồi, hoàn toàn bộ (R7).
      const dup = !!applied || order.status === 'paid';
      if (!dup && order.status === 'awaiting_payment') await this.closeOrder(tx, order.id, 'expired', 'Tiền về sau hạn giữ chỗ / phơi đã đóng');
      await tx.paymentTransaction.update({ where: { id: txn.id }, data: { ...base, disposition: dup ? 'duplicate_payment' : 'late_payment' } });
      if (!dup) await tx.paymentOrder.update({ where: { id: order.id }, data: { status: 'needs_refund' } });
      const refund = await tx.paymentRefund.create({
        data: {
          payment_txn_id: txn.id, amount_vnd: txn.amount_vnd, origin: dup ? 'duplicate_payment' : 'late_payment', reason: dup ? 'Thu trùng cho đơn đã thanh toán' : 'Tiền về sau khi đơn đã thu hồi giữ chỗ',
          merchant_refund_ref: `RF${randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`, requested_by: sys.user_id,
        },
      });
      await tx.activityLog.create({ data: { category: 'admin', event_type: 'create', entity: 'payment_refund', entity_id: String(refund.id), summary: `Yêu cầu hoàn ${txn.amount_vnd}đ cho đơn ${order.order_code} (${dup ? 'thu trùng' : 'thu muộn'})`, detail: { txn_id: Number(txn.id) }, user_id: sys.user_id, username: sys.username } });
      refundId = refund.id;
      return 'ok' as const;
    }, { timeout: 30_000 });
    if (refundId != null) void this.runRefund(refundId).catch((e: Error) => this.log.warn(`Hoàn tiền lỗi: ${e.message}`));
    return res;
  }

  /** IPN VNPAY: xác minh chữ ký, ghi sự kiện, áp kết quả; trả mã đáp theo tài liệu cổng (00 thành công, 01 không thấy đơn, 02 đã xác nhận, 04 sai số tiền, 97 sai chữ ký, 99 lỗi). */
  async ipn(q: Params) {
    let p: Provider;
    try {
      p = await this.provider();
    } catch {
      return { RspCode: '99', Message: 'Unknown error' };
    }
    const valid = verifyQuery(q, p.secret);
    const key = createHash('sha256').update([q.vnp_TxnRef, q.vnp_TransactionNo, q.vnp_ResponseCode, q.vnp_TransactionStatus, q.vnp_Amount, q.vnp_PayDate].join('|')).digest('hex');
    const ev = await this.db.paymentWebhookEvent.create({ data: { provider_id: p.id, event_key: key, signature_valid: valid, payload: this.maskPayload(q), result: valid ? 'received' : 'rejected', error_text: valid ? null : 'Sai chữ ký' } });
    if (!valid) return { RspCode: '97', Message: 'Invalid signature' };
    const f = this.fieldsOf(q);
    try {
      const r = await this.applyResult(p, f);
      const txn = await this.db.paymentTransaction.findUnique({ where: { provider_id_merchant_ref: { provider_id: p.id, merchant_ref: f.txnRef } }, select: { id: true } });
      await this.db.paymentWebhookEvent.update({ where: { id: ev.id }, data: { payment_txn_id: txn?.id ?? null, result: r === 'ok' || r === 'already' ? 'processed' : r === 'amount' ? 'rejected' : 'ignored', processed_at: new Date(), error_text: r === 'ok' || r === 'already' ? null : r } });
      return { ok: { RspCode: '00', Message: 'Confirm Success' }, already: { RspCode: '02', Message: 'Order already confirmed' }, not_found: { RspCode: '01', Message: 'Order not found' }, amount: { RspCode: '04', Message: 'Invalid amount' } }[r];
    } catch (e) {
      await this.db.paymentWebhookEvent.update({ where: { id: ev.id }, data: { result: 'error', error_text: (e as Error).message.slice(0, 500), processed_at: new Date() } }).catch(() => undefined);
      this.log.error(`IPN lỗi xử lý: ${(e as Error).message}`);
      return { RspCode: '99', Message: 'Unknown error' }; // cổng sẽ gọi lại
    }
  }

  private maskPayload(q: Params): Params {
    const { vnp_SecureHash: _h, vnp_CardNumber: _c, ...rest } = q;
    return rest;
  }

  /** Return URL: chỉ chuyển khách về trang kết quả của frontend; KHÔNG coi là đã trả (R9). Chữ ký đúng thì nhờ QueryDr xác nhận ngay (môi trường không nhận được IPN). */
  async returnUrl(q: Params): Promise<string> {
    const web = (process.env.PUBLIC_WEB_URL ?? '').replace(/\/+$/, '');
    const page = `${web}/khach/thanh-toan/ket-qua`;
    try {
      const p = await this.provider();
      if (!verifyQuery(q, p.secret)) return `${page}?loi=1`;
      const txn = await this.db.paymentTransaction.findUnique({ where: { provider_id_merchant_ref: { provider_id: p.id, merchant_ref: q.vnp_TxnRef ?? '' } }, include: { order: { select: { order_code: true } } } });
      if (!txn) return `${page}?loi=1`;
      await this.db.paymentTransaction.update({ where: { id: txn.id }, data: { return_seen_at: new Date() } });
      if (txn.status === 'created' || txn.status === 'pending') void this.reconcileTxn(txn.id).catch(() => undefined);
      return `${page}?ma=${encodeURIComponent(txn.order.order_code)}`;
    } catch {
      return `${page}?loi=1`;
    }
  }

  // ---------- đối soát QueryDr (R10) ----------

  /** Hỏi cổng kết quả một lần thử đang mở và áp kết quả; hết hạn mà cổng không thấy / chưa hoàn tất thì đóng lần thử. */
  async reconcileTxn(txnId: bigint) {
    const p = await this.provider();
    const t = await this.db.paymentTransaction.findUniqueOrThrow({ where: { id: txnId } });
    await this.db.paymentTransaction.update({ where: { id: t.id }, data: { last_polled_at: new Date() } });
    if (p.kind === 'qr') return this.reconcileQr(p, t);
    const body = buildQueryBody({ requestId: randomUUID().replace(/-/g, ''), version: p.version, tmnCode: p.tmn, secret: p.secret, txnRef: t.merchant_ref, transactionDate: t.created_at, ip: '127.0.0.1', now: new Date() });
    const r = await this.callApi(p, body);
    if (r.kind !== 'http') {
      await this.apiLog(p, { txnId, operation: 'query_payment', method: 'POST', req: body, ms: r.ms, result: r.kind === 'timeout' ? 'timeout' : 'network_error', error: r.error });
      return;
    }
    const j = r.json ?? {};
    const sigOk = verifyApiResponse('query', j, p.secret);
    await this.apiLog(p, { txnId, operation: 'query_payment', method: 'POST', status: r.status, req: body, res: j, ms: r.ms, result: !r.json ? 'provider_error' : sigOk ? 'ok' : 'bad_signature' });
    if (!sigOk) return;
    if (j.vnp_ResponseCode === '00') {
      const st = j.vnp_TransactionStatus;
      if (st === '00') await this.applyResult(p, { ...this.fieldsOf({ ...j, vnp_ResponseCode: '00' }), txnRef: t.merchant_ref });
      else if (st === '01' || st === undefined) await this.expireIfDue(t.id, t.expires_at);
      else await this.applyResult(p, { ...this.fieldsOf({ ...j, vnp_ResponseCode: st }), txnRef: t.merchant_ref, paid: false });
    } else if (j.vnp_ResponseCode === '91') {
      await this.expireIfDue(t.id, t.expires_at); // cổng không có giao dịch: khách chưa sang trả
    }
  }

  private async expireIfDue(id: bigint, expiresAt: Date) {
    if (expiresAt.getTime() < Date.now()) await this.db.paymentTransaction.updateMany({ where: { id, status: { in: ['created', 'pending'] } }, data: { status: 'expired', checkout_url: null } });
  }

  // ---------- hoàn tiền ngoại lệ (R7) ----------

  private async markRefunded(refundId: bigint, paymentTxnId: bigint, providerRef: string | null) {
    await this.db.$transaction(async (tx) => {
      await tx.paymentRefund.update({ where: { id: refundId }, data: { status: 'succeeded', completed_at: new Date(), provider_refund_ref: providerRef } });
      const txn = await tx.paymentTransaction.findUniqueOrThrow({ where: { id: paymentTxnId }, select: { payment_order_id: true } });
      await tx.$queryRaw`SELECT id FROM payment_orders WHERE id = ${txn.payment_order_id} FOR UPDATE`;
      const [left] = await tx.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM payment_transactions t LEFT JOIN payment_refunds f ON f.payment_txn_id = t.id
        WHERE t.payment_order_id = ${txn.payment_order_id} AND t.disposition IN ('late_payment', 'duplicate_payment') AND COALESCE(f.status, 'none') <> 'succeeded'`;
      if (left.n === 0) await tx.paymentOrder.updateMany({ where: { id: txn.payment_order_id, status: 'needs_refund' }, data: { status: 'refunded' } }); // đơn paid hoàn khoản dư vẫn paid
    });
  }

  async runRefund(refundId: bigint) {
    const claimed = await this.db.paymentRefund.updateMany({ where: { id: refundId, status: 'requested' }, data: { status: 'submitted' } });
    if (claimed.count !== 1) return;
    const r = await this.db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, include: { txn: true } });
    let p: Provider;
    try {
      p = await this.provider();
    } catch {
      await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'requested' } }); // chưa cấu hình cổng: job thử lại sau
      return;
    }
    if (p.kind === 'qr') return this.refundQr(p, refundId, r);
    const body = buildRefundBody({
      requestId: randomUUID().replace(/-/g, ''), version: p.version, tmnCode: p.tmn, secret: p.secret, txnRef: r.txn.merchant_ref, transactionDate: r.txn.created_at, ip: '127.0.0.1', now: new Date(),
      amountVnd: Number(r.amount_vnd), transactionNo: r.txn.provider_trans_no ?? '0', createBy: 'system_scheduler', reason: r.reason,
    });
    const resp = await this.callApi(p, body);
    if (resp.kind !== 'http') {
      await this.apiLog(p, { txnId: r.payment_txn_id, refundId, operation: 'refund', method: 'POST', req: body, ms: resp.ms, result: resp.kind === 'timeout' ? 'timeout' : 'network_error', error: resp.error });
      await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'needs_reconciliation', failure_message: 'Không rõ kết quả (hết thời gian chờ / lỗi mạng), cần đối soát với cổng.' } });
      return;
    }
    const j = resp.json ?? {};
    const sigOk = verifyApiResponse('refund', j, p.secret);
    await this.apiLog(p, { txnId: r.payment_txn_id, refundId, operation: 'refund', method: 'POST', status: resp.status, req: body, res: j, ms: resp.ms, result: !resp.json ? 'provider_error' : sigOk ? 'ok' : 'bad_signature' });
    if (!sigOk) {
      await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'needs_reconciliation', failure_message: 'Phản hồi hoàn tiền sai chữ ký.' } });
      return;
    }
    if (j.vnp_ResponseCode === '00') {
      await this.markRefunded(refundId, r.payment_txn_id, j.vnp_TransactionNo ?? null);
    } else {
      await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'failed', failure_message: `VNPAY từ chối (${j.vnp_ResponseCode ?? '?'}): ${j.vnp_Message ?? ''}`.slice(0, 500) } });
    }
  }

  // ---------- VNPAY-QR: thông báo thanh toán, đối soát CheckTrans, hoàn tiền ----------

  /** VNPAY gọi vào khi khách đã trả (đặc tả 4.2). Mã trả: 00 xong, 03 đơn đã thanh toán, 04 không thấy / lỗi, 06 sai chữ ký, 07 sai số tiền (kèm data.amount), 09 QR hết hạn, 10 IP không cho phép. Mã khác 00 = VNPAY hoàn tiền cho khách. */
  async qrNotify(b: qr.Dict, ip: string) {
    const res = (code: string, message: string, data?: object) => ({ code, message, ...(data ? { data } : {}) });
    // Chống dò checksum: một IP gửi sai chữ ký / sai IP quá 5 lần trong 15 phút thì bị từ chối tạm (VNPAY gọi đúng thì không bị tính).
    const limitKey = `vnpayqr-notify|${ip}`;
    try {
      assertNotLimited(limitKey);
    } catch {
      return res('10', 'Quá nhiều yêu cầu sai, thử lại sau');
    }
    let p: Provider;
    try {
      p = await this.qrProvider(process.env.ONLINE_PAYMENT_ENV ?? (process.env.NODE_ENV === 'production' ? 'production' : 'sandbox'));
    } catch {
      return res('04', 'Cổng thanh toán chưa được cấu hình');
    }
    const q = p.qr as QrCfg;
    const str = (k: string) => (b[k] == null ? '' : String(b[k]));
    const valid = qr.verifyNotify(b, q.notifySecret);
    const ipOk = q.notifyIps.length === 0 || q.notifyIps.includes(ip.replace(/^::ffff:/, ''));
    const { checksum: _c, mobile: _m, accountNo: _a, secretKey: _s, ...safe } = b;
    const ev = await this.db.paymentWebhookEvent.create({
      data: { provider_id: p.id, event_key: createHash('sha256').update([str('txnId'), str('qrTrace'), str('code')].join('|')).digest('hex'), signature_valid: valid && ipOk, payload: safe as object, result: valid && ipOk ? 'received' : 'rejected', error_text: !ipOk ? `IP ${ip} không nằm trong danh sách cho phép` : valid ? null : 'Sai checksum' },
    });
    if (!ipOk || !valid) recordFailure(limitKey);
    if (!ipOk) return res('10', 'IP không được truy cập');
    if (!valid) return res('06', 'sai thông tin xác thực');
    const f: Fields = { txnRef: str('txnId'), amountVnd: Math.round(Number(str('amount'))), paid: str('code') === '00', userCancelled: false, transNo: str('qrTrace') || null, channel: str('bankCode') || null, code: str('code'), message: str('message'), tmn: null, paidAt: qr.parsePayDate(str('payDate')) };
    const close = (result: 'processed' | 'ignored' | 'rejected' | 'error', txnId: bigint | null, error?: string) => this.db.paymentWebhookEvent.update({ where: { id: ev.id }, data: { payment_txn_id: txnId, result, processed_at: new Date(), error_text: error ?? null } }).catch(() => undefined);
    try {
      const t = await this.db.paymentTransaction.findUnique({ where: { provider_id_merchant_ref: { provider_id: p.id, merchant_ref: f.txnRef } }, include: { order: { select: { status: true } } } });
      const sameTerminal = !str('terminalId') || str('terminalId') === q.terminalId; // thông báo của terminal khác (không phải của mình) → coi như không thấy đơn
      if (!t || !sameTerminal || (str('merchantCode') && str('merchantCode') !== p.tmn)) { await close('ignored', t?.id ?? null, 'Không thấy lần thử thanh toán'); return res('04', 'Không tìm thấy đơn hàng', { txnId: f.txnRef }); }
      if (!f.paid) { await close('ignored', t.id, `VNPAY báo trừ tiền không thành công (${f.code})`); return res('04', 'Giao dịch trừ tiền không thành công', { txnId: f.txnRef }); }
      // qrTrace là số trace duy nhất của VNPAY: đã gắn cho lần thử KHÁC thì thông báo này là giả / lặp sai, không áp.
      const trace = f.transNo ? await this.db.paymentTransaction.findFirst({ where: { provider_id: p.id, provider_trans_no: f.transNo, id: { not: t.id } }, select: { id: true } }) : null;
      if (trace) { await close('rejected', t.id, `qrTrace ${f.transNo} đã gắn cho giao dịch khác`); return res('04', 'qrTrace đã được dùng cho giao dịch khác', { txnId: f.txnRef }); }
      if (t.status === 'succeeded' || t.order.status === 'paid') { await close('ignored', t.id, 'Đơn đã thanh toán'); return res('03', 'Đơn hàng đã được thanh toán', { txnId: f.txnRef }); }
      if (f.amountVnd !== Number(t.amount_vnd)) { await this.applyResult(p, f); await close('rejected', t.id, `VNPAY báo ${f.amountVnd}, đơn ${t.amount_vnd}`); return res('07', 'số tiền không chính xác', { amount: String(t.amount_vnd) }); }
      if (t.order.status !== 'awaiting_payment' || t.expires_at.getTime() < Date.now()) { await close('rejected', t.id, 'QR hết hạn / đơn đã đóng: không nhận, để VNPAY hoàn tiền cho khách'); return res('09', 'QR hết hạn thanh toán', { txnId: f.txnRef }); }
      await this.applyResult(p, f);
      const after = await this.db.paymentTransaction.findUniqueOrThrow({ where: { id: t.id }, select: { disposition: true } });
      await close('processed', t.id);
      if (after.disposition === 'duplicate_payment') return res('03', 'Đơn hàng đã được thanh toán', { txnId: f.txnRef });
      if (after.disposition === 'late_payment') return res('09', 'QR hết hạn thanh toán', { txnId: f.txnRef });
      return res('00', 'đặt hàng thành công', { txnId: f.txnRef });
    } catch (e) {
      await close('error', null, (e as Error).message.slice(0, 500));
      this.log.error(`Thông báo VNPAY-QR lỗi xử lý: ${(e as Error).message}`);
      return res('05', 'đơn hàng đang được xử lí', { txnId: f.txnRef }); // VNPAY sẽ gọi lại / đối soát
    }
  }

  /** Hỏi CheckTrans kết quả một lần thử đang mở (thử cả ngày tạo và ngày hiện tại) rồi áp kết quả; hết hạn mà VNPAY không thấy thì đóng lần thử. */
  private async reconcileQr(p: Provider, t: { id: bigint; merchant_ref: string; created_at: Date; expires_at: Date }) {
    const q = p.qr as QrCfg;
    const days = [...new Set([qr.checkDate(t.created_at), qr.checkDate(new Date())])];
    for (const day of days) {
      const payDate = day === qr.checkDate(t.created_at) ? t.created_at : new Date();
      const body = qr.buildCheckTransBody({ secret: q.checkSecret, merchantCode: p.tmn, terminalId: q.terminalId, txnId: t.merchant_ref, payDate });
      const r = await this.callApi(p, body as Params, q.checkPath);
      if (r.kind !== 'http') {
        await this.apiLog(p, { txnId: t.id, operation: 'query_payment', method: 'POST', req: { txn_id: t.merchant_ref, pay_date: day }, ms: r.ms, result: r.kind === 'timeout' ? 'timeout' : 'network_error', error: r.error });
        return;
      }
      const j = (r.json ?? null) as qr.Dict | null;
      const found = j?.code === '00';
      const sigOk = !found || (!!j && qr.verifyCheckTransResponse(j, q.checkSecret));
      await this.apiLog(p, { txnId: t.id, operation: 'query_payment', method: 'POST', status: r.status, req: { txn_id: t.merchant_ref, pay_date: day }, res: j ? { code: j.code, message: j.message } : undefined, ms: r.ms, result: !j ? 'provider_error' : sigOk ? 'ok' : 'bad_signature' });
      if (!j || !sigOk) return;
      if (found) {
        await this.applyResult(p, { txnRef: t.merchant_ref, amountVnd: Math.round(Number(j.debitAmount)), paid: true, userCancelled: false, transNo: j.qrTrace == null ? null : String(j.qrTrace), channel: j.bankCode == null ? null : String(j.bankCode), code: '00', message: String(j.message ?? ''), tmn: null, paidAt: qr.parsePayDate(String(j.payDate ?? '')) });
        return;
      }
      if (j.code === '04') { // giao dịch thất bại
        await this.db.paymentTransaction.updateMany({ where: { id: t.id, status: { in: ['created', 'pending'] } }, data: { status: 'failed', failure_code: '04', failure_message: String(j.message ?? '').slice(0, 300), checkout_url: null, confirmed_at: new Date() } });
        return;
      }
      if (j.code !== '01') return; // 05 / 08 nghi vấn, 99 lỗi: để lần đối soát sau
    }
    await this.expireIfDue(t.id, t.expires_at); // cả hai ngày đều "không tìm thấy": khách chưa trả
  }

  /** Hoàn tiền qua MerchantRefund (checksum nối liền, secretKey ở đầu). Hoàn toàn phần khi hoàn đủ số tiền giao dịch, ngược lại hoàn một phần. */
  private async refundQr(p: Provider, refundId: bigint, r: { reason: string; amount_vnd: bigint; payment_txn_id: bigint; txn: { merchant_ref: string; amount_vnd: bigint; provider_trans_no: string | null; confirmed_at: Date | null; created_at: Date } }) {
    const q = p.qr as QrCfg;
    if (!r.txn.provider_trans_no) {
      await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'failed', failure_message: 'Giao dịch chưa có số trace VNPAY (qrTrace), không hoàn được.' } });
      return;
    }
    const body = qr.buildRefundBody({
      secret: q.refundSecret, merchantCode: p.tmn, qrTrace: r.txn.provider_trans_no, payTxnId: r.txn.merchant_ref, refundTxnId: String(refundId), typeRefund: r.amount_vnd === r.txn.amount_vnd ? '1' : '2',
      amountVnd: Number(r.amount_vnd), payDate: r.txn.confirmed_at ?? r.txn.created_at, content: r.reason.slice(0, 100),
    });
    const resp = await this.callApi(p, body as Params, q.refundPath);
    const logReq = { refund_txn_id: String(refundId), amount_vnd: String(r.amount_vnd), pay_txn_id: r.txn.merchant_ref };
    if (resp.kind !== 'http') {
      await this.apiLog(p, { txnId: r.payment_txn_id, refundId, operation: 'refund', method: 'POST', req: logReq, ms: resp.ms, result: resp.kind === 'timeout' ? 'timeout' : 'network_error', error: resp.error });
      await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'needs_reconciliation', failure_message: 'Không rõ kết quả (hết thời gian chờ / lỗi mạng), cần đối soát với cổng.' } });
      return;
    }
    const j = (resp.json ?? {}) as qr.Dict;
    const code = qr.refundCode(j);
    const sigOk = qr.verifyRefundResponse(j);
    await this.apiLog(p, { txnId: r.payment_txn_id, refundId, operation: 'refund', method: 'POST', status: resp.status, req: logReq, res: { code, message: j.resDesc ?? j.message }, ms: resp.ms, result: !resp.json ? 'provider_error' : sigOk ? 'ok' : 'bad_signature' });
    if (!sigOk) {
      await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'needs_reconciliation', failure_message: `Phản hồi hoàn tiền sai chữ ký hoặc thiếu (mã ${code || '?'}), cần đối soát với cổng.`.slice(0, 500) } });
      return;
    }
    if (code === '00') await this.markRefunded(refundId, r.payment_txn_id, j.qrTraceRefund == null ? null : String(j.qrTraceRefund));
    else await this.db.paymentRefund.update({ where: { id: refundId }, data: { status: 'failed', failure_message: `VNPAY từ chối (${code || '?'}): ${String(j.resDesc ?? j.message ?? '')}`.slice(0, 500) } });
  }

  // ---------- job nền ----------

  private async jobs() {
    if (this.running) return;
    this.running = true;
    try {
      await this.expireDue();
      // Đối soát: lần thử đang mở đã quá hạn hoặc treo quá 2 phút, chưa hỏi cổng trong 1 phút qua.
      const pend = await this.db.$queryRaw<{ id: bigint }[]>`
        SELECT id FROM payment_transactions WHERE status IN ('created', 'pending') AND (expires_at < now() OR created_at < now() - interval '2 minutes') AND (last_polled_at IS NULL OR last_polled_at < now() - interval '1 minute') ORDER BY id LIMIT 20`;
      for (const x of pend) await this.reconcileTxn(x.id).catch((e: Error) => this.log.warn(`QueryDr lỗi: ${e.message}`));
      for (const r of await this.db.paymentRefund.findMany({ where: { status: 'requested' }, select: { id: true }, take: 20 })) await this.runRefund(r.id).catch((e: Error) => this.log.warn(`Hoàn tiền lỗi: ${e.message}`));
      if (Date.now() - this.lastPurge > 3_600_000) {
        this.lastPurge = Date.now();
        await this.purge();
      }
    } catch (e) {
      this.log.warn(`Job online lỗi: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Dọn dữ liệu quá hạn lưu (T5): sự kiện ghế, nhật ký API, lượt chọn tạm hết hạn, phiên khách không còn đơn nào tham chiếu. */
  async purge() {
    const st = await loadOnlineSettings(this.db);
    await this.db.$executeRaw`DELETE FROM seat_events WHERE created_at < now() - make_interval(days => ${st.online_seat_event_retention_days}::int)`;
    await this.db.$executeRaw`DELETE FROM payment_api_logs WHERE created_at < now() - make_interval(days => ${st.online_api_log_retention_days}::int)`;
    await this.db.$executeRaw`DELETE FROM seat_holds WHERE expires_at < now() - interval '1 hour'`;
    await this.db.$executeRaw`
      DELETE FROM guest_sessions g WHERE g.expires_at < now() - make_interval(days => ${st.online_guest_session_retention_days}::int)
        AND NOT EXISTS (SELECT 1 FROM payment_orders o WHERE o.guest_session_id = g.id)`;
  }

  // ---------- nhân viên: trang đơn online (R19, T6) ----------

  async adminList(q: AdminOrdersQuery) {
    const s = blank(q.q);
    const status = q.status && ['awaiting_payment', 'paid', 'expired', 'cancelled', 'needs_refund', 'refunded'].includes(q.status) ? q.status : null;
    if (q.status && !status) throw invalid('VALIDATION_ERROR', 'Trạng thái đơn không hợp lệ.');
    const like = s ? `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const where = `($1::text IS NULL OR o.status = $1) AND ($2::text IS NULL OR o.order_code ILIKE $2 OR o.contact_name ILIKE $2 OR o.contact_phone ILIKE $2 OR EXISTS (SELECT 1 FROM tickets x WHERE x.payment_order_id = o.id AND x.ticket_no ILIKE $2))`;
    const [{ n }] = await this.db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM payment_orders o WHERE ${where}`, status, like);
    const rows = await this.db.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT o.id, o.order_code, o.status, o.total_amount_vnd, o.contact_name, o.contact_phone, o.contact_email, o.trip_id, tr.name AS trip_name, tr.trip_date, tr.departure_time,
              (SELECT count(*)::int FROM tickets x WHERE x.payment_order_id = o.id) AS ticket_count, o.created_at, o.paid_at, o.closed_at, o.cancel_reason,
              (SELECT min(x.hold_expires_at) FROM tickets x WHERE x.payment_order_id = o.id AND x.status = 'hold') AS hold_expires_at
       FROM payment_orders o JOIN trips tr ON tr.id = o.trip_id WHERE ${where} ORDER BY o.id DESC LIMIT $3::int OFFSET $4::int`,
      status, like, q.limit ?? 20, q.offset ?? 0,
    );
    return {
      total: n,
      items: rows.map((r) => ({
        id: Number(r.id), order_code: r.order_code, status: r.status, total_amount_vnd: Number(r.total_amount_vnd), contact_name: r.contact_name, contact_phone: r.contact_phone, contact_email: r.contact_email,
        trip_id: Number(r.trip_id), trip_name: r.trip_name, depart_date: ymd(r.trip_date as Date), depart_time: HHMM(r.departure_time as Date), ticket_count: r.ticket_count,
        created_at: iso(r.created_at as Date), paid_at: iso(r.paid_at as Date | null), closed_at: iso(r.closed_at as Date | null), cancel_reason: r.cancel_reason, hold_expires_at: iso(r.hold_expires_at as Date | null),
      })),
    };
  }

  async adminOne(id: bigint) {
    const o = await this.db.paymentOrder.findUnique({ where: { id } });
    if (!o) throw notFound('Không tìm thấy đơn.');
    const [tickets, txns, trip] = await Promise.all([
      this.db.ticket.findMany({ where: { payment_order_id: o.id }, orderBy: { id: 'asc' } }),
      this.db.paymentTransaction.findMany({ where: { payment_order_id: o.id }, orderBy: { id: 'asc' }, include: { refund: true } }),
      this.db.trip.findUniqueOrThrow({ where: { id: o.trip_id } }),
    ]);
    const txnIds = txns.map((t) => t.id);
    const zalo = await this.db.zaloMessage.findMany({ where: { payment_order_id: o.id, kind: 'ticket' }, orderBy: { id: 'asc' } }); // không gồm OTP (OTP không gắn đơn)
    const [hooks, logs] = await Promise.all([
      this.db.paymentWebhookEvent.findMany({ where: { payment_txn_id: { in: txnIds } }, orderBy: { id: 'asc' } }),
      this.db.paymentApiLog.findMany({ where: { payment_txn_id: { in: txnIds } }, orderBy: { id: 'asc' } }),
    ]);
    const seatRows = tickets.length ? await this.db.tripSeat.findMany({ where: { ticket_id: { in: tickets.map((t) => t.id) } }, select: { ticket_id: true, seat_code: true } }) : [];
    const sids = [o.pickup_station_id, o.dropoff_station_id].filter((x): x is bigint => x != null);
    const sname = new Map<bigint | null, string>((sids.length ? await this.db.station.findMany({ where: { id: { in: sids } }, select: { id: true, name: true } }) : []).map((x) => [x.id, x.name]));
    return {
      pickup_name: sname.get(o.pickup_station_id) ?? null, shuttle_pickup_name: tickets[0]?.pickup_stop_id == null ? null : tickets[0].pickup_address, shuttle_dropoff_name: tickets[0]?.dropoff_stop_id == null ? null : tickets[0].dropoff_address, dropoff_name: sname.get(o.dropoff_station_id) ?? null,
      id: Number(o.id), order_code: o.order_code, status: o.status, total_amount_vnd: Number(o.total_amount_vnd), contact_name: o.contact_name, contact_phone: o.contact_phone, contact_email: o.contact_email,
      client_ip: o.client_ip, cancel_reason: o.cancel_reason, created_at: iso(o.created_at), paid_at: iso(o.paid_at), closed_at: iso(o.closed_at), customer_id: num(o.customer_id),
      zalo_status: zalo.at(-1)?.status ?? 'none',
      zalo_messages: zalo.map((z) => ({ id: Number(z.id), status: z.status, resend: z.resend, attempts: z.attempts, error_code: z.error_code, error_text: z.error_text, sent_at: iso(z.sent_at), created_at: iso(z.created_at) })),
      trip: { id: Number(trip.id), name: trip.name, depart_date: ymd(trip.trip_date), depart_time: HHMM(trip.departure_time) },
      tickets: tickets.map((t) => ({ ticket_id: Number(t.id), ticket_no: t.ticket_no, status: t.status, unit_price: t.unit_price, seat_codes: seatRows.filter((s) => s.ticket_id === t.id).map((s) => s.seat_code), hold_expires_at: iso(t.hold_expires_at), pickup_name: t.first_stop, dropoff_name: t.last_stop })),
      transactions: txns.map((t) => ({
        id: Number(t.id), merchant_ref: t.merchant_ref, provider_trans_no: t.provider_trans_no, amount_vnd: Number(t.amount_vnd), status: t.status, disposition: t.disposition, pay_channel: t.pay_channel, expires_at: iso(t.expires_at),
        failure_code: t.failure_code, failure_message: t.failure_message, return_seen_at: iso(t.return_seen_at), last_polled_at: iso(t.last_polled_at), created_at: iso(t.created_at), confirmed_at: iso(t.confirmed_at),
        refund: t.refund ? { id: Number(t.refund.id), amount_vnd: Number(t.refund.amount_vnd), status: t.refund.status, origin: t.refund.origin, reason: t.refund.reason, failure_message: t.refund.failure_message, requested_at: iso(t.refund.requested_at), completed_at: iso(t.refund.completed_at) } : null,
      })),
      webhook_events: hooks.map((h) => ({ id: Number(h.id), payment_txn_id: num(h.payment_txn_id), signature_valid: h.signature_valid, result: h.result, error_text: h.error_text, received_at: iso(h.received_at), processed_at: iso(h.processed_at), payload: h.payload })),
      api_logs: logs.map((l) => ({ id: Number(l.id), payment_txn_id: num(l.payment_txn_id), refund_id: num(l.refund_id), operation: l.operation, http_status: l.http_status, duration_ms: l.duration_ms, result: l.result, error_text: l.error_text, created_at: iso(l.created_at), request_body: l.request_body, response_body: l.response_body })),
    };
  }
}

@Controller('public')
export class OnlinePublicController {
  constructor(private readonly s: OnlineService, private readonly db: PrismaService) {}

  /** Cấp phiên khách (cookie HttpOnly) — frontend gọi khi mở trang đặt vé nếu chưa có. */
  @Public() @Post('session') @HttpCode(204)
  async session(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await ensureGuest(this.db, req, res, await loadOnlineSettings(this.db));
  }

  @Public() @Post('trips/:id/seat-picks') @HttpCode(200)
  async pick(@Req() req: Request, @Param('id') id: string, @Body() b: PickBody) {
    return this.s.pick(await requireGuest(this.db, req), idParam(id, 'Chuyến'), b);
  }

  @Public() @Delete('trips/:id/seat-picks')
  async unpick(@Req() req: Request, @Param('id') id: string, @Body() b: UnpickBody) {
    return this.s.unpick(await requireGuest(this.db, req), idParam(id, 'Chuyến'), b ?? {});
  }

  /** Đặt vé theo hợp đồng frontend hiện có (POST /public/bookings): tạo đơn giữ chỗ và trả vé dạng BookedTicket + order_code. Thanh toán VNPAY dùng payment-orders/:code/pay. */
  @Public() @Post('bookings') @HttpCode(201)
  async book(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() b: BookingBody) {
    const cust = await requireCustomer(this.db, req); // C35: đặt vé online bắt buộc đăng nhập (401 LOGIN_REQUIRED)
    const guest = await ensureGuest(this.db, req, res, await loadOnlineSettings(this.db));
    return this.s.bookCompat(guest, cust, b);
  }

  @Public() @Post('payment-orders') @HttpCode(201)
  async create(@Req() req: Request, @Body() b: OrderBody) {
    return this.s.createOrder(await requireGuest(this.db, req), await requireCustomer(this.db, req), b);
  }

  /** Người gọi pay / cancel: khách đăng nhập (chủ đơn) hoặc, với đơn cũ không chủ, phiên khách tạo đơn. Không có cả hai → 401. */
  private async who(req: Request): Promise<Who> {
    const [g, c] = [await readGuest(this.db, req), await readCustomer(this.db, req)];
    if (!g && !c) throw new ApiError(401, 'LOGIN_REQUIRED', 'Vui lòng đăng nhập để thao tác với đơn.');
    return { guestId: g?.id ?? null, customerId: c?.customerId ?? null, ip: clientIp(req) };
  }

  @Public() @Post('payment-orders/:code/pay') @HttpCode(200)
  async pay(@Req() req: Request, @Param('code') code: string) {
    return this.s.startPayment(await this.who(req), code);
  }

  @Public() @Post('payment-orders/:code/cancel') @HttpCode(200)
  async cancel(@Req() req: Request, @Param('code') code: string) {
    return this.s.cancel(await this.who(req), code);
  }

  @Public() @Get('payment-orders/:code')
  order(@Req() req: Request, @Param('code') code: string, @Query('phone') phone?: string) {
    return this.s.getOrder(req, code, phone);
  }
}

@Controller('payments/vnpay')
export class VnpayController {
  constructor(private readonly s: OnlineService) {}

  // IPN: VNPAY gọi GET (mặc định) hoặc POST; luôn trả JSON { RspCode, Message } với HTTP 200.
  @Public() @Get('ipn') @HttpCode(200) ipnGet(@Query() q: Params) { return this.s.ipn(q); }
  @Public() @Post('ipn') @HttpCode(200) ipnPost(@Body() b: Params, @Query() q: Params) { return this.s.ipn({ ...q, ...b }); }

  @Public() @Get('return')
  async ret(@Query() q: Params, @Res() res: Response) {
    res.redirect(302, await this.s.returnUrl(q));
  }
}

@Controller('payments/vnpay-qr')
export class VnpayQrController {
  constructor(private readonly s: OnlineService) {}

  // VNPAY-QR (MMS) gọi POST JSON khi khách đã trả; luôn trả HTTP 200 kèm { code, message, data? }.
  @Public() @Post('notify') @HttpCode(200)
  notify(@Req() req: Request, @Body() b: Record<string, unknown>) { return this.s.qrNotify(b ?? {}, clientIp(req)); }
}

@Controller('admin/online-orders')
export class OnlineAdminController {
  constructor(private readonly s: OnlineService) {}

  @RequirePermission('view_online_orders') @Get()
  async list(@Query() q: AdminOrdersQuery, @Res({ passthrough: true }) res: Response) {
    const { items, total } = await this.s.adminList(q);
    res.setHeader('X-Total-Count', String(total));
    return items;
  }

  @RequirePermission('view_online_orders') @Get(':id')
  one(@Param('id') id: string) { return this.s.adminOne(idParam(id, 'Đơn')); }
}
