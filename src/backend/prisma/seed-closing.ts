// Dữ liệu mẫu Kết phơi + Kết ca, lấy từ dữ liệu giả của frontend (entities/closing/api/mock/closingMock.ts) nhưng đi qua đúng luồng thật:
// vé + tiền -> Khởi hành (trip_manifest + trip_part BASE + tiền ứng) -> Re-open -> Đóng Re-open (trip_part REOPEN) -> nhận lại tiền ứng -> Đóng băng (trip_closing)
// và kết ca (confirmShiftCore, cùng hàm API dùng). Idempotent: bỏ qua nếu đã có kết ca nào. Phơi cũ đã có manifest (seed trước khi có module này) được bổ sung phần gốc + tiền ứng.
import type { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { employeeCode } from '../src/common/hr-rules';
import { capturePart, confirmShiftCore, computeSummary, writeTripClosing } from '../src/common/closing-core';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
const hrs = (h: number) => new Date(Date.now() - h * 3_600_000);
const day = (offset: number) => new Date(`${new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
const at = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

const KDV = '508 Kinh Dương Vương - Bến xe Long Xuyên (09:00)'; // mock phơi 3: đã khởi hành, tiền ứng 500k chưa nhận lại
const BD = 'Bến xe Bình Dương - Bến xe Tân Châu (13:00)'; // mock phơi 4: đang Re-open có phát sinh, tiền ứng 300k
const MD_TC = 'Bến xe Miền Đông - Bến xe Tân Châu (21:00)';
const F_NAME = 'Bến xe Miền Đông - Bến xe Tân Châu (19:30)'; // mock phơi 7: đã Re-open 1 lần, nhận lại 250k, ĐÃ KẾT PHƠI
const O_NAME = BD; // phơi quá 72 giờ chưa đóng băng (chuông nhắc)

interface Actor {
  id: string;
  station: bigint;
}

export async function seedClosing(prisma: PrismaClient, rootId: string) {
  const seeded = (await prisma.shiftClosing.count()) > 0; // phần phơi / kết ca chỉ seed một lần; tài khoản vai trò + dòng của nhân viên nghỉ việc luôn được bổ sung
  await ensureDemoStaff(prisma, rootId);
  const adminStation = (await prisma.station.findFirst({ where: { is_system: true } }))!.id;
  const who = async (username: string): Promise<Actor> => {
    const u = await prisma.user.findUnique({ where: { username }, include: { employee: { include: { stations: { where: { is_primary: true, valid_to: null } } } } } });
    const station = u?.employee?.stations[0]?.station_id;
    return u && station ? { id: u.user_id, station } : { id: rootId, station: adminStation };
  };
  const admin: Actor = { id: rootId, station: adminStation };
  const booker = await who('an.tongdai');
  const seller = await who('bich.phongve');
  const stations = new Map((await prisma.station.findMany()).map((s) => [s.name, s.id]));
  const agent = await prisma.agent.findFirst({ orderBy: { id: 'asc' } });
  const driver = await prisma.employee.findFirst({ where: { full_name: 'Lê Văn Cường' } });
  const helper = await prisma.employee.findFirst({ where: { full_name: 'Phạm Văn Giang' } });
  let phoneN = 0;

  // ---- phơi mới (nhân bản từ phơi có sẵn: cùng hướng / tuyến / loại xe / sơ đồ ghế) ----
  async function cloneTrip(srcName: string, name: string, dayOffset: number, time: string) {
    const old = await prisma.trip.findFirst({ where: { name, trip_date: day(dayOffset), is_template: false } });
    if (old) return old;
    const src = await prisma.trip.findFirstOrThrow({ where: { name: srcName, is_template: false }, orderBy: { id: 'asc' }, include: { seats: true } });
    const vehicle = await prisma.vehicle.findFirst({ where: { vehicle_type_id: src.vehicle_type_id, is_active: true }, orderBy: { id: 'asc' } });
    return prisma.trip.create({
      data: {
        name, trip_date: day(dayOffset), departure_time: at(time), direction_id: src.direction_id, route_id: src.route_id, from_station_id: src.from_station_id, to_station_id: src.to_station_id,
        vehicle_type_id: src.vehicle_type_id, base_price: src.base_price, vehicle_id: vehicle?.id ?? null, driver_id: driver?.id ?? null, helper_id: helper?.id ?? null, created_by: rootId,
        seats: { create: src.seats.map((s) => ({ seat_code: s.seat_code, floor_type: s.floor_type, is_hidden: s.is_hidden, price: src.base_price ?? 0 })) },
      },
    });
  }

  // ---- một vé 1 ghế (đã bán hoặc giữ chỗ), kèm bản chụp lịch sử "migrated" ----
  async function mkTicket(
    tx: Tx, tripId: bigint,
    o: { price: number; sold?: boolean; method?: 'Tiền mặt' | 'Chuyển khoản'; by: Actor; bookedBy?: Actor; when: Date; guest?: string; agent?: boolean; reopenId?: bigint; from?: string; to?: string; deposit?: number },
  ) {
    const trip = await tx.trip.findUniqueOrThrow({ where: { id: tripId } });
    const seat = await tx.tripSeat.findFirstOrThrow({ where: { trip_id: tripId, ticket_id: null, is_hidden: false, floor_type: { in: ['down', 'up'] } }, orderBy: { id: 'asc' } });
    const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ticket_no_seq') AS n`;
    const bookedBy = o.bookedBy ?? o.by;
    const sold = o.sold !== false;
    const from = o.from ?? 'Bến xe Miền Đông';
    const to = o.to ?? 'Bến xe Tân Châu';
    const t = await tx.ticket.create({
      data: {
        trip_id: tripId, ticket_no: `SGCD-${String(n).padStart(4, '0')}`, status: sold ? 'sold' : 'hold', customer_name: `Khách mẫu ${n}`, phone: `0903${String(100000 + Number(n) * 7 + phoneN++).slice(-6)}`,
        phone_extra: [], guest_type: o.guest ?? 'Khách trạm', first_stop: from, last_stop: to, from_station_id: stations.get(from), to_station_id: stations.get(to),
        pickup_address: o.guest === 'Rước đường' ? 'Ngã tư Bình Phước' : null, unit_price: o.price, zero_price_reason: o.price === 0 ? 'Vé mời' : null, sold_at: sold ? o.when : null,
        agent_id: o.agent ? agent?.id ?? null : null, agent_name: o.agent ? agent?.name ?? null : null, agent_commission_rate: o.agent ? agent?.commission_rate ?? null : null,
        selling_station_id: o.by.station, sold_by: o.by.id, booked_station_id: bookedBy.station, booked_by: bookedBy.id, booked_at: o.when, sold_phase: o.reopenId ? 'POST_DEPART' : 'PRE_DEPART',
        reopen_event_id: o.reopenId ?? null, created_at: o.when, updated_at: o.when,
      },
    });
    await tx.tripSeat.update({ where: { id: seat.id }, data: { ticket_id: t.id } });
    const pays: { kind: 'deposit' | 'payment'; amount: number }[] = [];
    if (sold && o.price > 0 && !o.agent) pays.push({ kind: 'payment', amount: o.price });
    if (!sold && o.deposit) pays.push({ kind: 'deposit', amount: o.deposit });
    for (const p of pays) await tx.ticketPayment.create({ data: { ticket_id: t.id, ...p, method: o.method ?? 'Tiền mặt', station_id: o.by.station, created_by: o.by.id, paid_at: o.when, reopen_event_id: o.reopenId ?? null } });
    const cur = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
    const route = trip.route_id == null ? null : await tx.route.findUnique({ where: { id: trip.route_id }, select: { label: true } });
    const { id: _id, created_at: _c, updated_at: _u, hold_expires_at: _h, booked_at: _ba, booked_origin_id: _bo, sold_origin_id: _so, pax_order: _po, payment_order_id: _pi, ...snap } = cur;
    await tx.ticketHistory.create({
      data: {
        ...snap, ticket_id: t.id, version_no: 1, event_type: 'migrated', seat_codes: seat.seat_code, seat_count: 1, sub_seat_count: 0, total_amount: o.price, paid_amount: pays.reduce((a, p) => a + p.amount, 0),
        trip_depart_at: new Date(`${trip.trip_date.toISOString().slice(0, 10)}T${trip.departure_time.toISOString().slice(11, 19)}+07:00`), trip_route_name: route?.label ?? trip.name,
        acted_by: o.by.id, acted_station_id: o.by.station, acted_at: o.when,
      },
    });
    return t;
  }
  const many = async (tx: Tx, tripId: bigint, n: number, o: Parameters<typeof mkTicket>[2]) => {
    for (let i = 0; i < n; i++) await mkTicket(tx, tripId, { ...o, when: new Date(o.when.getTime() + i * 60_000) });
  };

  // ---- Khởi hành: manifest + phần gốc + bản tiền ứng số 1 (cùng việc fn_depart_trip) ----
  async function depart(tx: Tx, trip: { id: bigint; name: string; trip_date: Date; departure_time: Date }, advance: number, when: Date) {
    const veh = await tx.trip.findUniqueOrThrow({ where: { id: trip.id }, select: { vehicle_id: true, driver_id: true, helper_id: true } });
    const plate = veh.vehicle_id == null ? null : (await tx.vehicle.findUnique({ where: { id: veh.vehicle_id }, select: { plate: true } }))?.plate ?? null;
    await tx.tripManifest.create({
      data: {
        trip_id: trip.id, status: 'DEPARTED', trip_label: trip.name, trip_date: trip.trip_date, departure_time: trip.departure_time, plate, driver_name: driver?.full_name ?? null,
        helper_name: helper?.full_name ?? null, created_by: rootId, created_at: when, advance_amount: advance, advance_revision: 1,
      },
    });
    await capturePart(tx, { tripId: trip.id, type: 'BASE', by: rootId, stationId: adminStation, at: when });
    await tx.tripAdvanceGivenLog.create({ data: { trip_id: trip.id, revision: 1, advance_amount: advance, changed_by: rootId, station_id: adminStation, changed_at: when } });
  }
  const openReopen = (tx: Tx, tripId: bigint, seq: number, reason: string, when: Date) =>
    tx.tripReopenEvent.create({ data: { trip_id: tripId, seq, status: 'OPEN', reason, opened_at: when, opened_by: rootId } }).then(async (e) => {
      await tx.tripManifest.update({ where: { trip_id: tripId }, data: { status: 'REOPEN' } });
      return e;
    });
  async function closeReopen(tx: Tx, tripId: bigint, eventId: bigint, when: Date) {
    await capturePart(tx, { tripId, type: 'REOPEN', reopenEventId: eventId, by: rootId, stationId: adminStation, at: when });
    await tx.tripReopenEvent.update({ where: { id: eventId }, data: { status: 'CLOSED', closed_at: when, closed_by: rootId } });
    await tx.tripManifest.update({ where: { trip_id: tripId }, data: { status: 'REOPEN_CLOSED' } });
  }
  async function receive(tx: Tx, tripId: bigint, advance: number, returned: number, reason: string, when: Date) {
    const r = await tx.tripAdvanceReturn.create({
      data: { trip_id: tripId, received_by: rootId, station_id: adminStation, received_at: when, advance_amount: advance, returned_amount: returned, shortfall_reason: returned < advance ? reason : null, revision: 1 },
    });
    await tx.tripAdvanceReturnLog.create({ data: { trip_advance_return_id: r.id, revision: 1, returned_amount: returned, shortfall_reason: returned < advance ? reason : null, changed_by: rootId, station_id: adminStation, changed_at: when } });
  }
    if (!seeded) {
  // ===== A. Phơi F (mock phơi 7): đã Re-open 1 lần, nhận lại tiền ứng 250k, ĐÃ KẾT PHƠI; kèm hai lần kết ca của admin =====
  const F = await cloneTrip(MD_TC, F_NAME, -6, '19:30');
  await prisma.$transaction(
    async (tx) => {
      await many(tx, F.id, 6, { price: 290_000, by: admin, when: hrs(100), from: 'Bến xe Miền Đông', to: 'Bến xe Long Xuyên' });
      // Kết ca #1 của admin (mock: lịch sử kết ca cũ): 6 vé tiền mặt, chi 150k nước uống cho khách.
      const c1 = await confirmShiftCore(tx, {
        userId: rootId, stationId: adminStation, onBehalfBy: null, actualCash: 0, actualTransfer: 0, diff: 0, expenses: [{ reason: 'Mua nước cho hành khách', amount: 150_000, approver: 'Trưởng ca' }],
        note: null, closedAt: hrs(50),
      });
      if (!c1) throw new Error('seedClosing: kết ca #1 rỗng');
      await many(tx, F.id, 4, { price: 290_000, by: seller, bookedBy: booker, when: hrs(95), from: 'Bến xe Miền Đông', to: 'Bến xe Long Xuyên' });
      await many(tx, F.id, 5, { price: 280_000, by: seller, bookedBy: booker, method: 'Chuyển khoản', when: hrs(94), from: 'Bến xe Bình Dương', to: 'Bến xe Long Xuyên' });
      await many(tx, F.id, 2, { price: 100_000, by: admin, guest: 'Rước đường', when: hrs(93), from: 'Bến xe Miền Đông', to: 'Bến xe Long Xuyên' });
      await many(tx, F.id, 3, { price: 200_000, by: seller, bookedBy: booker, agent: true, when: hrs(92), from: 'Bến xe Cần Thơ', to: 'Bến xe Long Xuyên' });
      await depart(tx, F, 400_000, hrs(72));
      const ev = await openReopen(tx, F.id, 1, 'Bán thêm vé sau giờ khởi hành', hrs(70));
      await mkTicket(tx, F.id, { price: 280_000, by: admin, when: hrs(69.5), reopenId: ev.id, from: 'Bến xe Miền Đông', to: 'Bến xe Long Xuyên' });
      await closeReopen(tx, F.id, ev.id, hrs(69));
      await receive(tx, F.id, 400_000, 250_000, 'Đổ xăng dọc đường', hrs(60));
      await writeTripClosing(tx, { tripId: F.id, by: rootId, stationId: adminStation, summary: await computeSummary(tx, F.id, null), note: null, at: hrs(50) });
      // Kết ca #2 (mock: thiếu 10k tiền lẻ): rước đường 200k + vé Re-open 280k + tiền ứng đã đưa 400k - nhận lại 250k.
      const c2 = await confirmShiftCore(tx, {
        userId: rootId, stationId: adminStation, onBehalfBy: null, actualCash: 0, actualTransfer: 0, diff: -10_000, expenses: [], note: 'Thiếu 10k tiền lẻ', closedAt: hrs(26),
      });
      if (!c2) throw new Error('seedClosing: kết ca #2 rỗng');
    },
    { timeout: 120_000 },
  );

  // ===== B. Phơi quá 72 giờ chưa đóng băng (chuông nhắc): 5 vé mặt + 2 chuyển khoản + 2 vé 300k + 1 đại lý, tiền ứng 300k chưa nhận lại =====
  const O = await cloneTrip(BD, O_NAME, -6, '13:00');
  await prisma.$transaction(
    async (tx) => {
      await many(tx, O.id, 5, { price: 250_000, by: seller, bookedBy: booker, when: hrs(110), from: 'Bến xe Bình Dương', to: 'Bến xe Tân Châu' });
      await many(tx, O.id, 2, { price: 250_000, by: seller, bookedBy: booker, method: 'Chuyển khoản', when: hrs(109), from: 'Bến xe Bình Dương', to: 'Bến xe Tân Châu' });
      await many(tx, O.id, 2, { price: 300_000, by: seller, bookedBy: booker, when: hrs(108), from: 'Bến xe Bình Dương', to: 'Bến xe Tân Châu' });
      await many(tx, O.id, 1, { price: 250_000, by: seller, bookedBy: booker, agent: true, when: hrs(107), from: 'Bến xe Bình Dương', to: 'Bến xe Tân Châu' });
      await depart(tx, O, 300_000, hrs(80));
    },
    { timeout: 60_000 },
  );

  // ===== C. Hai phơi đã khởi hành sẵn từ seed cũ (KDV: chưa Re-open; BD: đang Re-open có phát sinh chưa chụp) =====
  for (const [name, advance, state] of [[KDV, 500_000, 'DEPARTED'], [BD, 300_000, 'REOPEN']] as const) {
    const trip = await prisma.trip.findFirst({ where: { name, is_template: false }, orderBy: { id: 'asc' } });
    if (!trip || trip.id === O.id) continue;
    await prisma.$transaction(
      async (tx) => {
        const m = await tx.tripManifest.findUnique({ where: { trip_id: trip.id } });
        if (!m) {
          await depart(tx, trip, advance, hrs(20));
          if (state === 'REOPEN') await openReopen(tx, trip.id, 1, 'Bổ sung khách', hrs(2));
        } else if (!(await tx.tripPart.findFirst({ where: { trip_id: trip.id, part_type: 'BASE' } }))) {
          // manifest tạo bởi seed cũ (chưa có phần gốc / tiền ứng): bổ sung. Trigger tiền ứng cần tắt tạm vì đây là dữ liệu khởi tạo, không phải thao tác sửa.
          await tx.$executeRaw`ALTER TABLE trip_manifests DISABLE TRIGGER trip_manifests_advance`;
          await tx.$executeRaw`UPDATE trip_manifests SET advance_amount = ${advance}, advance_revision = 1, created_by = COALESCE(created_by, ${rootId}::uuid) WHERE trip_id = ${trip.id}`;
          await tx.$executeRaw`ALTER TABLE trip_manifests ENABLE TRIGGER trip_manifests_advance`;
          await tx.$executeRaw`ALTER TABLE trip_advance_given_logs DISABLE TRIGGER trip_advance_given_logs_readonly`;
          await tx.$executeRaw`DELETE FROM trip_advance_given_logs WHERE trip_id = ${trip.id}`;
          await tx.$executeRaw`ALTER TABLE trip_advance_given_logs ENABLE TRIGGER trip_advance_given_logs_readonly`;
          await tx.tripAdvanceGivenLog.create({ data: { trip_id: trip.id, revision: 1, advance_amount: advance, changed_by: rootId, station_id: adminStation, changed_at: m.created_at } });
          await capturePart(tx, { tripId: trip.id, type: 'BASE', by: rootId, stationId: adminStation, at: m.created_at });
        }
        if (state === 'REOPEN') {
          // phát sinh chưa chụp: một vé bán thêm trong lúc Re-open (mock: SIM_SALE)
          const ev = await tx.tripReopenEvent.findFirst({ where: { trip_id: trip.id, status: 'OPEN' } });
          if (ev && !(await tx.ticket.count({ where: { trip_id: trip.id, reopen_event_id: ev.id } }))) {
            await mkTicket(tx, trip.id, { price: 250_000, by: admin, when: hrs(1), reopenId: ev.id, from: 'Bến xe Bình Dương', to: 'Bến xe Tân Châu' });
          }
        }
      },
      { timeout: 60_000 },
    );
  }
  }

  // ===== D. Nhân viên nghỉ việc (Hoàng Thị Phương, loại 'Nhân viên vé', trạng thái left) còn dòng chưa kết ca -> admin gốc kết thay (S13) =====
  const gone = await who('phuong.nghiviec');
  if (gone.id !== rootId && !(await prisma.ticket.count({ where: { sold_by: gone.id } }))) {
    const O2 = await prisma.trip.findFirst({ where: { name: O_NAME, trip_date: day(-6), is_template: false } });
    const open = O2 ? await prisma.tripReopenEvent.findFirst({ where: { trip_id: O2.id, status: 'OPEN' } }) : null;
    const tripId = open ? O2!.id : (await prisma.trip.findFirst({ where: { name: MD_TC, is_template: false, manifest: null }, orderBy: { id: 'asc' } }))?.id;
    if (tripId) {
      await prisma.$transaction(async (tx) => {
        await many(tx, tripId, 2, { price: 270_000, by: gone, when: hrs(90), from: 'Bến xe Miền Đông', to: 'Bến xe Tân Châu', ...(open ? { reopenId: open.id } : {}) });
      });
    }
  }
}

// Tài khoản mẫu theo vai trò (mật khẩu SEED_DEMO_PASSWORD, mặc định Demo12345, không bắt đổi) để test từng vai trò của Kết phơi / Kết ca. Idempotent theo tên đăng nhập.
const DEMO_ROLES: { type: string; permissions: string[]; username: string; name: string; phone: string; station: string }[] = [
  { type: 'Điều phối xe', permissions: ['assign_depart_reopen', 'sell_ticket', 'book_ticket'], username: 'dieuphoi.xe', name: 'Trương Quốc Điều', phone: '0901100001', station: 'Bến xe Miền Đông' },
  { type: 'Mở lại xe (Re-open)', permissions: ['edit_after_departure', 'sell_ticket', 'book_ticket'], username: 'reopen.nv', name: 'Đinh Thị Mở', phone: '0901100002', station: 'Bến xe Miền Đông' },
  { type: 'Trưởng phơi (kết phơi)', permissions: ['freeze_trip'], username: 'truong.phoi', name: 'Mai Văn Trưởng', phone: '0901100003', station: 'Bến xe Miền Đông' },
  { type: 'Nhân viên phòng vé', permissions: ['sell_ticket', 'book_ticket'], username: 'hoa.phongve', name: 'Lâm Thị Hoa', phone: '0901100004', station: 'Bến xe Bình Dương' },
];

async function ensureDemoStaff(prisma: PrismaClient, rootId: string) {
  const hash = await argon2.hash(process.env.SEED_DEMO_PASSWORD ?? 'Demo12345');
  const stationOf = async (name: string) => (await prisma.station.findFirst({ where: { name } }))?.id;
  for (const r of DEMO_ROLES) {
    if (await prisma.user.findUnique({ where: { username: r.username } })) continue;
    let type = await prisma.employeeType.findFirst({ where: { name: r.type } });
    if (!type) {
      const code = 'demo_' + r.username.replace(/[^a-z0-9]/g, '_');
      type = await prisma.employeeType.create({ data: { code, name: r.type, permissions: { create: r.permissions.map((permission_key) => ({ permission_key })) }, grantable: { create: [] } } });
    }
    const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('employee_code_seq') AS n`;
    const st = await stationOf(r.station);
    const emp = await prisma.employee.create({
      data: {
        employee_code: employeeCode(n), employee_type_id: type.id, full_name: r.name, phone_number: r.phone, hired_date: new Date('2026-01-01T00:00:00Z'), status_code: 'working', created_by: rootId, updated_by: rootId,
        typeHistory: { create: { employee_type_id: type.id, changed_by: rootId } }, statusHistory: { create: { status_code: 'working', changed_by: rootId } },
        stations: st ? { create: [{ station_id: st, is_primary: true, changed_by: rootId }] } : undefined,
      },
    });
    await prisma.user.create({ data: { employee_id: emp.id, username: r.username, password_hash: hash, must_change_password: false, created_by: rootId } });
  }
  // Nhân viên nghỉ việc: tài khoản + trạm chính để admin gốc kết thay được (S13).
  const gone = await prisma.employee.findFirst({ where: { full_name: 'Hoàng Thị Phương', status_code: 'left' }, include: { user: true } });
  if (gone && !gone.user) {
    const st = await stationOf('Bến xe Miền Đông');
    if (st) await prisma.employeeStation.create({ data: { employee_id: gone.id, station_id: st, is_primary: true, changed_by: rootId } });
    await prisma.user.create({ data: { employee_id: gone.id, username: 'phuong.nghiviec', password_hash: hash, must_change_password: false, created_by: rootId, is_active: false, locked_at: new Date(), locked_by: rootId, lock_reason: 'Nghỉ việc' } });
  }
}
