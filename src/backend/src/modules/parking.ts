// Giữ xe (Plan/ERD_GiuXe, BACKEND_TODO C25): bảng giá theo khoảng ngày (singleton) + phiếu giữ xe kèm bản CHỤP bảng giá lúc nhận xe.
// Hợp đồng JSON theo frontend entities/parking/api/parkingApi.ts. Tiền là số nguyên ĐỒNG; thời điểm là epoch ms (phiếu) / ISO (updated_at bảng giá).
// Quyền: access_parking (xem, nhận xe, trả xe), manage_parking_rates (sửa bảng giá). Admin gốc có mọi quyền qua effectivePermissions.
// Backend cấp ticket_code (GX- + 8 hex hoa), chụp bảng giá vào phiếu lúc nhận xe và TÍNH tiền lúc trả xe; không tin số tiền client gửi.
import { Body, Controller, Get, HttpCode, Injectable, Param, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Db, PrismaService } from '../prisma.service';
import { ActivityService } from '../common/activity';
import { ApiError, conflict, forbidden, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { MAX_BANDS, MAX_DAY, MAX_VND, PLATE_REQUIRED_TYPES, bandFor, bandsError, chargedDays, plateKey, quote } from '../common/parking-rules';

const PAGE_MAX = 200;

class BandBody {
  @IsInt() @Min(1) @Max(MAX_DAY) from_day: number;
  @IsInt() @Min(1) @Max(MAX_DAY) through_day: number;
  @IsInt() @Min(0) @Max(MAX_VND) daily_rate_vnd: number;
  @IsOptional() @IsInt() @Min(0) @Max(MAX_VND) discount_vnd?: number;
}
class RatesBody {
  @IsArray() @ArrayMaxSize(MAX_BANDS) @ValidateNested({ each: true }) @Type(() => BandBody) bands: BandBody[];
  /** updated_at đọc lần trước (ISO); null khi chưa có bảng giá. Khác bản đang lưu → 409 STALE. */
  @IsOptional() @IsString() @MaxLength(40) expected_updated_at?: string | null;
}
class ReceiveBody {
  @IsString() @MaxLength(50) vehicle_type: string;
  @IsOptional() @IsString() @MaxLength(20) license_plate?: string | null;
  @IsOptional() @IsString() @MaxLength(120) customer_name?: string | null;
  @IsOptional() @Matches(/^[0-9+\-.() ]{0,30}$/, { message: 'Số điện thoại không hợp lệ.' }) phone?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}
class ReturnBody {
  @IsInt() @Min(1) @Max(MAX_DAY) expected_charged_days: number;
}
class ListQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(PAGE_MAX) limit?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1_000_000) offset?: number;
}

type BandRow = { band_order: number; from_day: number; through_day: number; daily_rate_vnd: number; discount_vnd: number };
type TicketRow = {
  ticket_code: string; vehicle_type: string; license_plate: string | null; customer_name: string | null; phone: string | null; note: string | null;
  received_at_epoch_ms: number; received_by_name: string | null; checkout_at_epoch_ms: number | null; returned_by_name: string | null;
  charged_days: number | null; subtotal_vnd: number | null; discount_vnd: number | null; total_vnd: number | null;
};

const blank = (s: string | null | undefined) => (s ?? '').trim();
const orNull = (s: string | null | undefined) => blank(s) || null;
const newCode = () => `GX-${randomBytes(4).toString('hex').toUpperCase()}`;
// Raw query vi phạm unique (23505): trong luồng nhận xe chỉ có chỉ mục biển số và khóa chính mã phiếu (mã đã kiểm trước), nên 23505 = hai người nhận cùng biển số cùng lúc.
const isPlateRace = (e: unknown) => String((e as { message?: string })?.message ?? '').includes('23505');

// Nghiệp vụ Giữ xe: bảng giá, nhận xe (chụp giá), trả xe (tính tiền), danh sách phiếu.
@Injectable()
export class ParkingService {
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  private who = (ctx: AuthCtx) => ({ userId: ctx.userId, username: ctx.username, sessionId: ctx.sessionId, ip: ctx.ip, userAgent: ctx.userAgent });
  private has = (ctx: AuthCtx, key: string) => ctx.isAdmin || ctx.permissions.includes(key);
  private need(ctx: AuthCtx, key: string) {
    if (!this.has(ctx, key)) throw forbidden(`Bạn không có quyền thực hiện thao tác này (cần ${key}).`);
  }

  // ---------- bảng giá ----------

  private async bandsOfConfig(db: Db): Promise<BandRow[]> {
    return db.$queryRaw<BandRow[]>`SELECT band_order, from_day, through_day, daily_rate_vnd::float8 AS daily_rate_vnd, discount_vnd::float8 AS discount_vnd FROM parking_config_bands WHERE config_id = 1 ORDER BY band_order`;
  }

  /** GET /admin/parking/rates: chưa thiết lập thì bands = [] và updated_at = null. Xem bảng giá cần access_parking (hoặc manage_parking_rates). */
  async getRates(ctx: AuthCtx, db: Db = this.db) {
    if (!this.has(ctx, 'access_parking') && !this.has(ctx, 'manage_parking_rates')) this.need(ctx, 'access_parking');
    const [c] = await db.$queryRaw<{ updated_at: Date; updated_by_name: string | null }[]>`
      SELECT c.updated_at, COALESCE(e.full_name, u.display_name, u.username::text) AS updated_by_name
      FROM parking_rate_config c LEFT JOIN users u ON u.user_id = c.updated_by_user_id LEFT JOIN employees e ON e.id = u.employee_id WHERE c.config_id = 1`;
    return { updated_at: c ? c.updated_at.toISOString() : null, updated_by_name: c?.updated_by_name ?? null, bands: c ? await this.bandsOfConfig(db) : [] };
  }

  /** PUT /admin/parking/rates: thay toàn bộ các khoảng theo thứ tự mảng (band_order = vị trí). 409 STALE nếu expected_updated_at khác bản đang lưu. */
  async saveRates(ctx: AuthCtx, b: RatesBody) {
    this.need(ctx, 'manage_parking_rates');
    const bands = b.bands.map((x) => ({ from_day: x.from_day, through_day: x.through_day, daily_rate_vnd: x.daily_rate_vnd, discount_vnd: x.discount_vnd ?? 0 }));
    const err = bandsError(bands);
    if (err) throw invalid('VALIDATION_ERROR', err);
    const expected = b.expected_updated_at ? new Date(b.expected_updated_at) : null;
    if (expected && Number.isNaN(expected.getTime())) throw invalid('VALIDATION_ERROR', 'expected_updated_at không hợp lệ.');
    const stale = () => conflict('STALE', 'Bảng giá vừa được người khác thay đổi, vui lòng tải lại rồi sửa lại.');
    try {
      await this.db.$transaction(async (tx) => {
        const [cur] = await tx.$queryRaw<{ updated_at: Date }[]>`SELECT updated_at FROM parking_rate_config WHERE config_id = 1 FOR UPDATE`;
        if (cur && (!expected || expected.getTime() !== cur.updated_at.getTime())) throw stale();
        if (!cur && expected) throw stale();
        const before = cur ? await this.bandsOfConfig(tx) : [];
        const now = new Date();
        if (cur) await tx.$executeRaw`UPDATE parking_rate_config SET updated_by_user_id = ${ctx.userId}::uuid, updated_at = ${now} WHERE config_id = 1`;
        else await tx.$executeRaw`INSERT INTO parking_rate_config (config_id, created_by_user_id, updated_by_user_id, created_at, updated_at) VALUES (1, ${ctx.userId}::uuid, ${ctx.userId}::uuid, ${now}, ${now})`;
        await tx.$executeRaw`DELETE FROM parking_config_bands WHERE config_id = 1`;
        for (const [i, x] of bands.entries()) {
          await tx.$executeRaw`INSERT INTO parking_config_bands (config_id, band_order, from_day, through_day, daily_rate_vnd, discount_vnd) VALUES (1, ${i + 1}, ${x.from_day}, ${x.through_day}, ${x.daily_rate_vnd}, ${x.discount_vnd})`;
        }
        await this.activity.log(this.who(ctx), { category: 'admin', event_type: 'update', entity: 'parking_rates', summary: `Sửa bảng giá Giữ xe (${bands.length} khoảng)`, detail: { before, after: bands } }, tx);
      });
    } catch (e) {
      if (e instanceof ApiError) throw e;
      if (String((e as Error).message).includes('parking_rate_config_pkey')) throw stale(); // hai người cùng tạo bảng giá đầu tiên
      throw e;
    }
    return this.getRates(ctx);
  }

  // ---------- phiếu ----------

  private async attachBands(db: Db, rows: TicketRow[]) {
    const codes = rows.map((r) => r.ticket_code);
    const bands = codes.length
      ? await db.$queryRaw<(BandRow & { ticket_code: string })[]>`SELECT ticket_code, band_order, from_day, through_day, daily_rate_vnd::float8 AS daily_rate_vnd, discount_vnd::float8 AS discount_vnd FROM ticket_band_snapshots WHERE ticket_code = ANY(${codes}::text[]) ORDER BY ticket_code, band_order`
      : [];
    return rows.map((r) => ({ ...r, bands: bands.filter((x) => x.ticket_code === r.ticket_code).map(({ ticket_code: _t, ...x }) => x) }));
  }

  private ticketSelect = Prisma.sql`
    SELECT t.ticket_code, t.vehicle_type, t.license_plate, t.customer_name, t.phone, t.note, t.received_at_epoch_ms::float8 AS received_at_epoch_ms,
           COALESCE(re.full_name, ru.display_name, ru.username::text) AS received_by_name, t.checkout_at_epoch_ms::float8 AS checkout_at_epoch_ms,
           COALESCE(te.full_name, tu.display_name, tu.username::text) AS returned_by_name, t.charged_days, t.subtotal_vnd::float8 AS subtotal_vnd,
           t.discount_vnd::float8 AS discount_vnd, t.total_vnd::float8 AS total_vnd
    FROM parking_tickets t JOIN users ru ON ru.user_id = t.received_by_user_id LEFT JOIN employees re ON re.id = ru.employee_id
    LEFT JOIN users tu ON tu.user_id = t.returned_by_user_id LEFT JOIN employees te ON te.id = tu.employee_id`;

  private async oneTicket(db: Db, code: string) {
    const rows = await db.$queryRaw<TicketRow[]>`${this.ticketSelect} WHERE t.ticket_code = ${code}`;
    if (!rows.length) throw notFound('Không tìm thấy phiếu giữ xe.');
    return (await this.attachBands(db, rows))[0];
  }

  /** GET /admin/parking/tickets?q&status&limit&offset: mới nhất trước. total theo q + status; parked_count / returned_count chỉ theo q. */
  async list(ctx: AuthCtx, q: ListQuery) {
    this.need(ctx, 'access_parking');
    if (q.status && q.status !== 'parked' && q.status !== 'returned') throw invalid('VALIDATION_ERROR', 'Trạng thái không hợp lệ (parked | returned).');
    const limit = q.limit ?? 20;
    const offset = q.offset ?? 0;
    const text = blank(q.q);
    const parts = [Prisma.sql`TRUE`];
    if (text) {
      const like = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
      const key = plateKey(text);
      const digits = text.replace(/\D/g, '');
      const any = [Prisma.sql`t.ticket_code ILIKE ${like}`, Prisma.sql`t.customer_name ILIKE ${like}`];
      if (key) any.push(Prisma.sql`regexp_replace(upper(t.license_plate), '[^A-Z0-9]', '', 'g') LIKE ${`%${key}%`}`);
      if (digits) any.push(Prisma.sql`regexp_replace(t.phone, '\\D', '', 'g') LIKE ${`%${digits}%`}`);
      parts.push(Prisma.sql`(${Prisma.join(any, ' OR ')})`);
    }
    const base = Prisma.join(parts, ' AND ');
    const withStatus = q.status === 'parked' ? Prisma.sql`${base} AND t.checkout_at_epoch_ms IS NULL` : q.status === 'returned' ? Prisma.sql`${base} AND t.checkout_at_epoch_ms IS NOT NULL` : base;
    const [counts] = await this.db.$queryRaw<{ parked: number; returned: number }[]>`
      SELECT count(*) FILTER (WHERE t.checkout_at_epoch_ms IS NULL)::int AS parked, count(*) FILTER (WHERE t.checkout_at_epoch_ms IS NOT NULL)::int AS returned FROM parking_tickets t WHERE ${base}`;
    const [total] = await this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM parking_tickets t WHERE ${withStatus}`;
    const rows = await this.db.$queryRaw<TicketRow[]>`${this.ticketSelect} WHERE ${withStatus} ORDER BY t.received_at_epoch_ms DESC, t.ticket_code DESC LIMIT ${limit} OFFSET ${offset}`;
    return { items: await this.attachBands(this.db, rows), total: total.n, parked_count: counts.parked, returned_count: counts.returned };
  }

  /** POST /admin/parking/tickets: cấp mã, chụp bảng giá hiện hành, ghi người nhận từ phiên. 409 RATES_NOT_SET / PLATE_PARKED. */
  async receive(ctx: AuthCtx, b: ReceiveBody) {
    this.need(ctx, 'access_parking');
    const vehicleType = blank(b.vehicle_type);
    if (!vehicleType) throw invalid('VALIDATION_ERROR', 'Vui lòng chọn loại xe.');
    const plate = blank(b.license_plate).toUpperCase();
    if (PLATE_REQUIRED_TYPES.includes(vehicleType) && !plateKey(plate)) throw invalid('VALIDATION_ERROR', `Loại xe ${vehicleType} bắt buộc nhập biển số.`);
    try {
      const code = await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT config_id FROM parking_rate_config WHERE config_id = 1 FOR SHARE`; // bảng giá không đổi giữa lúc đọc và lúc chụp
        const bands = await this.bandsOfConfig(tx);
        if (!bands.length) throw conflict('RATES_NOT_SET', 'Chưa thiết lập bảng giá Giữ xe, chưa nhận xe được.');
        const key = plateKey(plate);
        if (key) {
          const [dup] = await tx.$queryRaw<{ ticket_code: string }[]>`SELECT ticket_code FROM parking_tickets WHERE checkout_at_epoch_ms IS NULL AND regexp_replace(upper(license_plate), '[^A-Z0-9]', '', 'g') = ${key} LIMIT 1`;
          if (dup) throw conflict('PLATE_PARKED', `Biển số ${plate} đang có phiếu giữ xe chưa trả (${dup.ticket_code}).`);
        }
        let ticketCode = newCode();
        while ((await tx.$queryRaw<unknown[]>`SELECT 1 FROM parking_tickets WHERE ticket_code = ${ticketCode}`).length) ticketCode = newCode();
        await tx.$executeRaw`
          INSERT INTO parking_tickets (ticket_code, vehicle_type, license_plate, customer_name, phone, note, received_at_epoch_ms, received_by_user_id)
          VALUES (${ticketCode}, ${vehicleType}, ${orNull(plate)}, ${orNull(b.customer_name)}, ${orNull(b.phone)}, ${orNull(b.note)}, ${Date.now()}, ${ctx.userId}::uuid)`;
        await tx.$executeRaw`INSERT INTO ticket_rate_snapshots (ticket_code) VALUES (${ticketCode})`;
        for (const x of bands) {
          await tx.$executeRaw`INSERT INTO ticket_band_snapshots (ticket_code, band_order, from_day, through_day, daily_rate_vnd, discount_vnd) VALUES (${ticketCode}, ${x.band_order}, ${x.from_day}, ${x.through_day}, ${x.daily_rate_vnd}, ${x.discount_vnd})`;
        }
        await this.activity.log(this.who(ctx), { category: 'admin', event_type: 'create', entity: 'parking_ticket', entity_id: ticketCode, summary: `Nhận xe giữ ${vehicleType}${plate ? ` ${plate}` : ''} (${ticketCode})`, detail: { vehicle_type: vehicleType, license_plate: orNull(plate) } }, tx);
        return ticketCode;
      });
      return await this.oneTicket(this.db, code);
    } catch (e) {
      if (isPlateRace(e)) throw conflict('PLATE_PARKED', `Biển số ${plate} đang có phiếu giữ xe chưa trả.`);
      throw e;
    }
  }

  /** POST /admin/parking/tickets/:code/return: tính số ngày, tạm tính, giảm, tổng từ BẢN CHỤP trên phiếu. 409 DAYS_CHANGED / ALREADY_RETURNED. */
  async giveBack(ctx: AuthCtx, code: string, b: ReturnBody) {
    this.need(ctx, 'access_parking');
    await this.db.$transaction(async (tx) => {
      const [t] = await tx.$queryRaw<{ received_at_epoch_ms: number; checkout_at_epoch_ms: number | null }[]>`SELECT received_at_epoch_ms::float8 AS received_at_epoch_ms, checkout_at_epoch_ms::float8 AS checkout_at_epoch_ms FROM parking_tickets WHERE ticket_code = ${code} FOR UPDATE`;
      if (!t) throw notFound('Không tìm thấy phiếu giữ xe.');
      if (t.checkout_at_epoch_ms != null) throw conflict('ALREADY_RETURNED', 'Phiếu này đã trả xe.');
      const now = Date.now();
      const days = chargedDays(t.received_at_epoch_ms, now);
      if (days !== b.expected_charged_days) throw conflict('DAYS_CHANGED', `Số ngày tính tiền đã đổi thành ${days} ngày (màn hình đang hiển thị ${b.expected_charged_days} ngày). Vui lòng kiểm tra lại số tiền rồi xác nhận.`);
      const bands = await tx.$queryRaw<BandRow[]>`SELECT band_order, from_day, through_day, daily_rate_vnd::float8 AS daily_rate_vnd, discount_vnd::float8 AS discount_vnd FROM ticket_band_snapshots WHERE ticket_code = ${code} ORDER BY band_order`;
      const band = bandFor(bands, days);
      if (!band) throw invalid('NO_BAND_COVERS', `Bản chụp bảng giá trên phiếu không có khoảng nào phủ ${days} ngày, chưa tính được tiền.`);
      const { subtotal, discount, total } = quote(band, days);
      await tx.$executeRaw`UPDATE parking_tickets SET checkout_at_epoch_ms = ${now}, returned_by_user_id = ${ctx.userId}::uuid, charged_days = ${days}, subtotal_vnd = ${subtotal}, discount_vnd = ${discount}, total_vnd = ${total} WHERE ticket_code = ${code}`;
      await this.activity.log(this.who(ctx), { category: 'admin', event_type: 'update', entity: 'parking_ticket', entity_id: code, summary: `Trả xe giữ ${code}: ${days} ngày, ${total.toLocaleString('vi-VN')} đ`, detail: { charged_days: days, subtotal_vnd: subtotal, discount_vnd: discount, total_vnd: total } }, tx);
    });
    return this.oneTicket(this.db, code);
  }
}

// Route /api/admin/parking/*. Quyền do service kiểm; decorator chỉ để guard biết route cần đăng nhập + ít nhất một khóa Giữ xe.
@Controller('admin/parking')
@RequirePermission('access_parking', 'manage_parking_rates')
export class ParkingController {
  constructor(private readonly parking: ParkingService) {}

  @Get('rates') rates(@Auth() ctx: AuthCtx) { return this.parking.getRates(ctx); }
  @Put('rates') @RequirePermission('manage_parking_rates') saveRates(@Auth() ctx: AuthCtx, @Body() b: RatesBody) { return this.parking.saveRates(ctx, b); }
  @Get('tickets') list(@Auth() ctx: AuthCtx, @Query() q: ListQuery) { return this.parking.list(ctx, q); }
  @Post('tickets') receive(@Auth() ctx: AuthCtx, @Body() b: ReceiveBody) { return this.parking.receive(ctx, b); }
  @Post('tickets/:code/return') @HttpCode(200) giveBack(@Auth() ctx: AuthCtx, @Param('code') code: string, @Body() b: ReturnBody) {
    if (!/^GX-[0-9A-F]{8}$/.test(code)) throw invalid('VALIDATION_ERROR', 'Mã phiếu không hợp lệ.');
    return this.parking.giveBack(ctx, code, b);
  }
}
