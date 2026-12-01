// Lõi tính số liệu phơi (ERD_KetPhoi P2, P3) dùng chung cho modules/closing.ts và prisma/seed.ts: A(t) = số liệu của CẢ PHƠI tính SỐNG từ ticket + ticket_payment,
// chụp thành trip_part (BASE lúc Khởi hành, REOPEN lúc Đóng Re-open, FINAL_ADJ chỉ cho dữ liệu migrate) và trip_closing (lúc Đóng băng).
import { Prisma } from '@prisma/client';
import type { Db } from '../prisma.service';
import { Category, ExpenseIn, Totals, categoryOf, combineTotals, diffOf, emptyTotals, payableOf, sumTotals } from './closing-rules';

export interface StationRow {
  station_id: number;
  station_name: string;
  ticket_count: number;
  passenger_count: number;
  amount: number;
}
export interface DenomRow {
  station_id: number;
  station_name: string;
  category: Category;
  unit_price: number | null;
  seat_count: number;
  amount: number;
}
export interface RoadsideRow {
  customer_name: string | null;
  phone: string | null;
  first_stop: string | null;
  last_stop: string | null;
  pickup_location: string | null;
  seat_count: number;
  seat_codes: string[];
  amount: number;
  is_agent_ticket: boolean;
}
export interface Summary {
  totals: Totals;
  stations: StationRow[];
  denominations: DenomRow[];
  roadside: RoadsideRow[];
}

interface TicketRow {
  station_id: bigint;
  guest_type: string;
  unit_price: number;
  agent: boolean;
  status: string;
  seats: number;
  codes: string | null;
  customer_name: string | null;
  phone: string | null;
  first_stop: string;
  last_stop: string;
  pickup_address: string | null;
}

/**
 * A(t): vé hold + sold của phơi (tính theo trạng thái HIỆN TẠI) và tiền của mọi vé thuộc phơi có paid_at <= `at` (null = bây giờ).
 * Vé đại lý (agent_id) không có doanh thu: loại khỏi total / paid / unpaid, tiền, theo trạm; chỉ ở agent_* và nhóm AGENT (P3).
 */
export async function computeSummary(db: Db, tripId: bigint, at: Date | null): Promise<Summary> {
  const tickets = await db.$queryRaw<TicketRow[]>`
    SELECT t.selling_station_id AS station_id, t.guest_type, t.unit_price, (t.agent_id IS NOT NULL) AS agent, t.status,
           (SELECT count(*)::int FROM trip_seats s WHERE s.ticket_id = t.id) AS seats,
           (SELECT string_agg(s.seat_code, ',' ORDER BY s.id) FROM trip_seats s WHERE s.ticket_id = t.id) AS codes,
           t.customer_name, t.phone, t.first_stop, t.last_stop, t.pickup_address
    FROM tickets t WHERE t.trip_id = ${tripId} AND t.status IN ('hold', 'sold') ORDER BY t.id`;
  const money = await db.$queryRaw<{ method: string; net: number }[]>`
    SELECT COALESCE(p.method, 'Tiền mặt') AS method,
           COALESCE(sum(CASE WHEN p.kind IN ('deposit', 'payment', 'transfer_in') THEN p.amount ELSE -p.amount END), 0)::int AS net
    FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id
    WHERE t.trip_id = ${tripId} AND t.agent_id IS NULL AND (${at}::timestamptz IS NULL OR p.paid_at <= ${at}::timestamptz) GROUP BY 1`;
  const names = new Map((await db.station.findMany({ select: { id: true, name: true } })).map((s) => [Number(s.id), s.name]));

  const totals = emptyTotals();
  const stations = new Map<number, StationRow>();
  const denoms = new Map<string, DenomRow>();
  const roadside: RoadsideRow[] = [];
  for (const t of tickets) {
    const st = Number(t.station_id);
    const amount = t.unit_price * t.seats;
    totals.ticket_count += 1;
    totals.passenger_count += t.seats;
    const cat = categoryOf({ agent: t.agent, guest_type: t.guest_type, unit_price: t.unit_price });
    const unit = cat === 'FARE' ? t.unit_price : null;
    const dk = `${st}|${cat}|${unit ?? ''}`;
    const d = denoms.get(dk) ?? { station_id: st, station_name: names.get(st) ?? '', category: cat, unit_price: unit, seat_count: 0, amount: 0 };
    d.seat_count += t.seats;
    d.amount += amount;
    denoms.set(dk, d);
    if (t.guest_type === 'Rước đường') {
      roadside.push({
        customer_name: t.customer_name, phone: t.phone, first_stop: t.first_stop, last_stop: t.last_stop, pickup_location: t.pickup_address, seat_count: t.seats,
        seat_codes: t.codes ? t.codes.split(',') : [], amount, is_agent_ticket: t.agent,
      });
    }
    if (t.agent) {
      totals.agent_ticket_count += 1;
      totals.agent_amount += amount;
      continue;
    }
    totals.total_amount += amount;
    if (t.status === 'sold') totals.paid_amount += amount;
    else totals.unpaid_amount += amount;
    if (t.guest_type === 'Rước đường') totals.roadside_passenger_count += t.seats;
    else totals.station_ticket_count += 1;
    const s = stations.get(st) ?? { station_id: st, station_name: names.get(st) ?? '', ticket_count: 0, passenger_count: 0, amount: 0 };
    s.ticket_count += 1;
    s.passenger_count += t.seats;
    s.amount += amount;
    stations.set(st, s);
  }
  for (const m of money) {
    if (m.method === 'Chuyển khoản') totals.transfer_amount += m.net;
    else totals.cash_amount += m.net;
  }
  // Luôn đủ các trạm cấu hình của phơi (trạm đi + trạm nhận thêm), kể cả trạm chưa phát sinh vé (ghi 0) — ERD_KetPhoi trip_closing_station.
  const cfg = await db.$queryRaw<{ station_id: bigint }[]>`
    SELECT from_station_id AS station_id FROM trips WHERE id = ${tripId} UNION SELECT station_id FROM trip_pickup_stations WHERE trip_id = ${tripId}`;
  for (const c of cfg) {
    const k = Number(c.station_id);
    if (!stations.has(k)) stations.set(k, { station_id: k, station_name: names.get(k) ?? '', ticket_count: 0, passenger_count: 0, amount: 0 });
  }
  const byStation = (a: { station_id: number }, b: { station_id: number }) => a.station_id - b.station_id;
  return {
    totals,
    stations: [...stations.values()].sort(byStation),
    denominations: [...denoms.values()].sort((a, b) => byStation(a, b) || a.category.localeCompare(b.category) || (a.unit_price ?? 0) - (b.unit_price ?? 0)),
    roadside,
  };
}

const PART_COLS = [
  'ticket_count', 'passenger_count', 'total_amount', 'paid_amount', 'unpaid_amount', 'agent_ticket_count', 'agent_amount', 'cash_amount', 'transfer_amount',
  'station_ticket_count', 'roadside_passenger_count',
] as const;

/** Tổng các phần (trip_part) đã chụp của phơi + tổng theo trạm. */
export async function sumParts(db: Db, tripId: bigint): Promise<{ totals: Totals; stations: Map<number, StationRow> }> {
  const parts = await db.tripPart.findMany({ where: { trip_id: tripId } });
  const totals = sumTotals(parts.map((p) => Object.fromEntries(PART_COLS.map((k) => [k, p[k]])) as unknown as Totals));
  const rows = parts.length ? await db.tripPartStation.findMany({ where: { trip_part_id: { in: parts.map((p) => p.id) } } }) : [];
  const stations = new Map<number, StationRow>();
  for (const r of rows) {
    const k = Number(r.station_id);
    const s = stations.get(k) ?? { station_id: k, station_name: '', ticket_count: 0, passenger_count: 0, amount: 0 };
    s.ticket_count += r.ticket_count;
    s.passenger_count += r.passenger_count;
    s.amount += r.amount;
    stations.set(k, s);
  }
  return { totals, stations };
}

/**
 * Chụp một phần (P2): phần = A(at) − tổng các phần đã chụp, ghi cùng bản chênh theo trạm. Gọi trong giao dịch đã khóa dòng trip FOR UPDATE.
 * Trả phần chênh vừa ghi.
 */
export async function capturePart(
  db: Db,
  o: { tripId: bigint; type: 'BASE' | 'REOPEN' | 'FINAL_ADJ'; reopenEventId?: bigint | null; by: string; stationId: bigint; summary?: Summary; settled?: { count: number; amount: number }; at?: Date },
): Promise<Totals> {
  const summary = o.summary ?? (await computeSummary(db, o.tripId, null));
  const prev = await sumParts(db, o.tripId);
  const delta = combineTotals(summary.totals, prev.totals, -1);
  const part = await db.tripPart.create({
    data: {
      trip_id: o.tripId, part_type: o.type, reopen_event_id: o.reopenEventId ?? null, captured_by: o.by, station_id: o.stationId, ...delta,
      settled_ticket_count: o.settled?.count ?? 0, settled_amount: o.settled?.amount ?? 0, ...(o.at ? { captured_at: o.at } : {}),
    },
  });
  const keys = new Set([...summary.stations.map((s) => s.station_id), ...prev.stations.keys()]);
  const now = new Map(summary.stations.map((s) => [s.station_id, s]));
  for (const k of keys) {
    const cur = now.get(k);
    const old = prev.stations.get(k);
    const d = { ticket_count: (cur?.ticket_count ?? 0) - (old?.ticket_count ?? 0), passenger_count: (cur?.passenger_count ?? 0) - (old?.passenger_count ?? 0), amount: (cur?.amount ?? 0) - (old?.amount ?? 0) };
    if (o.type !== 'BASE' && d.ticket_count === 0 && d.passenger_count === 0 && d.amount === 0) continue;
    await db.tripPartStation.create({ data: { trip_part_id: part.id, station_id: BigInt(k), ...d } });
  }
  return delta;
}

/** Ghi tổng thực tế của phơi (trip_closing + 3 bảng con) và đặt frozen_at / frozen_by trên trip_manifest (ERD_KetPhoi P1, P6). Gọi trong giao dịch đã khóa dòng trip. */
export async function writeTripClosing(db: Db, o: { tripId: bigint; by: string; stationId: bigint; summary: Summary; note: string | null; at?: Date }) {
  const c = await db.tripClosing.create({ data: { trip_id: o.tripId, closed_by: o.by, station_id: o.stationId, ...o.summary.totals, note: o.note, ...(o.at ? { closed_at: o.at } : {}) } });
  for (const s of o.summary.stations) await db.tripClosingStation.create({ data: { trip_closing_id: c.id, station_id: BigInt(s.station_id), ticket_count: s.ticket_count, passenger_count: s.passenger_count, amount: s.amount } });
  for (const d of o.summary.denominations) await db.tripClosingDenomination.create({ data: { trip_closing_id: c.id, station_id: BigInt(d.station_id), category: d.category, unit_price: d.unit_price, seat_count: d.seat_count, amount: d.amount } });
  for (const g of o.summary.roadside) await db.tripClosingRoadsideGuest.create({ data: { trip_closing_id: c.id, ...g, seat_codes: g.seat_codes.join(', ') } });
  await db.tripManifest.update({ where: { trip_id: o.tripId }, data: { frozen_at: c.closed_at, frozen_by: o.by } });
  return c;
}

// ---------- kết ca: câu SQL dùng chung cho báo cáo (SELECT) và ghi (INSERT ... SELECT) — ERD_KetCa S3, S5, S7 ----------

/** Dòng tiền chưa đếm (S3): thu nốt, cọc TIỀN MẶT, hoàn SAU BÁN; bỏ vé đại lý; mỗi dòng đúng một lần (UNIQUE payment_id). */
export const payBase = (start: Date) => Prisma.sql`p.paid_at > ${start} AND t.agent_id IS NULL
  AND (p.kind = 'payment' OR (p.kind = 'deposit' AND p.method = 'Tiền mặt') OR (p.kind = 'refund' AND p.after_sale))
  AND NOT EXISTS (SELECT 1 FROM shift_closing_payments c WHERE c.payment_id = p.id)`;
/** Lượt BÁN chưa đếm (S5): một dòng / sold_origin_id, vé còn status sold lúc kết. `seats` = số ghế của vé (vé nhóm 4 ghế tính 4 vé khi kết ca). */
export const soldRows = (start: Date, u?: string) => Prisma.sql`SELECT DISTINCT ON (t.sold_origin_id) t.id AS ticket_id, (SELECT GREATEST(1, count(*))::int FROM trip_seats ts WHERE ts.ticket_id = t.id) AS seats, t.sold_origin_id AS origin, t.selling_station_id AS station_id, t.sold_by AS user_id, t.sold_at AS at
  FROM tickets t WHERE t.sold_at IS NOT NULL AND t.sold_at > ${start} AND t.status = 'sold' AND t.sold_origin_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM shift_closing_tickets c WHERE c.origin_ticket_id = t.sold_origin_id AND c.kind = 'sold')
    ${u ? Prisma.sql`AND t.sold_by = ${u}::uuid` : Prisma.empty}
  ORDER BY t.sold_origin_id, t.id`;
/** Lượt ĐẶT chưa đếm (S5): vé còn hold / sold lúc kết (đặt rồi hủy không tính). */
export const bookedRows = (start: Date, u?: string) => Prisma.sql`SELECT DISTINCT ON (t.booked_origin_id) t.id AS ticket_id, (SELECT GREATEST(1, count(*))::int FROM trip_seats ts WHERE ts.ticket_id = t.id) AS seats, t.booked_origin_id AS origin, t.booked_station_id AS station_id, t.booked_by AS user_id, t.booked_at AS at
  FROM tickets t WHERE t.booked_at > ${start} AND t.status IN ('hold', 'sold')
    AND NOT EXISTS (SELECT 1 FROM shift_closing_tickets c WHERE c.origin_ticket_id = t.booked_origin_id AND c.kind = 'booked')
    ${u ? Prisma.sql`AND t.booked_by = ${u}::uuid` : Prisma.empty}
  ORDER BY t.booked_origin_id, t.id`;
/** Phần CHÊNH tiền ứng chưa đếm (S7): đã đưa → người Khởi hành; nhận lại → người Nhận lại. Phơi / dòng tạo trước mốc lấy revision 1 làm nền (S12). */
export const advanceRows = (start: Date, u?: string) => Prisma.sql`
  SELECT m.created_by AS user_id, m.trip_id, 'given'::text AS kind, (m.advance_amount - x.base - x.counted)::int AS amount, m.advance_revision AS revision, m.created_at AS at
  FROM trip_manifests m
  CROSS JOIN LATERAL (SELECT (CASE WHEN m.created_at <= ${start} THEN COALESCE((SELECT l.advance_amount FROM trip_advance_given_logs l WHERE l.trip_id = m.trip_id AND l.revision = 1), 0) ELSE 0 END) AS base,
                             COALESCE((SELECT sum(a.amount) FROM shift_closing_advances a WHERE a.trip_id = m.trip_id AND a.kind = 'given'), 0) AS counted) x
  WHERE m.created_by IS NOT NULL AND m.advance_amount - x.base - x.counted <> 0 ${u ? Prisma.sql`AND m.created_by = ${u}::uuid` : Prisma.empty}
  UNION ALL
  SELECT r.received_by, r.trip_id, 'returned'::text, (r.returned_amount - x.base - x.counted)::int, r.revision, r.received_at
  FROM trip_advance_returns r
  CROSS JOIN LATERAL (SELECT (CASE WHEN r.received_at <= ${start} THEN COALESCE((SELECT l.returned_amount FROM trip_advance_return_logs l WHERE l.trip_advance_return_id = r.id AND l.revision = 1), 0) ELSE 0 END) AS base,
                             COALESCE((SELECT sum(a.amount) FROM shift_closing_advances a WHERE a.trip_id = r.trip_id AND a.kind = 'returned'), 0) AS counted) x
  WHERE r.returned_amount - x.base - x.counted <> 0 ${u ? Prisma.sql`AND r.received_by = ${u}::uuid` : Prisma.empty}`;

export const SIGNED = Prisma.sql`CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END`;

/** Mốc bắt đầu đếm (cài đặt shift_closing_start_at, S12): dòng tiền / vé trước mốc coi như đã đếm. */
export async function shiftStartAt(db: Db): Promise<Date> {
  const v = (await db.appSetting.findUnique({ where: { key: 'shift_closing_start_at' } }))?.value ?? '2000-01-01T00:00:00Z';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? new Date('2000-01-01T00:00:00Z') : d;
}

export interface ShiftInput {
  userId: string;
  stationId: bigint;
  onBehalfBy: string | null;
  actualCash: number;
  actualTransfer: number;
  expenses: ExpenseIn[];
  note: string | null;
  /** Chỉ seed dùng để dựng lịch sử; mặc định clock_timestamp() của DB. */
  closedAt?: Date;
  /** Chỉ seed: có giá trị thì actual_cash = số phải nộp + diff (actual_transfer = 0), bỏ qua actualCash / actualTransfer. */
  diff?: number;
}
export interface ShiftResult {
  id: bigint;
  cash: number;
  transfer: number;
  expense: number;
  given: number;
  returned: number;
  payable: number;
  diff: number;
  /** Số dòng đếm được (tiền + vé + tiền ứng). */
  counted: number;
}

/**
 * fn_confirm_shift_closing (ERD_KetCa S10): chèn dòng con (ON CONFLICT DO NOTHING) rồi tính header TỪ CHÍNH các dòng vừa chèn → header luôn khớp bảng con.
 * Gọi trong giao dịch. Trả null nếu kết ca rỗng (không dòng đếm nào và không chi) — người gọi tự quyết định báo lỗi / hủy giao dịch.
 */
export async function confirmShiftCore(tx: Db, i: ShiftInput): Promise<ShiftResult | null> {
  // Hai lần kết ca của CÙNG một người (tự kết và admin kết thay) không chạy song song; các hàm đặt, bán, thu, hoàn không lấy khóa này (S2).
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${i.userId}, 0))`;
  const start = await shiftStartAt(tx);
  const last = await tx.shiftClosing.findFirst({ where: { user_id: i.userId, is_legacy: false }, orderBy: { closed_at: 'desc' }, select: { closed_at: true } });
  const [{ id }] = await tx.$queryRaw<{ id: bigint }[]>`SELECT nextval(pg_get_serial_sequence('shift_closings', 'id')) AS id`;

  const pays = await tx.$queryRaw<{ station_id: bigint; method: string; amt: number; n: number }[]>`
    WITH ins AS (
      INSERT INTO shift_closing_payments (shift_closing_id, payment_id, station_id)
      SELECT ${id}, p.id, p.station_id FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id WHERE p.created_by = ${i.userId}::uuid AND ${payBase(start)}
      ON CONFLICT (payment_id) DO NOTHING RETURNING payment_id, station_id)
    SELECT ins.station_id, COALESCE(p.method, 'Tiền mặt') AS method, sum(${SIGNED})::float8 AS amt, count(*)::int AS n FROM ins JOIN ticket_payments p ON p.id = ins.payment_id GROUP BY 1, 2`;
  const sold = await tx.$queryRaw<{ ticket_id: bigint; station_id: bigint; seats: number }[]>`
    WITH cand AS (${soldRows(start, i.userId)}),
    ins AS (
      INSERT INTO shift_closing_tickets (shift_closing_id, ticket_id, origin_ticket_id, kind, station_id, seat_count)
      SELECT ${id}, ticket_id, origin, 'sold', station_id, seats FROM cand ON CONFLICT (origin_ticket_id, kind) DO NOTHING RETURNING ticket_id, station_id)
    SELECT ins.ticket_id, ins.station_id, cand.seats FROM ins JOIN cand ON cand.ticket_id = ins.ticket_id`;
  const booked = await tx.$queryRaw<{ ticket_id: bigint; seats: number }[]>`
    WITH cand AS (${bookedRows(start, i.userId)}),
    ins AS (
      INSERT INTO shift_closing_tickets (shift_closing_id, ticket_id, origin_ticket_id, kind, station_id, seat_count)
      SELECT ${id}, ticket_id, origin, 'booked', station_id, seats FROM cand ON CONFLICT (origin_ticket_id, kind) DO NOTHING RETURNING ticket_id)
    SELECT ins.ticket_id, cand.seats FROM ins JOIN cand ON cand.ticket_id = ins.ticket_id`;
  // Số "vé" của ca = tổng GHẾ của các lượt bán / đặt (vé nhóm 4 ghế = 4), không phải số dòng vé.
  const soldSeats = sold.reduce((n, x) => n + Number(x.seats), 0);
  const bookedSeats = booked.reduce((n, x) => n + Number(x.seats), 0);
  const adv = await tx.$queryRaw<{ kind: string; amount: number; trip_id: bigint; label: string }[]>`
    WITH cand AS (${advanceRows(start, i.userId)})
    INSERT INTO shift_closing_advances (shift_closing_id, trip_id, kind, amount, revision)
    SELECT ${id}, trip_id, kind, amount, revision FROM cand ON CONFLICT (trip_id, kind, revision) DO NOTHING RETURNING kind, amount, trip_id,
      (SELECT to_char(tr.departure_time, 'HH24:MI') || ' - ' || COALESCE(r.label, tr.name) || ' (' || to_char(tr.trip_date, 'YYYY-MM-DD') || ')' FROM trips tr LEFT JOIN routes r ON r.id = tr.route_id WHERE tr.id = trip_id) AS label`;
  for (const e of i.expenses) {
    await tx.shiftClosingExpense.create({ data: { shift_closing_id: id, reason: e.reason.trim(), amount: e.amount, approver: e.approver?.trim() || null } });
  }
  // Tiền ứng đã đưa (phần dương) tự thành dòng chi "Ứng xe" mỗi phơi một dòng để khoản chi khớp tiền ứng (phần âm do sửa giảm vẫn chỉ nằm ở advance_given).
  const advRows = adv.filter((a) => a.kind === 'given' && a.amount > 0);
  for (const a of advRows) {
    await tx.shiftClosingExpense.create({ data: { shift_closing_id: id, reason: `Ứng xe: ${a.label ?? `phơi ${a.trip_id}`}`, amount: a.amount, trip_id: a.trip_id } });
  }
  const advanceExpense = advRows.reduce((s, a) => s + a.amount, 0);

  const counted = pays.reduce((s, p) => s + p.n, 0) + sold.length + booked.length + adv.length;
  if (counted === 0 && i.expenses.length === 0) return null;

  // Cọc đã nộp (S4, chỉ hiển thị): cọc ròng của các vé mình bán đã đếm lần này.
  const [dep] = sold.length
    ? await tx.$queryRaw<{ amt: number }[]>`
        SELECT COALESCE(sum(CASE WHEN p.kind IN ('deposit', 'transfer_in') THEN p.amount ELSE -p.amount END), 0)::float8 AS amt
        FROM ticket_payments p WHERE p.ticket_id = ANY(${sold.map((s) => s.ticket_id)}::bigint[]) AND NOT p.after_sale AND p.kind IN ('deposit', 'transfer_in', 'transfer_out', 'refund')`
    : [{ amt: 0 }];

  const perStation = new Map<string, { sold: number; cash: number; transfer: number }>();
  const slot = (sid: bigint) => {
    const k = String(sid);
    if (!perStation.has(k)) perStation.set(k, { sold: 0, cash: 0, transfer: 0 });
    return perStation.get(k)!;
  };
  for (const p of pays) slot(p.station_id)[p.method === 'Chuyển khoản' ? 'transfer' : 'cash'] += Number(p.amt);
  for (const s of sold) slot(s.station_id).sold += Number(s.seats);
  const sum = (f: (x: { sold: number; cash: number; transfer: number }) => number) => [...perStation.values()].reduce((a, x) => a + f(x), 0);
  const cash = sum((x) => x.cash);
  const transfer = sum((x) => x.transfer);
  const expense = i.expenses.reduce((s, e) => s + e.amount, 0) + advanceExpense;
  const given = adv.filter((a) => a.kind === 'given').reduce((s, a) => s + a.amount, 0);
  const returned = adv.filter((a) => a.kind === 'returned').reduce((s, a) => s + a.amount, 0);
  const payable = payableOf({ cash, transfer, expense, given, returned, advanceExpense });
  const actualCash = i.diff != null ? payable + i.diff : i.actualCash;
  const actualTransfer = i.diff != null ? 0 : i.actualTransfer;
  const diff = diffOf(actualCash, actualTransfer, payable);

  await tx.shiftClosing.create({
    data: {
      id, user_id: i.userId, closed_on_behalf_by: i.onBehalfBy, station_id: i.stationId, period_from: last ? (last.closed_at > start ? last.closed_at : start) : null,
      sold_ticket_count: soldSeats, booked_ticket_count: bookedSeats, deposit_prepaid_amount: Math.round(Number(dep.amt)), cash_amount: cash, transfer_amount: transfer,
      expense_amount: expense, advance_expense_amount: advanceExpense, advance_given_amount: given, advance_returned_amount: returned, payable_amount: payable, actual_cash: actualCash, actual_transfer: actualTransfer,
      diff_amount: diff, note: i.note, ...(i.closedAt ? { closed_at: i.closedAt } : {}),
    },
  });
  for (const [sid, x] of perStation) {
    await tx.shiftClosingStation.create({ data: { shift_closing_id: id, station_id: BigInt(sid), sold_ticket_count: x.sold, cash_amount: x.cash, transfer_amount: x.transfer } });
  }
  return { id, cash, transfer, expense, given, returned, payable, diff, counted };
}

/** Trạm chịu ghi của người thao tác: trạm chính đang áp dụng; admin gốc = trạm hệ thống "Admin" (ERD_DatVe B4). Null = chưa có trạm. */
export async function stationOfUser(db: Db, user: { isAdmin: boolean; employeeId: number | null }): Promise<bigint | null> {
  if (user.isAdmin) return (await db.station.findFirst({ where: { is_system: true }, select: { id: true } }))?.id ?? null;
  if (user.employeeId == null) return null;
  return (await db.employeeStation.findFirst({ where: { employee_id: BigInt(user.employeeId), is_primary: true, valid_to: null }, select: { station_id: true } }))?.station_id ?? null;
}
