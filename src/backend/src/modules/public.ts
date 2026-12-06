// Trang KHÁCH HÀNG đặt vé online (Plan/ERD_KhachHang, BACKEND_TODO C29): API công khai /api/public/*, KHÔNG cần đăng nhập.
// Hợp đồng JSON theo frontend entities/storefront/api/storefrontApi.ts. Chỉ trả dữ liệu đang bật, không lộ xe / tài xế / khách khác.
// Đặt vé + thanh toán (C32) nằm ở modules/online.ts; file này: thông tin site, tuyến, chuyến, sơ đồ ghế theo chặng, tra cứu, cài đặt trang khách.
// expireHolds chỉ còn dọn vé online CŨ (C29, không có đơn thanh toán, hạn 24 giờ); đơn mới do online.ts xử lý.
// Tuyến khớp mọi hướng ĐANG BẬT có tỉnh đi đứng trước tỉnh đến trên lộ trình (BD-SG-AG khớp SG→AG).
// ponytail: điểm trả chỉ là trạm đến cuối của tuyến, chưa cho trả ở tỉnh giữa lộ trình.
import { Body, Controller, Get, Injectable, Logger, OnModuleDestroy, OnModuleInit, Param, Put, Query, Req, Res } from '@nestjs/common';
import { IsBoolean, IsEmail, IsInt, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import type { Request, Response } from 'express';
import { Db, PrismaService } from '../prisma.service';
import { ActivityService } from '../common/activity';
import { conflict, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, Public, RequirePermission, requestMeta } from '../common/auth';
import { FIXED_HOLD_MINUTES, FIXED_MIN_HOLD_MINUTES, assertSegment, ensureGuest, loadOnlineSettings, maskPhone, publicSeats, seatPrice, seatStates, stationFare, stopsOf, systemActor } from '../common/online';
import { PHONE_RE, departAt, isRealDate, normalizePhone, segOf } from '../common/booking-rules';
import { assertNotLimited, recordFailure } from '../common/rate-limit';
import { snapshotTicket } from '../common/ticket-core';

const ADMIN_KEY = 'manage_hr'; // cài đặt trang khách: ai có quyền nhân sự
const EXPIRE_EVERY_MS = 60_000;
const HHMM = (d: Date) => d.toISOString().slice(11, 16);
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const blank = (s: string | null | undefined) => (s ?? '').trim();

class SiteSettingsBody {
  @IsOptional() @IsString() @MaxLength(50) hotline?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @IsEmail({}, { message: 'Email không hợp lệ.' }) @MaxLength(200) email?: string; // để trống được (xóa email)
  @IsOptional() @IsString() @MaxLength(200) company_name?: string;
  @IsOptional() @IsString() @MaxLength(300) slogan?: string;
  /** Số ghế tối đa một lần khách đặt online. */
  @IsOptional() @IsInt() @Min(1) @Max(60) max_seats?: number;
  @IsOptional() @IsBoolean() online_payment_enabled?: boolean;
  /** Không cho đặt online trong khoảng này trước giờ chạy (phút). */
  @IsOptional() @IsInt() @Min(0) @Max(1440) online_booking_cutoff_minutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) online_max_open_orders_per_ip?: number;
  @IsOptional() @IsInt() @Min(1) @Max(200) online_max_orders_per_ip_per_hour?: number;
  @IsOptional() @IsBoolean() online_captcha_enabled?: boolean;
  /** CHỈ ĐỌC: backend từ chối giá trị khác 15 / 5 (T5). */
  @IsOptional() @IsInt() online_hold_minutes?: number;
  @IsOptional() @IsInt() online_min_hold_minutes?: number;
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
  constructor(private readonly db: PrismaService, private readonly activity: ActivityService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.expireHolds().catch((e: Error) => this.log.warn(`Nhả ghế quá hạn lỗi: ${e.message}`)), EXPIRE_EVERY_MS);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- cài đặt (admin) ----------

  /** Cài đặt trang khách + đặt vé online. `online_hold_minutes` / `online_min_hold_minutes` chỉ đọc (cố định 15 / 5). */
  async getSettings() {
    const st = await loadOnlineSettings(this.db);
    return {
      hotline: st.hotline, email: st.email, company_name: st.company_name, slogan: st.slogan, max_seats: st.max_seats,
      online_payment_enabled: st.online_payment_enabled, online_booking_cutoff_minutes: st.online_booking_cutoff_minutes, online_hold_minutes: st.online_hold_minutes,
      online_min_hold_minutes: st.online_min_hold_minutes, online_max_open_orders_per_ip: st.online_max_open_orders_per_ip, online_max_orders_per_ip_per_hour: st.online_max_orders_per_ip_per_hour,
      online_captcha_enabled: st.online_captcha_enabled,
    };
  }

  async putSettings(ctx: AuthCtx, b: SiteSettingsBody) {
    if (b.online_hold_minutes !== undefined && b.online_hold_minutes !== FIXED_HOLD_MINUTES) throw invalid('VALIDATION_ERROR', `Hạn giữ chỗ cố định ${FIXED_HOLD_MINUTES} phút, không chỉnh được.`);
    if (b.online_min_hold_minutes !== undefined && b.online_min_hold_minutes !== FIXED_MIN_HOLD_MINUTES) throw invalid('VALIDATION_ERROR', `Hạn giữ tối thiểu cố định ${FIXED_MIN_HOLD_MINUTES} phút, không chỉnh được.`);
    const map: [keyof SiteSettingsBody, string][] = [
      ['hotline', 'site_hotline'], ['email', 'site_email'], ['company_name', 'site_company_name'], ['slogan', 'site_slogan'], ['max_seats', 'online_max_seats'],
      ['online_payment_enabled', 'online_payment_enabled'], ['online_booking_cutoff_minutes', 'online_booking_cutoff_minutes'], ['online_max_open_orders_per_ip', 'online_max_open_orders_per_ip'],
      ['online_max_orders_per_ip_per_hour', 'online_max_orders_per_ip_per_hour'], ['online_captcha_enabled', 'online_captcha_enabled'],
    ];
    return this.db.$transaction(async (tx) => {
      const before = await this.getSettingsOn(tx);
      for (const [f, key] of map) {
        const v = b[f];
        if (v !== undefined) await tx.appSetting.upsert({ where: { key }, update: { value: String(v).trim(), updated_by: ctx.userId }, create: { key, value: String(v).trim(), updated_by: ctx.userId } });
      }
      const after = await this.getSettingsOn(tx);
      await this.activity.log(ctx, { category: 'admin', event_type: 'update', entity: 'site_settings', summary: 'Sửa cài đặt trang khách / đặt vé online', detail: { before, after } }, tx);
      return after;
    });
  }
  private async getSettingsOn(db: Db) {
    const st = await loadOnlineSettings(db);
    const { online_seat_pick_seconds: _a, online_guest_session_hours: _b, online_guest_session_retention_days: _c, online_seat_event_retention_days: _d, online_api_log_retention_days: _e, ...rest } = st;
    return rest;
  }

  /** Vé online CŨ (C29: không có đơn thanh toán) còn hold, quá hạn, chưa thu tiền, phơi chưa khởi hành → hủy từng vé, nhả ghế. Đơn thanh toán mới do online.ts xử lý. */
  async expireHolds() {
    const due = await this.db.$queryRaw<{ id: bigint; station: bigint }[]>`
      SELECT t.id, t.booked_station_id AS station FROM tickets t JOIN trips tr ON tr.id = t.trip_id
      WHERE t.channel = 'online' AND t.payment_order_id IS NULL AND t.status = 'hold' AND t.hold_expires_at < now() AND tr.status = 'open' AND NOT EXISTS (SELECT 1 FROM trip_manifests m WHERE m.trip_id = tr.id)
        AND NOT EXISTS (SELECT 1 FROM ticket_payments p WHERE p.ticket_id = t.id) ORDER BY t.id LIMIT 200`;
    const tripIds = new Set<string>();
    for (const { id, station } of due) {
      try {
        await this.db.$transaction(async (tx) => {
          const a = await systemActor(tx, 'system_scheduler', station);
          await tx.$queryRaw`SELECT id FROM tickets WHERE id = ${id} FOR UPDATE`;
          const t = await tx.ticket.findUniqueOrThrow({ where: { id } });
          if (t.status !== 'hold') return;
          const reason = 'Quá hạn giữ chỗ online';
          const seats = await tx.tripSeat.findMany({ where: { ticket_id: id }, select: { seat_code: true }, orderBy: { id: 'asc' } });
          for (const s of seats) await tx.seatCancellation.create({ data: { ticket_id: id, trip_id: t.trip_id, seat_code: s.seat_code, prev_status: 'hold', unit_price: t.unit_price, reason, cancelled_by: a.userId } });
          await tx.tripSeat.updateMany({ where: { ticket_id: id }, data: { ticket_id: null, qr_text: null } });
          await tx.tripSeat.deleteMany({ where: { trip_id: t.trip_id, ticket_id: null, is_extra: true } });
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

  async site(req: Request, res: Response) {
    const st = await loadOnlineSettings(this.db);
    await ensureGuest(this.db, req, res, st).catch(() => undefined); // cấp phiên khách ở lần gọi đầu (cookie HttpOnly); lỗi cấp phiên không làm hỏng trang chủ
    const offices = await this.db.station.findMany({ where: { active: true, is_system: false, address: { not: null } }, orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { name: true, address: true } });
    return {
      hotline: st.hotline, email: st.email, company_name: st.company_name, slogan: st.slogan,
      max_seats: st.max_seats, online_payment_enabled: st.online_payment_enabled, booking_cutoff_minutes: st.online_booking_cutoff_minutes, hold_minutes: st.online_hold_minutes,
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

  /** Phơi khách xem được: phơi thật, còn mở, chưa khởi hành. */
  private async openTrip(db: Db, id: bigint) {
    const t = await db.trip.findFirst({ where: { id, is_template: false, status: 'open', manifest: null } });
    if (!t || departAt(t.trip_date, t.departure_time).getTime() <= Date.now()) throw conflict('TRIP_CLOSED', 'Chuyến đã khởi hành hoặc không còn nhận đặt vé.');
    return t;
  }

  async trips(q: Record<string, string | undefined>) {
    await this.expireHolds().catch(() => undefined);
    const pickup = intParam(q.pickup_station_id, 'Điểm đón'), dropoff = intParam(q.dropoff_station_id, 'Điểm trả');
    intParam(q.from_region_id, 'Tỉnh đi');
    intParam(q.to_region_id, 'Tỉnh đến');
    if (!q.date || !isRealDate(q.date)) throw invalid('VALIDATION_ERROR', 'Ngày đi không hợp lệ (YYYY-MM-DD).');
    if (pickup === dropoff) throw invalid('VALIDATION_ERROR', 'Điểm trả phải khác điểm đón.');
    const st = await loadOnlineSettings(this.db);
    const rows = await this.db.trip.findMany({
      where: {
        is_template: false, status: 'open', manifest: null, trip_date: new Date(q.date), to_station_id: dropoff,
        OR: [{ from_station_id: pickup }, { pickups: { some: { station_id: pickup } } }],
      },
      orderBy: [{ departure_time: 'asc' }, { id: 'asc' }],
    });
    // Chỉ chuyến còn trước giờ chạy; khi đã quá mốc đóng bán online thì không liệt kê (khách không đặt được).
    const open = rows.filter((t) => departAt(t.trip_date, t.departure_time).getTime() - st.online_booking_cutoff_minutes * 60_000 > Date.now());
    if (!open.length) return [];
    const types = new Map((await this.db.vehicleType.findMany({ where: { id: { in: [...new Set(open.map((t) => t.vehicle_type_id))] } }, select: { id: true, name: true, amenities: true } })).map((v) => [v.id, v]));
    const stations = new Map((await this.db.station.findMany({ where: { id: { in: [pickup, dropoff] } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
    const out = [];
    for (const t of open) {
      const stops = await stopsOf(this.db, t.id);
      const seg = segOf(stops, Number(pickup), Number(dropoff));
      if (!seg) continue; // đón / trả không đúng chiều trên lộ trình của chuyến
      const full = pickup === t.from_station_id && dropoff === t.to_station_id;
      const fare = await stationFare(this.db, pickup, dropoff, t.vehicle_type_id);
      const seats = await publicSeats(this.db, t.id);
      const state = await seatStates(this.db, t.id, Number(pickup), Number(dropoff), null);
      const reg = seats.filter((s) => s.floor_type !== 'sub');
      const price = reg.length ? seatPrice(reg[0], fare, full) : fare;
      out.push({
        id: Number(t.id), depart_time: HHMM(t.departure_time), duration_min: t.duration_min, vehicle_type: types.get(t.vehicle_type_id)?.name ?? '', amenities: types.get(t.vehicle_type_id)?.amenities ?? [], price,
        seats_empty: seats.filter((s) => !state.taken.has(s.seat_code) && !state.held.has(s.seat_code)).length, seats_total: seats.length, from_station: stations.get(pickup) ?? '', to_station: stations.get(dropoff) ?? '',
      });
    }
    return out;
  }

  /**
   * Điểm trung chuyển của chuyến (khách chọn ở bước Hành khách) = ĐIỂM DỪNG đang hoạt động (stop_stations) của trạm đón / trạm trả khách đã chọn từ đầu.
   * Không phải trạm giữa lộ trình. Chọn trung chuyển không đổi trạm nên không đổi giá: `price` = giá ghế của chặng đã chọn. `address` = địa chỉ điểm dừng.
   * Thiếu pickup_station_id / dropoff_station_id thì lấy trạm đầu / cuối của phơi. Hai mảng rỗng = trạm đó chưa có điểm dừng.
   */
  async shuttleStations(id: bigint, q: Record<string, string | undefined>) {
    const t = await this.openTrip(this.db, id);
    const stops = await stopsOf(this.db, t.id);
    const mainP = q.pickup_station_id ? Number(intParam(q.pickup_station_id, 'Điểm đón')) : stops[0], mainD = q.dropoff_station_id ? Number(intParam(q.dropoff_station_id, 'Điểm trả')) : stops[stops.length - 1];
    assertSegment(stops, mainP, mainD);
    const fare = await stationFare(this.db, BigInt(mainP), BigInt(mainD), t.vehicle_type_id);
    const reg = (await publicSeats(this.db, t.id)).filter((s) => s.floor_type !== 'sub');
    const price = reg.length ? seatPrice(reg[0], fare, BigInt(mainP) === t.from_station_id && BigInt(mainD) === t.to_station_id) : fare;
    const rows = await this.db.stopStation.findMany({
      where: { station_id: { in: [BigInt(mainP), BigInt(mainD)] }, active: true, station: { active: true, is_system: false } },
      orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { id: true, station_id: true, name: true, address: true },
    });
    const pick = (station: number) => (price > 0 ? rows.filter((x) => Number(x.station_id) === station).map((x) => ({ id: Number(x.id), name: x.name, address: blank(x.address), price })) : []);
    return { pickups: pick(mainP), dropoffs: pick(mainD) };
  }

  /** C34: điểm dừng đang hoạt động của MỘT trạm (không lộ hotline nội bộ): `GET /public/stop-stations?station_id=` → [{ id, name, address }]. Trạm tắt / trạm hệ thống → []. */
  async stopStations(q: Record<string, string | undefined>) {
    const rows = await this.db.stopStation.findMany({
      where: { station_id: intParam(q.station_id, 'Trạm'), active: true, station: { active: true, is_system: false } },
      orderBy: [{ sort_order: 'asc' }, { id: 'asc' }], select: { id: true, name: true, address: true },
    });
    return rows.map((x) => ({ id: Number(x.id), name: x.name, address: blank(x.address) }));
  }

  /** Sơ đồ ghế theo chặng đang xem (R2): `taken` = đã bán / giữ cứng, `held` = người khác đang chọn tạm. Thiếu chặng = cả tuyến của chuyến. */
  async seats(id: bigint, q: Record<string, string | undefined>, req: Request, res: Response) {
    await this.expireHolds().catch(() => undefined);
    const st = await loadOnlineSettings(this.db);
    const guest = await ensureGuest(this.db, req, res, st).catch(() => null);
    const t = await this.openTrip(this.db, id);
    const pickup = q.pickup_station_id ? Number(intParam(q.pickup_station_id, 'Điểm đón')) : Number(t.from_station_id);
    const dropoff = q.dropoff_station_id ? Number(intParam(q.dropoff_station_id, 'Điểm trả')) : Number(t.to_station_id);
    assertSegment(await stopsOf(this.db, t.id), pickup, dropoff);
    const seats = await publicSeats(this.db, t.id);
    const state = await seatStates(this.db, t.id, pickup, dropoff, guest?.id ?? null);
    const full = BigInt(pickup) === t.from_station_id && BigInt(dropoff) === t.to_station_id;
    const fare = await stationFare(this.db, pickup, dropoff, t.vehicle_type_id);
    return seats.map((s) => ({ code: s.seat_code, floor: s.floor_type, taken: state.taken.has(s.seat_code), held: state.held.has(s.seat_code), price: seatPrice(s, fare, full) }));
  }

  // ---------- tra cứu ----------

  /** Vé (kèm cả nhóm cùng group_ticket_id) ở dạng BookedTicket; SĐT che 4 số giữa, không trả email (R20). */
  async ticketOut(id: bigint) {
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
    const [type, route, order] = await Promise.all([
      this.db.vehicleType.findUnique({ where: { id: trip.vehicle_type_id }, select: { name: true } }),
      trip.route_id == null ? null : this.db.route.findUnique({ where: { id: trip.route_id }, select: { label: true } }),
      t.payment_order_id == null ? null : this.db.paymentOrder.findUnique({ where: { id: t.payment_order_id }, select: { order_code: true, status: true, total_amount_vnd: true, pickup_station_id: true, dropoff_station_id: true } }),
    ]);
    const sids = order ? [order.pickup_station_id, order.dropoff_station_id].filter((x): x is bigint => x != null) : [];
    const sname = new Map<bigint | null, string>((sids.length ? await this.db.station.findMany({ where: { id: { in: sids } }, select: { id: true, name: true } }) : []).map((x) => [x.id, x.name]));
    return {
      ticket_no: (live[0] ?? t).ticket_no, status: t.status, route_label: route?.label ?? trip.name, depart_date: ymd(trip.trip_date), depart_time: HHMM(trip.departure_time), vehicle_type: type?.name ?? '',
      seat_codes, pickup_name: sname.get(order?.pickup_station_id ?? null) ?? t.first_stop, shuttle_pickup_name: t.pickup_stop_id == null ? null : t.pickup_address,
      shuttle_dropoff_name: t.dropoff_stop_id == null ? null : t.dropoff_address, dropoff_name: sname.get(order?.dropoff_station_id ?? null) ?? t.last_stop, passenger_name: t.customer_name, phone: maskPhone(t.phone), total: order ? Number(order.total_amount_vnd) : live.reduce((n, x) => n + x.unit_price, 0),
      hold_until: t.status === 'hold' ? (t.hold_expires_at?.toISOString() ?? null) : null, order_code: order?.order_code ?? null, order_status: order?.status ?? null,
    };
  }

  /** Khớp (mã vé HOẶC mã đơn) + SĐT. Sai mã hay sai SĐT đều 404 như nhau; sai nhiều lần bị chặn tạm theo IP và theo mã (R20). */
  async lookup(ip: string, q: Record<string, string | undefined>) {
    const no = blank(q.ticket_no).toUpperCase(), code = blank(q.order_code).toUpperCase(), phone = normalizePhone(q.phone);
    const keys = [`publookup|${ip}`, ...(no || code ? [`publookup|code|${no || code}`] : [])];
    keys.forEach(assertNotLimited);
    const okPhone = PHONE_RE.test(phone);
    const byTicket = no && okPhone ? await this.db.ticket.findFirst({ where: { ticket_no: no, phone }, orderBy: { id: 'desc' }, select: { id: true } }) : null;
    const byOrder = code && okPhone
      ? await this.db.ticket.findFirst({ where: { paymentOrder: { is: { order_code: code, contact_phone: phone } } }, orderBy: { id: 'asc' }, select: { id: true } })
      : null;
    const hit = byTicket ?? byOrder;
    if (!hit) {
      keys.forEach(recordFailure);
      throw notFound('Không tìm thấy vé khớp mã và số điện thoại.');
    }
    return this.ticketOut(hit.id);
  }
}

@Controller('admin/site-settings')
export class SiteSettingsController {
  constructor(private readonly s: PublicService) {}

  @RequirePermission(ADMIN_KEY) @Get() get() { return this.s.getSettings(); }
  @RequirePermission(ADMIN_KEY) @Put() put(@Auth() ctx: AuthCtx, @Body() b: SiteSettingsBody) { return this.s.putSettings(ctx, b); }
}

@Controller('public')
export class PublicController {
  constructor(private readonly s: PublicService) {}

  @Public() @Get('site') site(@Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.s.site(req, res); }
  @Public() @Get('regions') regions() { return this.s.regions(); }
  @Public() @Get('popular-routes') popular() { return this.s.popularRoutes(); }
  @Public() @Get('route-stations') routeStations(@Query() q: Record<string, string | undefined>) { return this.s.routeStations(q); }
  @Public() @Get('trips') trips(@Query() q: Record<string, string | undefined>) { return this.s.trips(q); }
  @Public() @Get('stop-stations') stopStations(@Query() q: Record<string, string | undefined>) { return this.s.stopStations(q); }
  @Public() @Get('trips/:id/shuttle-stations') shuttleStations(@Param('id') id: string, @Query() q: Record<string, string | undefined>) { return this.s.shuttleStations(intParam(id, 'Chuyến'), q); }
  @Public() @Get('trips/:id/seats') seats(@Param('id') id: string, @Query() q: Record<string, string | undefined>, @Req() req: Request, @Res({ passthrough: true }) res: Response) { return this.s.seats(intParam(id, 'Chuyến'), q, req, res); }
  @Public() @Get('tickets/lookup') lookup(@Req() req: Request, @Query() q: Record<string, string | undefined>) { return this.s.lookup(requestMeta(req).ip ?? 'unknown', q); }
}
