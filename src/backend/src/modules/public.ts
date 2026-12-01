// Trang KHÁCH HÀNG đặt vé online (Plan/ERD_KhachHang, BACKEND_TODO C29): API công khai /api/public/*, KHÔNG cần đăng nhập.
// Hợp đồng JSON theo frontend entities/storefront/api/storefrontApi.ts. Chỉ trả dữ liệu đang bật, không lộ xe / tài xế / khách khác.
// Vé online = vé `hold` kênh `online`, MỖI GHẾ MỘT VÉ cùng group_ticket_id (như Đặt vé quầy), người đặt = admin gốc + trạm hệ thống "Admin"; nhân viên bán / hủy như vé hold thường.
// Vé online giữ chỗ online_hold_hours (app_settings, mặc định 24h); quá hạn mà chưa thu tiền thì tự hủy nhả ghế (expireHolds: mỗi phút + trước mỗi lần đặt / xem ghế).
// Tuyến khớp mọi hướng ĐANG BẬT có tỉnh đi đứng trước tỉnh đến trên lộ trình (BD-SG-AG khớp SG→AG).
// ponytail: điểm trả chỉ là trạm đến cuối của tuyến, chưa cho trả ở tỉnh giữa lộ trình.
import { Body, Controller, Get, HttpCode, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Post, Put, Query, Req } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { Request } from 'express';
import { Db, PrismaService } from '../prisma.service';
import { ApiError, conflict, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, Public, RequirePermission, requestMeta } from '../common/auth';
import { PHONE_RE, departAt, isRealDate, normalizePhone } from '../common/booking-rules';
import { assertNotLimited, recordFailure } from '../common/rate-limit';
import { nextTicketNo, snapshotTicket, type Actor } from '../common/ticket-core';

const ADMIN_KEY = 'manage_hr'; // cài đặt trang khách: ai có quyền nhân sự
const DEFAULT_MAX_SEATS = 10;
const DEFAULT_HOLD_HOURS = 24;
const SETTING_KEYS = ['site_hotline', 'site_email', 'site_company_name', 'site_slogan', 'online_max_seats', 'online_hold_hours'];
const EXPIRE_EVERY_MS = 60_000;
const MAX_ID = Number.MAX_SAFE_INTEGER;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HHMM = (d: Date) => d.toISOString().slice(11, 16);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const blank = (s: string | null | undefined) => (s ?? '').trim();

class BookingBody {
  @IsInt() @Min(1) @Max(MAX_ID) trip_id: number;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsString({ each: true }) @MaxLength(20, { each: true }) seat_codes: string[];
  @IsInt() @Min(1) @Max(MAX_ID) pickup_station_id: number;
  @IsInt() @Min(1) @Max(MAX_ID) dropoff_station_id: number;
  @IsString() @MaxLength(200) passenger_name: string;
  @IsString() @MaxLength(30) phone: string;
  @IsOptional() @IsString() @MaxLength(200) email?: string | null;
  @IsOptional() @IsString() @MaxLength(500) note?: string | null;
}

class SiteSettingsBody {
  @IsOptional() @IsString() @MaxLength(50) hotline?: string;
  @IsOptional() @IsString() @MaxLength(200) email?: string;
  @IsOptional() @IsString() @MaxLength(200) company_name?: string;
  @IsOptional() @IsString() @MaxLength(300) slogan?: string;
  /** Số ghế tối đa một lần khách đặt online. */
  @IsOptional() @IsInt() @Min(1) @Max(60) max_seats?: number;
  /** Giờ giữ chỗ vé online trước khi tự nhả ghế. */
  @IsOptional() @IsInt() @Min(1) @Max(720) hold_hours?: number;
}

function intParam(v: string | undefined, label: string): bigint {
  if (!v || !/^\d{1,15}$/.test(v) || Number(v) < 1) throw invalid('VALIDATION_ERROR', `${label} không hợp lệ.`);
  return BigInt(v);
}

type StationChoice = { id: number; name: string; address: string; kind: string };

@Injectable()
export class PublicService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Public');
  private timer: NodeJS.Timeout | null = null;
  constructor(private readonly db: PrismaService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.expireHolds().catch((e: Error) => this.log.warn(`Nhả ghế quá hạn lỗi: ${e.message}`)), EXPIRE_EVERY_MS);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- cài đặt (admin) ----------

  private async settings() {
    const m = new Map((await this.db.appSetting.findMany({ where: { key: { in: SETTING_KEYS } } })).map((r) => [r.key, r.value]));
    const num = (k: string, d: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.floor(Number(m.get(k))) || d));
    return {
      hotline: m.get('site_hotline') ?? '', email: m.get('site_email') ?? '', company_name: m.get('site_company_name') ?? 'Huệ Nghĩa', slogan: m.get('site_slogan') ?? '',
      max_seats: num('online_max_seats', DEFAULT_MAX_SEATS, 1, 60), hold_hours: num('online_hold_hours', DEFAULT_HOLD_HOURS, 1, 720),
    };
  }
  getSettings = () => this.settings();
  async putSettings(userId: string, b: SiteSettingsBody) {
    const map: [keyof SiteSettingsBody, string][] = [['hotline', 'site_hotline'], ['email', 'site_email'], ['company_name', 'site_company_name'], ['slogan', 'site_slogan'], ['max_seats', 'online_max_seats'], ['hold_hours', 'online_hold_hours']];
    for (const [f, key] of map) {
      const v = b[f];
      if (v !== undefined) await this.db.appSetting.upsert({ where: { key }, update: { value: String(v).trim(), updated_by: userId }, create: { key, value: String(v).trim(), updated_by: userId } });
    }
    return this.settings();
  }

  /** Vé online còn hold, quá hạn, chưa thu tiền, phơi chưa khởi hành → hủy từng vé, nhả ghế (có dòng ghế hủy + lịch sử như hủy tay). */
  async expireHolds() {
    const due = await this.db.$queryRaw<{ id: bigint }[]>`
      SELECT t.id FROM tickets t JOIN trips tr ON tr.id = t.trip_id
      WHERE t.channel = 'online' AND t.status = 'hold' AND t.hold_expires_at < now() AND tr.status = 'open' AND NOT EXISTS (SELECT 1 FROM trip_manifests m WHERE m.trip_id = tr.id)
        AND NOT EXISTS (SELECT 1 FROM ticket_payments p WHERE p.ticket_id = t.id) ORDER BY t.id LIMIT 200`;
    const tripIds = new Set<string>();
    for (const { id } of due) {
      try {
        await this.db.$transaction(async (tx) => {
          const a = await this.onlineActor(tx);
          await tx.$queryRaw`SELECT id FROM tickets WHERE id = ${id} FOR UPDATE`;
          const t = await tx.ticket.findUniqueOrThrow({ where: { id } });
          if (t.status !== 'hold') return;
          const reason = 'Quá hạn giữ chỗ online';
          const seats = await tx.tripSeat.findMany({ where: { ticket_id: id }, select: { seat_code: true }, orderBy: { id: 'asc' } });
          for (const s of seats) await tx.seatCancellation.create({ data: { ticket_id: id, trip_id: t.trip_id, seat_code: s.seat_code, prev_status: 'hold', unit_price: t.unit_price, reason, cancelled_by: a.userId } });
          await tx.tripSeat.updateMany({ where: { ticket_id: id }, data: { ticket_id: null, qr_text: null } });
          await tx.ticket.update({ where: { id }, data: { status: 'cancelled', updated_at: new Date() } });
          const log = await tx.activityLog.create({
            data: { category: 'admin', event_type: 'cancel_seat', entity: 'ticket', entity_id: String(id), summary: `Tự hủy vé online ${t.ticket_no}: ${reason}`, detail: { trip_id: Number(t.trip_id), reason }, user_id: a.userId, username: a.ctx.username },
            select: { id: true },
          });
          await snapshotTicket(tx, a, id, 'cancel_seat', { log: log.id });
          tripIds.add(String(t.trip_id));
        });
      } catch (e) {
        this.log.warn(`Không nhả được vé ${id}: ${(e as Error).message}`);
      }
    }
    if (tripIds.size) await this.db.$executeRaw`SELECT pg_notify('seat_change', ${[...tripIds].join(',')})`;
  }

  // ---------- thông tin chung ----------

  async site() {
    const st = await this.settings();
    const offices = await this.db.station.findMany({ where: { active: true, is_system: false, address: { not: null } }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { name: true, address: true } });
    return {
      hotline: st.hotline, email: st.email, company_name: st.company_name, slogan: st.slogan,
      max_seats: st.max_seats, hold_hours: st.hold_hours, // trang khách giới hạn số ghế mỗi lần đặt và hiện hạn giữ chỗ theo cài đặt
      offices: offices.filter((o) => blank(o.address)).map((o) => ({ name: o.name, address: blank(o.address) })),
    };
  }

  async regions() {
    const rows = await this.db.region.findMany({ where: { active: true, is_system: false }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { id: true, name: true } });
    return rows.map((r) => ({ id: Number(r.id), name: r.name }));
  }

  /** Tuyến đang bật theo sort_order; min_price = giá thấp nhất trên các cặp trạm đi × trạm đến của tuyến. */
  async popularRoutes() {
    const rows = await this.db.$queryRaw<{ id: bigint; label: string; vehicle_type: string | null; from_region_id: bigint; to_region_id: bigint; from_name: string; to_name: string; min_price: number | null }[]>`
      SELECT r.id, r.label, r.vehicle_type, d.from_region_id, d.to_region_id, fr.name AS from_name, tr.name AS to_name,
             (SELECT min(sp.price) FROM station_prices sp JOIN vehicle_types vt ON vt.id = sp.vehicle_type_id AND vt.is_active AND vt.deleted_at IS NULL AND vt.scope = 'line'
               WHERE sp.from_station_id IN (SELECT station_id FROM route_from_stations WHERE route_id = r.id) AND sp.to_station_id IN (SELECT station_id FROM route_to_stations WHERE route_id = r.id))::int AS min_price
      FROM routes r JOIN directions d ON d.id = r.direction_id AND d.active
      JOIN regions fr ON fr.id = d.from_region_id AND fr.active AND NOT fr.is_system JOIN regions tr ON tr.id = d.to_region_id AND tr.active AND NOT tr.is_system
      WHERE r.active ORDER BY r.sort_order, r.id LIMIT 24`;
    return rows.map((r) => ({
      id: Number(r.id), label: r.label, from_region_id: Number(r.from_region_id), to_region_id: Number(r.to_region_id), from_name: r.from_name, to_name: r.to_name,
      min_price: r.min_price, vehicle_types: r.vehicle_type ? [r.vehicle_type] : [],
    }));
  }

  /** Điểm đón = trạm đi (main) + trạm trung chuyển nhận thêm (shuttle) của các tuyến đúng hướng; điểm trả = trạm đến của các tuyến đó. */
  async routeStations(q: Record<string, string | undefined>) {
    const from = intParam(q.from_region_id, 'Tỉnh đi'), to = intParam(q.to_region_id, 'Tỉnh đến');
    const all = await this.db.route.findMany({
      where: { active: true, direction: { active: true } },
      select: {
        direction: { select: { from_region_id: true, to_region_id: true, via: { select: { region_id: true }, orderBy: { seq: 'asc' } } } },
        from: { select: { station: true } }, pickup: { select: { station: true }, orderBy: { seq: 'asc' } }, to: { select: { station: true } },
      },
      orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
    });
    // Hướng khớp khi tỉnh đi đứng trước tỉnh đến trên lộ trình; hướng dài thì chỉ lấy trạm nằm đúng tỉnh khách chọn.
    const routes = all.flatMap((r) => {
      const path = [r.direction.from_region_id, ...r.direction.via.map((v) => v.region_id), r.direction.to_region_id];
      const i = path.indexOf(from), j = path.lastIndexOf(to);
      if (i < 0 || j <= i) return [];
      const exact = path.length === 2;
      const keep = <T extends { station: { region_id: bigint } }>(list: T[], region: bigint) => (exact ? list : list.filter((x) => x.station.region_id === region));
      return [{ from: keep(r.from, from), pickup: keep(r.pickup, from), to: keep(r.to, to) }];
    });
    const pickups = new Map<number, StationChoice>();
    const dropoffs = new Map<number, StationChoice>();
    const add = (list: { station: { id: bigint; name: string; address: string | null; active: boolean; is_system: boolean } }[], kind: string, into: Map<number, StationChoice>) => {
      for (const { station: s } of list) if (s.active && !s.is_system && !into.has(Number(s.id))) into.set(Number(s.id), { id: Number(s.id), name: s.name, address: blank(s.address), kind });
    };
    for (const r of routes) add(r.from, 'main', pickups);
    for (const r of routes) add(r.pickup, 'shuttle', pickups);
    for (const r of routes) add(r.to, 'main', dropoffs);
    return { pickups: [...pickups.values()], dropoffs: [...dropoffs.values()] };
  }

  // ---------- chuyến + ghế ----------

  /** Phơi khách đặt được: phơi thật, còn mở, chưa khởi hành. */
  private async openTrip(db: Db, id: bigint) {
    const t = await db.trip.findFirst({ where: { id, is_template: false, status: 'open', manifest: null } });
    if (!t || departAt(t.trip_date, t.departure_time).getTime() <= Date.now()) throw conflict('TRIP_CLOSED', 'Chuyến đã khởi hành hoặc không còn nhận đặt vé.');
    return t;
  }

  private async priceOf(db: Db, from: bigint, to: bigint, typeId: bigint) {
    const p = await db.stationPrice.findUnique({ where: { from_station_id_to_station_id_vehicle_type_id: { from_station_id: from, to_station_id: to, vehicle_type_id: typeId } }, select: { price: true } });
    return p?.price ?? 0;
  }

  async trips(q: Record<string, string | undefined>) {
    await this.expireHolds().catch(() => undefined);
    const pickup = intParam(q.pickup_station_id, 'Điểm đón'), dropoff = intParam(q.dropoff_station_id, 'Điểm trả');
    intParam(q.from_region_id, 'Tỉnh đi');
    intParam(q.to_region_id, 'Tỉnh đến');
    if (!q.date || !isRealDate(q.date)) throw invalid('VALIDATION_ERROR', 'Ngày đi không hợp lệ (YYYY-MM-DD).');
    if (pickup === dropoff) throw invalid('VALIDATION_ERROR', 'Điểm trả phải khác điểm đón.');
    const rows = await this.db.trip.findMany({
      where: {
        is_template: false, status: 'open', manifest: null, trip_date: new Date(q.date), to_station_id: dropoff,
        OR: [{ from_station_id: pickup }, { pickups: { some: { station_id: pickup } } }],
      },
      orderBy: [{ departure_time: 'asc' }, { id: 'asc' }],
    });
    const open = rows.filter((t) => departAt(t.trip_date, t.departure_time).getTime() > Date.now());
    if (!open.length) return [];
    const ids = open.map((t) => t.id);
    const counts = await this.db.$queryRaw<{ trip_id: bigint; total: number; empty: number }[]>`
      SELECT s.trip_id, count(*)::int AS total,
             (count(*) FILTER (WHERE s.ticket_id IS NULL AND NOT EXISTS (SELECT 1 FROM seat_holds h WHERE h.trip_id = s.trip_id AND h.seat_code = s.seat_code AND h.expires_at > now())))::int AS empty
      FROM trip_seats s WHERE s.trip_id = ANY(${ids}::bigint[]) AND NOT s.is_hidden AND NOT s.is_extra AND s.floor_type <> 'extra' GROUP BY s.trip_id`;
    const cnt = new Map(counts.map((c) => [Number(c.trip_id), c]));
    const types = new Map((await this.db.vehicleType.findMany({ where: { id: { in: [...new Set(open.map((t) => t.vehicle_type_id))] } }, select: { id: true, name: true, amenities: true } })).map((v) => [v.id, v]));
    const stations = new Map((await this.db.station.findMany({ where: { id: { in: [pickup, dropoff] } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    const out = [];
    for (const t of open) {
      const price = (await this.priceOf(this.db, pickup, dropoff, t.vehicle_type_id)) || (await this.priceOf(this.db, t.from_station_id, t.to_station_id, t.vehicle_type_id));
      const c = cnt.get(Number(t.id));
      out.push({
        id: Number(t.id), depart_time: HHMM(t.departure_time), duration_min: t.duration_min, vehicle_type: types.get(t.vehicle_type_id)?.name ?? '', amenities: types.get(t.vehicle_type_id)?.amenities ?? [], price,
        seats_empty: c?.empty ?? 0, seats_total: c?.total ?? 0, from_station: stations.get(pickup) ?? '', to_station: stations.get(dropoff) ?? '',
      });
    }
    return out;
  }

  async seats(id: bigint) {
    await this.expireHolds().catch(() => undefined);
    const t = await this.openTrip(this.db, id);
    const rows = await this.db.$queryRaw<{ seat_code: string; floor_type: string; price: number; taken: boolean }[]>`
      SELECT s.seat_code, s.floor_type, s.price, (s.ticket_id IS NOT NULL OR EXISTS (SELECT 1 FROM seat_holds h WHERE h.trip_id = s.trip_id AND h.seat_code = s.seat_code AND h.expires_at > now())) AS taken
      FROM trip_seats s WHERE s.trip_id = ${t.id} AND NOT s.is_hidden AND NOT s.is_extra AND s.floor_type <> 'extra' ORDER BY s.id`;
    const base = rows.some((r) => r.price <= 0) ? await this.priceOf(this.db, t.from_station_id, t.to_station_id, t.vehicle_type_id) : 0;
    return rows.map((r) => ({ code: r.seat_code, floor: r.floor_type, taken: r.taken, price: r.price > 0 ? r.price : base }));
  }

  // ---------- đặt vé / tra cứu ----------

  /** Người đặt cho vé online: admin gốc + trạm hệ thống Admin (chưa có thì 503 — chủ cần tạo). */
  private async onlineActor(tx: Db): Promise<Actor> {
    const root = await tx.user.findFirst({ where: { is_root: true }, orderBy: { created_at: 'asc' }, select: { user_id: true, username: true } });
    const station = await tx.station.findFirst({ where: { is_system: true }, select: { id: true } });
    if (!root || !station) throw new ApiError(503, 'UNAVAILABLE', 'Hệ thống chưa sẵn sàng nhận đặt vé online.');
    return { ctx: { userId: root.user_id, username: root.username, sessionId: '', ip: null, userAgent: null, isAdmin: true, employeeId: null, permissions: [] }, userId: root.user_id, stationId: station.id };
  }

  async book(ip: string, b: BookingBody) {
    await this.expireHolds().catch(() => undefined); // ghế của vé quá hạn nhả trước khi xét ghế trùng
    const cfg = await this.settings();
    const phone = normalizePhone(b.phone);
    if (!PHONE_RE.test(phone)) throw invalid('VALIDATION_ERROR', 'Số điện thoại không hợp lệ (9–11 số).');
    const name = blank(b.passenger_name);
    if (!name) throw invalid('VALIDATION_ERROR', 'Nhập họ tên hành khách.');
    const email = blank(b.email);
    if (email && !EMAIL_RE.test(email)) throw invalid('VALIDATION_ERROR', 'Email không hợp lệ.');
    const codes = [...new Set(b.seat_codes.map((c) => c.trim()).filter(Boolean))];
    if (!codes.length || codes.length > cfg.max_seats) throw invalid('VALIDATION_ERROR', `Mỗi lần đặt tối đa ${cfg.max_seats} ghế.`);
    if (b.pickup_station_id === b.dropoff_station_id) throw invalid('VALIDATION_ERROR', 'Điểm trả phải khác điểm đón.');
    const limitKeys = [`pubbook|ip|${ip}`, `pubbook|phone|${phone}`];
    limitKeys.forEach(assertNotLimited);
    const note = blank(b.note) || null;

    const headId = await this.db.$transaction(async (tx) => {
      const a = await this.onlineActor(tx);
      const trip = await this.openTrip(tx, BigInt(b.trip_id));
      const pickup = BigInt(b.pickup_station_id), dropoff = BigInt(b.dropoff_station_id);
      const onPath = trip.from_station_id === pickup || !!(await tx.tripPickupStation.findUnique({ where: { trip_id_station_id: { trip_id: trip.id, station_id: pickup } }, select: { trip_id: true } }));
      if (!onPath || trip.to_station_id !== dropoff) throw invalid('VALIDATION_ERROR', 'Điểm đón / điểm trả không thuộc chuyến này.');
      const stations = new Map((await tx.station.findMany({ where: { id: { in: [pickup, dropoff] }, active: true, is_system: false }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
      if (stations.size !== 2) throw invalid('VALIDATION_ERROR', 'Điểm đón / điểm trả không tồn tại.');

      // Khóa ghế theo id tăng dần (B19): người chậm hơn nhận 409 SEAT_TAKEN.
      const seats = await tx.$queryRaw<{ id: bigint; seat_code: string; price: number; ticket_id: bigint | null }[]>`
        SELECT id, seat_code, price, ticket_id FROM trip_seats
        WHERE trip_id = ${trip.id} AND seat_code = ANY(${codes}::text[]) AND NOT is_hidden AND NOT is_extra AND floor_type <> 'extra' ORDER BY id FOR UPDATE`;
      if (seats.length !== codes.length) throw invalid('VALIDATION_ERROR', 'Có ghế không tồn tại.');
      const [held] = await tx.$queryRaw<{ seat_code: string }[]>`SELECT seat_code FROM seat_holds WHERE trip_id = ${trip.id} AND seat_code = ANY(${codes}::text[]) AND expires_at > now() LIMIT 1`;
      if (held || seats.some((s) => s.ticket_id != null)) throw conflict('SEAT_TAKEN', 'Ghế vừa có người đặt, vui lòng chọn ghế khác.');
      const fare = (await this.priceOf(tx, pickup, dropoff, trip.vehicle_type_id)) || (await this.priceOf(tx, trip.from_station_id, trip.to_station_id, trip.vehicle_type_id));

      // Khách theo SĐT (ERD_KhachHang): chưa có thì tạo; đã có thì KHÔNG ghi đè tên, chỉ bổ sung email nếu còn trống. Vé chưa gắn customer_id (chỉ gắn sau khi xác thực OTP).
      await tx.$executeRaw`
        INSERT INTO customers (customer_code, phone, full_name, email) VALUES ('KH' || lpad(nextval('customer_code_seq')::text, 4, '0'), ${phone}, ${name}, ${email || null})
        ON CONFLICT (phone) DO UPDATE SET email = COALESCE(customers.email, EXCLUDED.email)`;
      const made: { id: bigint; ticket_no: string }[] = [];
      for (const s of seats) {
        const unit = s.price > 0 ? s.price : fare;
        if (unit <= 0) throw invalid('VALIDATION_ERROR', 'Chưa có giá vé cho chặng này.');
        const t = await tx.ticket.create({
          data: {
            trip_id: trip.id, ticket_no: await nextTicketNo(tx), status: 'hold', channel: 'online', hold_expires_at: new Date(Date.now() + cfg.hold_hours * 3_600_000), customer_name: name, phone, phone_extra: [],
            guest_type: 'Khách trạm', first_stop: stations.get(pickup) as string, last_stop: stations.get(dropoff) as string, from_station_id: pickup, to_station_id: dropoff, has_luggage: false, note,
            unit_price: unit, is_double_seat: false, selling_station_id: a.stationId, sold_by: a.userId, booked_station_id: a.stationId, booked_by: a.userId, sold_phase: 'PRE_DEPART',
          },
        });
        const got = await tx.tripSeat.updateMany({ where: { id: s.id, ticket_id: null }, data: { ticket_id: t.id, qr_text: null } });
        if (got.count !== 1) throw conflict('SEAT_TAKEN', 'Ghế vừa có người đặt, vui lòng chọn ghế khác.');
        made.push(t);
      }
      if (made.length > 1) await tx.ticket.updateMany({ where: { id: { in: made.map((t) => t.id) } }, data: { group_ticket_id: made[0].id } });
      for (const t of made) {
        const log = await tx.activityLog.create({
          data: { category: 'admin', event_type: 'book', entity: 'ticket', entity_id: String(t.id), summary: `Khách đặt online vé ${t.ticket_no} phơi ${trip.name}`, detail: { trip_id: Number(trip.id), online: true }, user_id: a.userId, username: a.ctx.username, ip },
          select: { id: true },
        });
        await snapshotTicket(tx, a, t.id, 'book', { log: log.id });
      }
      await tx.$executeRaw`SELECT pg_notify('seat_change', ${String(trip.id)})`; // realtime: máy nhân viên đang mở chuyến này tải lại sơ đồ ghế
      return made[0].id;
    }, { timeout: 30_000 });
    limitKeys.forEach(recordFailure); // đếm mỗi lần đặt thành công: tối đa 5 lần / 15 phút theo IP và theo SĐT
    return this.ticketOut(headId);
  }

  /** Vé (kèm cả nhóm cùng group_ticket_id) ở dạng BookedTicket. */
  private async ticketOut(id: bigint) {
    const t = await this.db.ticket.findUniqueOrThrow({ where: { id } });
    const group = t.group_ticket_id == null ? [t] : await this.db.ticket.findMany({ where: { group_ticket_id: t.group_ticket_id, status: { in: ['hold', 'sold'] } }, orderBy: { id: 'asc' } });
    const live = t.status === 'hold' || t.status === 'sold' ? group : [t];
    const seatRows = await this.db.tripSeat.findMany({ where: { ticket_id: { in: live.map((x) => x.id) } }, select: { seat_code: true }, orderBy: { id: 'asc' } });
    let seat_codes = seatRows.map((s) => s.seat_code);
    if (!seat_codes.length) {
      const h = await this.db.ticketHistory.findFirst({ where: { ticket_id: t.id, seat_count: { gt: 0 } }, orderBy: { version_no: 'desc' }, select: { seat_codes: true } });
      seat_codes = (h?.seat_codes ?? '').split(',').filter(Boolean);
    }
    const trip = await this.db.trip.findUniqueOrThrow({ where: { id: t.trip_id } });
    const [type, route] = await Promise.all([
      this.db.vehicleType.findUnique({ where: { id: trip.vehicle_type_id }, select: { name: true } }),
      trip.route_id == null ? null : this.db.route.findUnique({ where: { id: trip.route_id }, select: { label: true } }),
    ]);
    return {
      ticket_no: (live[0] ?? t).ticket_no, status: t.status, route_label: route?.label ?? trip.name, depart_date: ymd(trip.trip_date), depart_time: HHMM(trip.departure_time), vehicle_type: type?.name ?? '',
      seat_codes, pickup_name: t.first_stop, dropoff_name: t.last_stop, passenger_name: t.customer_name, phone: t.phone, total: live.reduce((n, x) => n + x.unit_price, 0),
      hold_until: t.status === 'hold' ? (t.hold_expires_at?.toISOString() ?? null) : null,
    };
  }

  /** Khớp ticket_no + SĐT; sai mã hay sai SĐT đều 404 như nhau, sai nhiều lần theo IP bị chặn tạm. */
  async lookup(ip: string, q: Record<string, string | undefined>) {
    const key = `publookup|${ip}`;
    assertNotLimited(key);
    const no = blank(q.ticket_no).toUpperCase(), phone = normalizePhone(q.phone);
    const t = no && PHONE_RE.test(phone) ? await this.db.ticket.findFirst({ where: { ticket_no: no, phone }, orderBy: { id: 'desc' }, select: { id: true } }) : null;
    if (!t) {
      recordFailure(key);
      throw notFound('Không tìm thấy vé khớp mã vé và số điện thoại.');
    }
    return this.ticketOut(t.id);
  }
}

@Controller('admin/site-settings')
export class SiteSettingsController {
  constructor(private readonly s: PublicService) {}

  @RequirePermission(ADMIN_KEY) @Get() get() { return this.s.getSettings(); }
  @RequirePermission(ADMIN_KEY) @Put() put(@Auth() ctx: AuthCtx, @Body() b: SiteSettingsBody) { return this.s.putSettings(ctx.userId, b); }
}

@Controller('public')
export class PublicController {
  constructor(private readonly s: PublicService) {}

  @Public() @Get('site') site() { return this.s.site(); }
  @Public() @Get('regions') regions() { return this.s.regions(); }
  @Public() @Get('popular-routes') popular() { return this.s.popularRoutes(); }
  @Public() @Get('route-stations') routeStations(@Query() q: Record<string, string | undefined>) { return this.s.routeStations(q); }
  @Public() @Get('trips') trips(@Query() q: Record<string, string | undefined>) { return this.s.trips(q); }
  @Public() @Get('trips/:id/seats') seats(@Param('id') id: string) { return this.s.seats(intParam(id, 'Chuyến')); }
  @Public() @Post('bookings') @HttpCode(201) book(@Req() req: Request, @Body() b: BookingBody) { return this.s.book(requestMeta(req).ip ?? 'unknown', b); }
  @Public() @Get('tickets/lookup') lookup(@Req() req: Request, @Query() q: Record<string, string | undefined>) { return this.s.lookup(requestMeta(req).ip ?? 'unknown', q); }
}
