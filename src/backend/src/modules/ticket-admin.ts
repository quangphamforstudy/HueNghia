// Admin > Danh sách vé / Khách hàng / lịch sử phiên bản của vé (Plan/ERD_DatVe B14, B16, B33; chỉ ĐỌC, giai đoạn 1).
// Khóa xem: view_tickets (danh sách vé), view_customers (khách hàng), view_ticket_history (các phiên bản cũ của một vé); admin gốc có mọi khóa.
// Phạm vi dữ liệu: người không phải admin gốc chỉ thấy vé có selling_station_id thuộc trạm xem được (B16). Khái niệm is_self / view_all_stations chưa được mô hình hoá ở DB nên chưa áp.
// Frontend CHƯA có màn này: hợp đồng JSON (snake_case) mô tả ở README backend, mục Đặt vé.
import { Controller, Get, Injectable, Param, Query } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { forbidden, invalid, notFound } from '../common/api-error';
import { Auth, AuthCtx, RequirePermission } from '../common/auth';
import { visibleStationIds } from '../common/hr-access';
import { IdPipe } from '../common/id.pipe';
import { parseDate } from '../common/rules';
import { fold } from '../common/booking-rules';

const MAX_ID = Number.MAX_SAFE_INTEGER;
const STATUSES = ['hold', 'sold', 'cancelled', 'transferred'];

// Query danh sách vé của Admin: ngày, từ khóa, trạng thái, trạm, phân trang.
class TicketQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  /** hold | sold | cancelled | transferred | all | active; mặc định active = vé còn hiệu lực (hold[[:space:]]+ sold). */
  @IsOptional() @IsIn([...STATUSES, 'all', 'active']) status?: string;
  @IsOptional() @IsString() trip_id?: string;
  @IsOptional() @IsString() @MaxLength(10) date_from?: string;
  @IsOptional() @IsString() @MaxLength(10) date_to?: string;
  @IsOptional() @IsIn(['Khách trạm', 'Trung chuyển', 'Rước đường']) guest_type?: string;
  @IsOptional() @IsString() agent_id?: string;
  @IsOptional() @IsString() station_id?: string;
  @IsOptional() @IsString() @MaxLength(40) staff_id?: string;
  @IsOptional() @IsString() customer_id?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() page_size?: string;
}
// Query danh sách khách hàng: từ khóa, phân trang.
class CustomerQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() page?: string;
  @IsOptional() @IsString() page_size?: string;
  /** Frontend phân trang theo limit / offset (ưu tiên hơn page / page_size). */
  @IsOptional() @IsString() limit?: string;
  @IsOptional() @IsString() offset?: string;
  /** code = mã KH tăng dần; trips = số chuyến giảm dần; bỏ trống = khách có chuyến gần nhất trước. */
  @IsOptional() @IsIn(['code', 'trips']) sort?: string;
  @IsOptional() @IsString() min_trips?: string;
  /** C35: has = khách đã đăng ký tài khoản, locked = tài khoản đang khóa; bỏ trống / all = mọi khách. */
  @IsOptional() @IsIn(['all', 'has', 'locked']) account?: string;
}
// Query thống kê khu vực rước khách: khoảng ngày chạy của phơi.
class PickupAreaQuery {
  @IsOptional() @IsString() @MaxLength(10) from?: string;
  @IsOptional() @IsString() @MaxLength(10) to?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const int = (v: string | undefined, what: string) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX_ID) throw invalid('VALIDATION_ERROR', `${what} không hợp lệ.`);
  return BigInt(n);
};
const paging = (q: { page?: string; page_size?: string; limit?: string; offset?: string }) => {
  if (q.limit != null || q.offset != null) return { size: Math.min(100, Math.max(1, Number(q.limit) || 20)), offset: Math.max(0, Number(q.offset) || 0) };
  const size = Math.min(100, Math.max(1, Number(q.page_size) || 20));
  return { size, offset: (Math.max(1, Number(q.page) || 1) - 1) * size };
};
const likeOf = (q: string | undefined) => {
  const kw = fold(q).trim();
  return kw ? `%${kw.replace(/[\\%_]/g, '\\$&')}%` : null;
};

// Nghiệp vụ tra cứu vé / khách ở màn Admin (đọc): danh sách vé kèm tiền (v_ticket), lịch sử phiên bản, thống kê khách dựng từ vé; giới hạn theo trạm xem được.
@Injectable()
export class TicketAdminService {
  constructor(private readonly db: PrismaService) {}

  // Tập trạm người gọi xem được (null = mọi trạm, admin gốc).
  private async scope(ctx: AuthCtx): Promise<bigint[] | null> {
    const v = await visibleStationIds(this.db, ctx);
    return v == null ? null : [...v].map(BigInt);
  }
  // Điều kiện SQL lọc vé theo trạm bán nằm trong tập xem được.
  private scoped(scope: bigint[] | null) {
    return scope ? Prisma.sql`t.selling_station_id = ANY(${scope}::bigint[])` : Prisma.sql`TRUE`;
  }

  /** v_ticket_list: một dòng / vé kèm số tiền (v_ticket), phơi hiện tại, người đặt / bán, đại lý, hoa hồng (quyết định 19). */
  async listTickets(ctx: AuthCtx, q: TicketQuery) {
    const scope = await this.scope(ctx);
    const w: Prisma.Sql[] = [this.scoped(scope)];
    const status = q.status ?? 'active';
    if (status === 'active') w.push(Prisma.sql`t.status IN ('hold', 'sold')`);
    else if (status !== 'all') w.push(Prisma.sql`t.status = ${status}`);
    const like = likeOf(q.q);
    if (like) {
      w.push(Prisma.sql`(lower(t.ticket_no) LIKE ${like} OR lower(unaccent(COALESCE(t.customer_name, ''))) LIKE ${like} OR COALESCE(t.phone, '') LIKE ${like}
        OR array_to_string(t.phone_extra, ',') LIKE ${like} OR lower(COALESCE(c.customer_code, '')) LIKE ${like})`);
    }
    const tripId = int(q.trip_id, 'Phơi');
    if (tripId) w.push(Prisma.sql`t.trip_id = ${tripId}`);
    for (const [v, op] of [[q.date_from, '>='], [q.date_to, '<=']] as const) {
      if (!v) continue;
      if (!parseDate(v)) throw invalid('INVALID_DATE', 'Ngày không hợp lệ (dd/mm/yyyy).');
      w.push(Prisma.sql`tr.trip_date ${Prisma.raw(op)} ${v}::date`);
    }
    if (q.guest_type) w.push(Prisma.sql`t.guest_type = ${q.guest_type}`);
    const agent = int(q.agent_id, 'Đại lý');
    if (agent) w.push(Prisma.sql`t.agent_id = ${agent}`);
    const station = int(q.station_id, 'Trạm');
    if (station) {
      if (scope && !scope.includes(station)) throw forbidden('Bạn không xem được vé của trạm này.');
      w.push(Prisma.sql`(t.booked_station_id = ${station} OR t.selling_station_id = ${station})`);
    }
    if (q.staff_id) {
      if (!UUID.test(q.staff_id)) throw invalid('VALIDATION_ERROR', 'Nhân viên không hợp lệ.');
      w.push(Prisma.sql`(t.booked_by = ${q.staff_id}::uuid OR t.sold_by = ${q.staff_id}::uuid)`);
    }
    const customer = int(q.customer_id, 'Khách hàng');
    if (customer) w.push(Prisma.sql`t.customer_id = ${customer}`);
    const where = Prisma.sql`WHERE ${Prisma.join(w, ' AND ')}`;
    const from = Prisma.sql`FROM tickets t JOIN v_ticket v ON v.ticket_id = t.id JOIN trips tr ON tr.id = t.trip_id LEFT JOIN customers c ON c.id = t.customer_id`;
    const { size, offset } = paging(q);
    const [items, total] = await Promise.all([
      this.db.$queryRaw<Record<string, unknown>[]>`
        SELECT t.id::int AS ticket_id, t.ticket_no, t.status, t.channel, t.group_ticket_id::int AS group_ticket_id, t.customer_id::int AS customer_id, c.customer_code, t.customer_name, t.phone, t.phone_extra,
               t.guest_type, t.first_stop, t.last_stop, t.pickup_address, t.dropoff_address, t.has_luggage, t.luggage_note, t.note, t.unit_price, t.is_double_seat, t.zero_price_reason,
               t.agent_id::int AS agent_id, t.agent_name, t.agent_commission_rate::float8 AS agent_commission_rate,
               CASE WHEN t.status IN ('hold', 'sold') THEN round(v.total_amount * COALESCE(t.agent_commission_rate, 0) / 100)::int ELSE 0 END AS commission_amount,
               v.seat_count, v.sub_seat_count, v.total_amount, v.deposit_amount, v.paid_amount, v.remaining_amount, v.retained_amount,
               COALESCE((SELECT array_agg(s.seat_code ORDER BY s.id) FROM trip_seats s WHERE s.ticket_id = t.id), '{}') AS seat_codes,
               t.sold_phase, t.sold_at, t.created_at, t.updated_at,
               tr.id::int AS trip_id, tr.name AS trip_name, to_char(tr.trip_date, 'YYYY-MM-DD') AS depart_date, to_char(tr.departure_time, 'HH24:MI:SS') AS depart_time,
               (SELECT r.label FROM routes r WHERE r.id = tr.route_id) AS route_label,
               COALESCE(be.full_name, bu.display_name, bu.username::text) AS booked_by_name, be.employee_code AS booked_by_code, (SELECT s.name FROM stations s WHERE s.id = t.booked_station_id) AS booked_station_name,
               COALESCE(se.full_name, su.display_name, su.username::text) AS sold_by_name, se.employee_code AS sold_by_code, (SELECT s.name FROM stations s WHERE s.id = t.selling_station_id) AS selling_station_name
        ${from} JOIN users bu ON bu.user_id = t.booked_by LEFT JOIN employees be ON be.id = bu.employee_id JOIN users su ON su.user_id = t.sold_by LEFT JOIN employees se ON se.id = su.employee_id
        ${where} ORDER BY t.created_at DESC, t.id DESC LIMIT ${size} OFFSET ${offset}`,
      this.db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n ${from} ${where}`,
    ]);
    return { items, total: total[0]?.n ?? 0 };
  }

  /** v_ticket_timeline (cần view_ticket_history): mọi bản chụp của MỘT vé theo version_no — ai, lúc nào, đổi gì, tên / SĐT cũ, khoản tiền / ghế hủy gây ra. */
  async timeline(ctx: AuthCtx, id: number) {
    const scope = await this.scope(ctx);
    const [own] = await this.db.$queryRaw<{ ok: boolean }[]>`SELECT ${this.scoped(scope)} AS ok FROM tickets t WHERE t.id = ${BigInt(id)}`;
    if (!own) throw notFound('Không tìm thấy vé.');
    if (!own.ok) throw forbidden('Bạn không xem được vé của trạm này.');
    const versions = await this.db.$queryRaw<Record<string, unknown>[]>`
      SELECT h.version_no, h.event_type, h.reason, h.changed_fields, h.acted_at, COALESCE(ae.full_name, au.display_name, au.username::text) AS acted_by_name, ae.employee_code AS acted_by_code,
             (SELECT s.name FROM stations s WHERE s.id = h.acted_station_id) AS acted_station_name,
             p.kind AS payment_kind, p.amount AS payment_amount, p.method AS payment_method, p.reason AS payment_reason,
             c.seat_code AS cancelled_seat, c.reason AS cancel_reason, c.prev_status AS cancel_prev_status, h.activity_log_id::int AS activity_log_id,
             h.ticket_no, h.status, h.customer_name, h.phone, h.phone_extra, h.guest_type, h.first_stop, h.last_stop, h.pickup_address, h.dropoff_address, h.has_luggage, h.luggage_note, h.note,
             h.unit_price, h.is_double_seat, h.zero_price_reason, h.agent_name, h.agent_commission_rate::float8 AS agent_commission_rate, h.seat_codes, h.seat_count, h.sub_seat_count, h.total_amount, h.paid_amount,
             h.trip_depart_at, h.trip_route_name, h.vehicle_plate
      FROM v_ticket_timeline h JOIN users au ON au.user_id = h.acted_by LEFT JOIN employees ae ON ae.id = au.employee_id
      LEFT JOIN ticket_payments p ON p.id = h.payment_id LEFT JOIN seat_cancellations c ON c.id = h.cancellation_id
      WHERE h.ticket_id = ${BigInt(id)} ORDER BY h.version_no`;
    return { ticket_id: id, versions: versions.map((v) => ({ ...v, seat_codes: String(v.seat_codes ?? '').split(',').filter(Boolean), changed_fields: String(v.changed_fields ?? '').split(',').filter(Boolean) })) };
  }

  /** v_customer: khách theo SĐT chính (B14); số lần đi / tuyến hay đi / lần đầu / lần cuối dựng từ vé còn hiệu lực, không lưu. */
  async listCustomers(ctx: AuthCtx, q: CustomerQuery) {
    const scope = await this.scope(ctx);
    const like = likeOf(q.q);
    const conds = [
      like ? Prisma.sql`(lower(c.customer_code) LIKE ${like} OR COALESCE(c.phone, '') LIKE ${like} OR lower(unaccent(COALESCE(c.full_name, ''))) LIKE ${like})` : null,
      q.account === 'has' ? Prisma.sql`a.id IS NOT NULL` : q.account === 'locked' ? Prisma.sql`a.status = 'locked'` : null,
    ].filter((x): x is Prisma.Sql => x != null);
    const search = conds.length ? Prisma.sql`WHERE ${Prisma.join(conds, ' AND ')}` : Prisma.empty;
    const { size, offset } = paging(q);
    const minTrips = Math.max(0, Math.floor(Number(q.min_trips) || 0));
    const having = [scope ? Prisma.sql`count(t.id) > 0` : null, minTrips ? Prisma.sql`(count(DISTINCT t.trip_id) FILTER (WHERE t.status IN ('hold', 'sold'))) >= ${minTrips}` : null].filter((x): x is Prisma.Sql => x != null);
    const order =
      q.sort === 'code' ? Prisma.sql`c.customer_code ASC`
      : q.sort === 'trips' ? Prisma.sql`trips_count DESC, c.id DESC`
      : Prisma.sql`max(tr.trip_date) FILTER (WHERE t.status IN ('hold', 'sold')) DESC NULLS LAST, c.id DESC`;
    const rows = await this.db.$queryRaw<(Record<string, unknown> & {
      total_rows: number; top_pair: string | null; first_seen: Date | null; last_seen: Date | null; account_id: bigint | null; account_status: string | null; account_verified_at: Date | null;
      account_created_at: Date | null; account_last_login_at: Date | null; account_locked_reason: string | null; account_locked_at: Date | null;
    })[]>`
      SELECT c.id::int AS customer_id, c.customer_code, c.phone, c.full_name, c.created_at,
             (count(t.id) FILTER (WHERE t.status IN ('hold', 'sold')))::int AS tickets_count,
             (count(DISTINCT t.trip_id) FILTER (WHERE t.status IN ('hold', 'sold')))::int AS trips_count,
             COALESCE(sum(v.seat_count) FILTER (WHERE t.status IN ('hold', 'sold')), 0)::int AS seats_count,
             COALESCE(sum(v.total_amount) FILTER (WHERE t.status IN ('hold', 'sold')), 0)::int AS total_amount,
             (count(t.id) FILTER (WHERE t.status = 'sold'))::int AS sold_tickets_count,
             (count(t.id) FILTER (WHERE t.status = 'hold'))::int AS booked_tickets_count,
             (count(t.id) FILTER (WHERE t.status = 'cancelled'))::int AS cancelled_tickets_count,
             COALESCE(sum(v.seat_count) FILTER (WHERE t.status = 'sold'), 0)::int AS sold_seats_count,
             COALESCE(sum(v.total_amount) FILTER (WHERE t.status = 'sold'), 0)::int AS sold_amount,
             (SELECT count(*)::int FROM seat_cancellations sc JOIN tickets st ON st.id = sc.ticket_id WHERE st.customer_id = c.id ${scope ? Prisma.sql`AND st.selling_station_id = ANY(${scope}::bigint[])` : Prisma.empty}) AS cancelled_seats_count,
             to_char(min(tr.trip_date) FILTER (WHERE t.status IN ('hold', 'sold')), 'YYYY-MM-DD') AS first_trip_date,
             to_char(max(tr.trip_date) FILTER (WHERE t.status IN ('hold', 'sold')), 'YYYY-MM-DD') AS last_trip_date,
             mode() WITHIN GROUP (ORDER BY r.label) FILTER (WHERE t.status IN ('hold', 'sold')) AS top_route,
             mode() WITHIN GROUP (ORDER BY t.first_stop || chr(1) || t.last_stop) FILTER (WHERE t.status IN ('hold', 'sold')) AS top_pair,
             min(t.created_at) FILTER (WHERE t.status IN ('hold', 'sold')) AS first_seen, max(t.created_at) FILTER (WHERE t.status IN ('hold', 'sold')) AS last_seen,
             a.id AS account_id, a.status AS account_status, a.phone_verified_at AS account_verified_at, a.created_at AS account_created_at, a.last_login_at AS account_last_login_at, a.locked_reason AS account_locked_reason, a.locked_at AS account_locked_at,
             count(*) OVER ()::int AS total_rows
      FROM customers c
      LEFT JOIN customer_accounts a ON a.customer_id = c.id
      LEFT JOIN tickets t ON t.customer_id = c.id AND ${this.scoped(scope)}
      LEFT JOIN v_ticket v ON v.ticket_id = t.id LEFT JOIN trips tr ON tr.id = t.trip_id LEFT JOIN routes r ON r.id = tr.route_id
      ${search}
      GROUP BY c.id, a.id
      ${having.length ? Prisma.sql`HAVING ${Prisma.join(having, ' AND ')}` : Prisma.empty}
      ORDER BY ${order}
      LIMIT ${size} OFFSET ${offset}`;
    return {
      items: rows.map(({ total_rows: _t, top_pair, first_seen, last_seen, account_id, account_status, account_verified_at, account_created_at, account_last_login_at, account_locked_reason, account_locked_at, ...r }) => {
        const [first_stop, last_stop] = top_pair ? top_pair.split(String.fromCharCode(1)) : [null, null];
        // Thêm tên trường theo hợp đồng frontend (trip_count, first_stop → last_stop, first_seen_at / last_seen_at) bên cạnh các trường cũ.
        const account = account_id == null
          ? { status: 'none', phone_verified_at: null, registered_at: null, last_login_at: null, locked_reason: null, locked_at: null }
          : { status: account_status, phone_verified_at: account_verified_at?.toISOString() ?? null, registered_at: account_created_at?.toISOString() ?? null, last_login_at: account_last_login_at?.toISOString() ?? null, locked_reason: account_locked_reason, locked_at: account_locked_at?.toISOString() ?? null };
        return { ...r, trip_count: r.trips_count, first_stop, last_stop, first_seen_at: first_seen?.toISOString() ?? null, last_seen_at: last_seen?.toISOString() ?? null, account };
      }),
      total: rows[0]?.total_rows ?? 0,
    };
  }

  /** Thống kê "Khu vực hay rước khách" (ERD_DatVe C29): vé hold / sold khác Khách trạm, theo ngày chạy của phơi; có điểm dừng → matched, không → unmatched theo chữ. */
  async pickupAreas(ctx: AuthCtx, q: PickupAreaQuery) {
    const scope = await this.scope(ctx);
    const from = q.from ? parseDate(q.from) : null;
    const to = q.to ? parseDate(q.to) : null;
    if ((q.from && !from) || (q.to && !to)) throw invalid('VALIDATION_ERROR', 'Ngày không hợp lệ (dd/mm/yyyy).');
    const where = Prisma.sql`t.status IN ('hold', 'sold') AND t.guest_type <> 'Khách trạm' AND ${this.scoped(scope)}
      ${from ? Prisma.sql`AND tr.trip_date >= ${from}` : Prisma.empty} ${to ? Prisma.sql`AND tr.trip_date <= ${to}` : Prisma.empty}`;
    const [matched, unmatched] = await Promise.all([
      this.db.$queryRaw<{ station_name: string; stop_name: string; pickups: number }[]>`
        SELECT s.name AS station_name, ss.name::text AS stop_name, count(*)::int AS pickups
        FROM tickets t JOIN trips tr ON tr.id = t.trip_id JOIN stop_stations ss ON ss.id = t.pickup_stop_id JOIN stations s ON s.id = ss.station_id
        WHERE ${where} GROUP BY s.name, ss.name ORDER BY pickups DESC, stop_name`,
      this.db.$queryRaw<{ text: string; pickups: number }[]>`
        SELECT min(btrim(regexp_replace(t.pickup_address, '[[:space:]]+', ' ', 'g'))) AS text, count(*)::int AS pickups
        FROM tickets t JOIN trips tr ON tr.id = t.trip_id
        WHERE t.pickup_stop_id IS NULL AND t.pickup_address IS NOT NULL AND btrim(t.pickup_address) <> '' AND ${where}
        GROUP BY lower(btrim(regexp_replace(t.pickup_address, '[[:space:]]+', ' ', 'g'))) ORDER BY pickups DESC, text`,
    ]);
    return { matched, unmatched };
  }

  /** Một khách[[:space:]]+ các vé gần nhất (cùng phạm vi trạm). */
  async customer(ctx: AuthCtx, id: number) {
    const c = await this.db.customer.findUnique({ where: { id: BigInt(id) }, select: { customer_code: true } });
    if (!c) throw notFound('Không tìm thấy khách hàng.');
    const [summary, tickets] = await Promise.all([
      this.listCustomers(ctx, { q: c.customer_code, page: '1', page_size: '100' }),
      this.listTickets(ctx, { customer_id: String(id), status: 'all', page: '1', page_size: '50' }),
    ]);
    const mine = summary.items.find((x) => (x as { customer_id?: number }).customer_id === id);
    if (!mine) throw forbidden('Bạn không xem được khách hàng này.');
    return { ...mine, tickets: tickets.items };
  }
}

const id = () => new IdPipe(MAX_ID);

// Route /api/admin: GET tickets (view_tickets), tickets/:id/timeline (view_ticket_history), customers và customers/:id (view_customers).
@Controller('admin')
export class TicketAdminController {
  constructor(private readonly admin: TicketAdminService) {}

  @RequirePermission('view_tickets') @Get('tickets')
  tickets(@Auth() ctx: AuthCtx, @Query() q: TicketQuery) { return this.admin.listTickets(ctx, q); }
  @RequirePermission('view_ticket_history') @Get('tickets/:id/timeline')
  timeline(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.admin.timeline(ctx, i); }
  @RequirePermission('view_customers') @Get('customers/pickup-areas')
  pickupAreas(@Auth() ctx: AuthCtx, @Query() q: PickupAreaQuery) { return this.admin.pickupAreas(ctx, q); }
  @RequirePermission('view_customers') @Get('customers')
  customers(@Auth() ctx: AuthCtx, @Query() q: CustomerQuery) { return this.admin.listCustomers(ctx, q); }
  @RequirePermission('view_customers') @Get('customers/:id')
  customer(@Auth() ctx: AuthCtx, @Param('id', id()) i: number) { return this.admin.customer(ctx, i); }
}
