// Quét API Kết phơi (= Đóng băng) + Kết ca end-to-end theo hợp đồng ở src/frontend/entities/closing/api/closingApi.ts (dữ liệu theo Plan/ERD_KetPhoi, Plan/ERD_KetCa).
// Cần backend đang chạy + DB đã seed. Chạy trên DB TEST nhân bản (xem README): API=http://localhost:8091/api TEST_DB=huenghia_test npm run test:closing
// TEST_DB (tuỳ chọn) bật các kiểm tra mức DB qua `docker exec huenghia-db-1 psql` (trigger bất biến, khóa đóng băng, nhắc việc quá hạn); bỏ qua nếu không đặt.
// Mỗi lần chạy tạo ~10 phơi ở ngày xa + 10 nhân viên / tài khoản thử; phơi đã khởi hành / đóng băng và sổ kết ca KHÔNG xóa được nên chỉ chạy trên DB test.
import { spawnSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8080/api';
const TEST_DB = process.env.TEST_DB ?? '';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : '')); };

class Client {
  cookie = '';
  async call(method, path, body) {
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const text = await res.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
}
const code = (r) => r.j?.error?.code;
const msg = (r) => r.j?.error?.message ?? '';
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);
let phoneN = 10;
const phone = () => `09${sfx}${String(phoneN++ % 100).padStart(2, '0')}`;
const psql = (sql) => {
  const r = spawnSync('docker', ['exec', 'huenghia-db-1', 'psql', '-U', 'huenghia', '-d', TEST_DB, '-tA', '-c', sql], { encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};

// ---------- đăng nhập admin + dữ liệu tham chiếu ----------
const anon = new Client();
const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

const [dirs, routes, stations, types, vehicles, employees] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employees'].map(async (p) => (await admin.get('/admin/' + p)).j));
const veh = vehicles.find((v) => v.is_active && types.find((t) => t.id === v.vehicle_type_id && t.scope === 'line' && t.is_passenger && t.default_layout_id != null));
const type = types.find((t) => t.id === veh?.vehicle_type_id);
const driver = employees.find((e) => e.license);
const route = routes.find((x) => x.active);
const dir = dirs.find((d) => d.id === route?.direction_id);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
if (!(veh && type && driver && route && dir && stFrom && stTo)) { console.log('thiếu dữ liệu tham chiếu', { veh, type, driver, route, dir, stFrom, stTo }); process.exit(1); }
const stA = stFrom, stB = stTo;
const agent = (await admin.get('/booking/agents')).j[0];

const mkTrip = async (n, time, crew = true) => {
  const d = day(40 + Math.floor(Math.random() * 300));
  const x = await admin.post('/admin/trips', {
    direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: time, vehicle_type_id: type.id, name: `Phơi kết phơi ${sfx}-${n}`, note: null, pickup_station_ids: [],
    depart_date: d, vehicle_id: crew ? veh.id : null, driver_id: crew ? driver.id : null, helper_id: null,
  });
  ok(x.s === 201, `tạo phơi test ${n}`, x);
  return x.j;
};

// DB nhân bản có thể còn dòng chưa đếm của admin (vé seed): kết ca nền một lần để các phép so sánh bên dưới bắt đầu từ 0.
{
  const b0 = (await admin.get('/closing/shift/report')).j;
  if (b0.stations.length || b0.sold_ticket_count || b0.booked_ticket_count || b0.advances.length) {
    const pay = b0.cash_amount + b0.transfer_amount - b0.advances.filter((a) => a.kind === 'given').reduce((n, a) => n + a.amount, 0) + b0.advances.filter((a) => a.kind === 'returned').reduce((n, a) => n + a.amount, 0);
    ok((await admin.post('/closing/shift', { actual_cash: pay, actual_transfer: 0, expenses: [], note: 'kết ca nền', on_behalf_of_user_id: null })).s === 201, 'admin kết ca nền (dòng seed chưa đếm)');
  }
}

// ---------- tạo nhân viên + tài khoản thử ----------
const PW = 'ClosingTest9x';
async function mkStaff(label, permissions, station) {
  const t = await admin.post('/admin/employee-types', { name: `Loại ${label} ${sfx}`, permissions, grantable_permissions: [] });
  ok(t.s === 201, `tạo loại ${label}`, t);
  const e = await admin.post('/admin/employees', {
    employee_type_id: t.j.id, full_name: `NV ${label} ${sfx}`, phone_number: '0900000000', status_code: 'working', hired_date: '2026-01-01',
    station_ids: station ? [station.id] : [], primary_station_id: station?.id ?? null, region_keys: [],
  });
  ok(e.s === 201, `tạo nhân viên ${label}`, e);
  const username = `${label.toLowerCase()}.${sfx}`;
  const u = await admin.post('/admin/users', { employee_id: e.j.id, username, password: 'Pass12345' });
  ok(u.s === 201, `tạo tài khoản ${label}`, u);
  const c = new Client();
  let l = await c.post('/auth/login', { username, password: 'Pass12345' });
  if (l.j?.user?.must_change_password) {
    ok((await c.post('/auth/change-password', { current_password: 'Pass12345', new_password: PW })).s < 300, `đổi mật khẩu ${label}`);
    await c.post('/auth/logout'); // luật một phiên: đăng xuất phiên đầu trước khi đăng nhập lại
    l = await c.post('/auth/login', { username, password: PW });
  }
  ok(l.s === 200, `đăng nhập ${label}`, l);
  return { c, name: `NV ${label} ${sfx}`, userId: u.j.user_id, empId: e.j.id, username };
}
const SELL = ['sell_ticket', 'book_ticket'];
const sA = await mkStaff('SellerA', [...SELL, 'cancel_sold_ticket'], stA);
const sB = await mkStaff('SellerB', SELL, stB);
const dsp = await mkStaff('Dispatch', ['assign_depart_reopen', ...SELL], stA);
const frz = await mkStaff('Freezer', ['freeze_trip'], stA);
const edt = await mkStaff('Editor', ['edit_after_departure', 'sell_ticket'], stA);
const pln = await mkStaff('Plain', [], stB);
const nos = await mkStaff('NoStation', SELL, null);
const lvr = await mkStaff('Leaver', SELL, stB);
const rsg = await mkStaff('Resign', SELL, stA);

// ---------- helper vé ----------
const info = (o = {}) => ({
  customer_name: `Khách ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name,
  pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, ...o,
});
const form = (o = {}) => ({ ...info(), unit_price: 250000, is_double_seat: false, zero_price_reason: null, ...o });
const sellNew = (c, trip, seats, o = {}, method = 'Tiền mặt') => c.post('/booking/tickets/sell', { trip_id: trip.id, seat_codes: seats, ...form(o), payment_method: method, rebook: false });
const book = (c, trip, seats, o = {}, deposit = null) => c.post('/booking/tickets', { trip_id: trip.id, seat_codes: seats, ...form(o), deposit, rebook: false });
const sellHold = (c, id, method, seats) => c.post(`/booking/tickets/${id}/sell`, { payment_method: method, ...(seats ? { seat_codes: seats } : {}) });
const cancelSeats = (c, trip, seats, refund = null) => c.post(`/booking/trips/${trip.id}/cancel-seats`, { seat_codes: seats, reason: 'Khách đổi ý', refund });

// =====================================================================================
// 1. Quyền truy cập + tham số
// =====================================================================================
const T1 = await mkTrip(1, '06:00');
const urls = [
  ['GET', `/closing/trips/${T1.id}/depart-preview`], ['GET', `/closing/trips/${T1.id}/manifest`], ['POST', `/closing/trips/${T1.id}/depart`], ['POST', `/closing/trips/${T1.id}/reopen`],
  ['POST', `/closing/trips/${T1.id}/reopen/close`], ['POST', `/closing/trips/${T1.id}/freeze`], ['POST', `/closing/trips/${T1.id}/advance-return`], ['PATCH', `/closing/trips/${T1.id}/advance-return`],
  ['PATCH', `/closing/trips/${T1.id}/advance-given`], ['GET', '/closing/shift/report'], ['GET', '/closing/shift/history'], ['GET', '/closing/shift/pending-staff'], ['POST', '/closing/shift'],
  ['GET', '/closing/reminders/trips'], ['GET', '/closing/reminders/shifts'],
];
for (const [m, u] of urls) ok((await anon.call(m, u, m === 'GET' ? undefined : {})).s === 401, `401 khi chưa đăng nhập ${m} ${u}`);
ok((await admin.get('/closing/trips/abc/manifest')).s === 404, 'id không phải số → 404');
ok((await admin.get('/closing/trips/999999999/manifest')).s === 404, 'phơi không có → 404');
ok((await admin.get('/closing/trips/999999999/depart-preview')).s === 404, 'depart-preview phơi không có → 404');
const tpl = (await admin.get('/admin/trip-templates')).j?.[0];
if (tpl) ok((await admin.get(`/closing/trips/${tpl.id}/manifest`)).s === 404, 'phơi mẫu không phải phơi thật → 404');

// =====================================================================================
// 2. Bán vé trên T1 trước khởi hành (nguồn số liệu)
// =====================================================================================
const seatsOf = async (t) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra').map((s) => s.seat_code);
const T1seats = await seatsOf(T1);
const [A1, A2, A3, A4, A5, A6, A7, A8, A9, A10] = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10'].map((c) => (T1seats.includes(c) ? c : null));
ok([A1, A2, A3, A4, A5, A6, A7, A8, A9, A10].every(Boolean), 'phơi test có ghế A1..A10', T1seats.slice(0, 12));

const a1 = await sellNew(sA.c, T1, [A1]);
const a2 = await sellNew(sA.c, T1, [A2], {}, 'Chuyển khoản');
const h1 = await book(sA.c, T1, [A3], {}, { amount: 100000, method: 'Tiền mặt' });
const h2 = await book(sA.c, T1, [A4], {}, { amount: 50000, method: 'Chuyển khoản' });
ok(a1.s === 201 && a2.s === 201 && h1.s === 201 && h2.s === 201, 'A bán / đặt 4 vé trên T1', [a1, a2, h1, h2].map((x) => x.s));
r = await sellHold(sB.c, h1.j.ticket_id, 'Tiền mặt');
ok(r.s === 200, 'B thu nốt vé hold h1 (150k tiền mặt)', r);
const g = await book(sA.c, T1, [A5, A6]);
ok(g.s === 201, 'A đặt nhóm 2 ghế g', g);
const ntR = await sellHold(sB.c, g.j.tickets[0].ticket_id, 'Chuyển khoản');
ok(ntR.s === 200, 'B bán một phần g (tách vé mới)', ntR);
const ag = await sellNew(sA.c, T1, [A7], { agent_id: agent.id });
const rs = await sellNew(sA.c, T1, [A8], { guest_type: 'Rước đường', pickup_address: 'Ngã tư Bình Phước', unit_price: 100000 });
const free = await sellNew(admin, T1, [A9], { unit_price: 0, zero_price_reason: 'Vé mời' });
ok(ag.s === 201 && rs.s === 201 && free.s === 201, 'vé đại lý, rước đường, miễn phí', [ag.s, rs.s, free.s]);

// =====================================================================================
// 3. Xem trước phơi + Khởi hành
// =====================================================================================
let pv = await dsp.c.get(`/closing/trips/${T1.id}/depart-preview`);
ok(pv.s === 200 && pv.j.block_reason === '' && pv.j.plate && pv.j.driver_name && pv.j.trip_label.includes(' - '), 'depart-preview: khởi hành được, có biển số / tài xế / nhãn', pv);
const tot = pv.j.summary.totals;
ok(tot.ticket_count === 9 && tot.passenger_count === 9, 'preview: 9 vé / 9 khách', tot);
ok(tot.total_amount === 1600000 && tot.paid_amount === 1100000 && tot.unpaid_amount === 500000, 'preview: tổng / đã thu / chưa thu (không gồm vé đại lý)', tot);
ok(tot.agent_ticket_count === 1 && tot.agent_amount === 250000, 'preview: vé đại lý chỉ ở agent_*', tot);
ok(tot.cash_amount === 600000 && tot.transfer_amount === 550000, 'preview: tiền mặt 600k (gồm cọc), chuyển khoản 550k (không gồm vé đại lý)', tot);
ok(tot.station_ticket_count === 7 && tot.roadside_passenger_count === 1, 'preview: 7 vé trạm + 1 khách rước đường', tot);
const cats = (c) => pv.j.summary.denominations.filter((d) => d.category === c);
ok(cats('AGENT').length === 1 && cats('ROADSIDE').length === 1 && cats('FREE').length === 1 && cats('FARE').length >= 1, 'preview: đủ nhóm AGENT / ROADSIDE / FREE / FARE', pv.j.summary.denominations);
ok(cats('FARE').every((d) => d.unit_price === 250000) && cats('AGENT')[0].unit_price === null, 'FARE có mệnh giá, AGENT không có');
ok(pv.j.summary.roadside.length === 1 && pv.j.summary.roadside[0].seat_codes.join() === A8 && pv.j.summary.roadside[0].is_agent_ticket === false, 'preview: danh sách khách rước đường', pv.j.summary.roadside);
const stSum = pv.j.summary.stations.reduce((s, x) => s + x.amount, 0);
ok(stSum === tot.total_amount, 'tổng theo trạm = tổng tiền vé (không gồm đại lý)', pv.j.summary.stations);

r = await dsp.c.get(`/closing/trips/${T1.id}/manifest`);
ok(r.s === 404 && code(r) === 'NOT_DEPARTED', 'manifest phơi chưa khởi hành → 404 NOT_DEPARTED', r);

const T6 = await mkTrip(6, '07:00', false);
pv = await dsp.c.get(`/closing/trips/${T6.id}/depart-preview`);
ok(pv.j.block_reason.includes('Chưa chỉ định xe'), 'chưa chỉ định xe → block_reason', pv.j.block_reason);
r = await dsp.c.post(`/closing/trips/${T6.id}/depart`, { advance_amount: 0 });
ok(r.s === 409 && code(r) === 'CANNOT_DEPART', 'khởi hành phơi chưa có xe → 409 CANNOT_DEPART', r);
await admin.patch(`/admin/trips/${T6.id}/crew`, { vehicle_id: veh.id, driver_id: null, helper_id: null });
pv = await dsp.c.get(`/closing/trips/${T6.id}/depart-preview`);
ok(pv.j.block_reason.includes('tài xế'), 'có xe chưa tài xế → block_reason tài xế', pv.j.block_reason);
const T7 = await mkTrip(7, '08:00', false);
r = await admin.post(`/admin/trips/${T7.id}/cancel`, { cancel_reason_id: 4, cancel_note: null });
ok(r.s === 200 || r.s === 204, 'hủy phơi T7', r);
pv = await dsp.c.get(`/closing/trips/${T7.id}/depart-preview`);
ok(pv.j.block_reason.includes('đã hủy'), 'phơi hủy → block_reason', pv.j.block_reason);

for (const [who, c] of [['không quyền', pln.c], ['chỉ freeze_trip', frz.c], ['chỉ edit_after_departure', edt.c], ['bán vé', sA.c]]) {
  r = await c.post(`/closing/trips/${T1.id}/depart`, { advance_amount: 0 });
  ok(r.s === 403 && code(r) === 'FORBIDDEN', `${who}: khởi hành → 403`, r);
}
for (const bad of [-1000, 1500, 2.5, 'abc', null, 3_000_000_000]) {
  r = await dsp.c.post(`/closing/trips/${T1.id}/depart`, { advance_amount: bad });
  ok(r.s === 422, `tiền ứng ${JSON.stringify(bad)} → 422`, r);
}
ok((await dsp.c.post(`/closing/trips/${T1.id}/depart`, {})).s === 422, 'thiếu advance_amount → 422');
r = await dsp.c.post(`/closing/trips/${T1.id}/depart`, { advance_amount: 500000 });
ok(r.s === 200, 'D khởi hành T1 với tiền ứng 500k', r);
r = await dsp.c.post(`/closing/trips/${T1.id}/depart`, { advance_amount: 0 });
ok(r.s === 409 && code(r) === 'ALREADY_DEPARTED', 'khởi hành lần 2 → 409 ALREADY_DEPARTED', r);

let m = (await dsp.c.get(`/closing/trips/${T1.id}/manifest`)).j;
ok(m.status === 'DEPARTED' && m.departed_by_name === dsp.name && m.departed_at && m.frozen_at === null, 'manifest sau khởi hành: DEPARTED, người khởi hành', { status: m.status, by: m.departed_by_name });
ok(m.parts.length === 1 && m.parts[0].part_type === 'BASE' && m.parts[0].reopen_seq === null && m.parts[0].captured_by_name === dsp.name, 'có đúng một phần BASE', m.parts);
ok(m.parts[0].total_amount === tot.total_amount && m.parts[0].paid_amount === tot.paid_amount && m.parts[0].cash_amount === tot.cash_amount && m.parts[0].ticket_count === 9, 'phần BASE = số liệu lúc khởi hành', m.parts[0]);
ok(m.advance.given_amount === 500000 && m.advance.given_revision === 1 && m.advance.given_by_name === dsp.name && m.advance.returned === null, 'tiền ứng đã đưa 500k rev 1, chưa nhận lại', m.advance);
ok(m.summary.totals.total_amount === tot.total_amount, 'summary sống = BASE khi chưa phát sinh');
ok(m.plate === veh.plate && m.driver_name === driver.full_name && /^\d\d:\d\d - /.test(m.trip_label), 'manifest: biển số / tài xế / nhãn', m);
let tl = (await admin.get(`/booking/trips?date=${T1.depart_date}`)).j.find((x) => x.id === T1.id);
ok(tl.status === 'departed' && tl.sell_locked === true, 'danh sách phơi Đặt vé: departed + sell_locked', tl);

// ---- khóa ghi sau khởi hành: ngoại lệ edit_after_departure / admin đã bỏ (ERD_KetPhoi) ----
for (const [who, c] of [['nhân viên bán', sA.c], ['admin gốc', admin], ['edit_after_departure', edt.c]]) {
  r = await sellNew(c, T1, [A10]);
  ok(r.s === 409 && code(r) === 'TRIP_LOCKED', `${who} bán vé phơi đã khởi hành chưa Re-open → 409 TRIP_LOCKED`, r);
}

// =====================================================================================
// 4. Re-open
// =====================================================================================
r = await pln.c.post(`/closing/trips/${T1.id}/reopen`, { reason: 'x' });
ok(r.s === 403, 'không quyền mở Re-open → 403', r);
r = await frz.c.post(`/closing/trips/${T1.id}/reopen`, { reason: 'x' });
ok(r.s === 403, 'chỉ freeze_trip không mở Re-open được → 403', r);
ok((await edt.c.post(`/closing/trips/${T1.id}/reopen`, {})).s === 422, 'thiếu lý do → 422');
ok((await edt.c.post(`/closing/trips/${T1.id}/reopen`, { reason: '   ' })).s === 422, 'lý do toàn khoảng trắng → 422');
ok((await edt.c.post(`/closing/trips/${T1.id}/reopen`, { reason: 'x'.repeat(501) })).s === 422, 'lý do 501 ký tự → 422');
r = await edt.c.post(`/closing/trips/${T1.id}/reopen`, { reason: 'Khách thu nốt tiền' });
ok(r.s === 200, 'edit_after_departure mở Re-open', r);
r = await dsp.c.post(`/closing/trips/${T1.id}/reopen`, { reason: 'lần hai' });
ok(r.s === 409 && code(r) === 'REOPEN_OPEN', 'mở Re-open khi đang mở → 409 REOPEN_OPEN', r);
r = await frz.c.post(`/closing/trips/${T1.id}/freeze`, { note: '' });
ok(r.s === 409 && code(r) === 'REOPEN_OPEN', 'đóng băng khi còn Re-open mở → 409 REOPEN_OPEN', r);
tl = (await admin.get(`/booking/trips?date=${T1.depart_date}`)).j.find((x) => x.id === T1.id);
ok(tl.status === 'reopened' && tl.sell_locked === false, 'đang Re-open: status reopened, mở khóa bán', tl);

// trong Re-open: bán thêm vé mới + thu nốt vé hold g
const a10 = await sellNew(sA.c, T1, [A10]);
ok(a10.s === 201, 'A bán vé mới A10 trong Re-open', a10);
r = await sellHold(sB.c, g.j.tickets[1].ticket_id, 'Tiền mặt');
ok(r.s === 200, 'B thu nốt vé hold g trong Re-open (250k tiền mặt)', r);
m = (await dsp.c.get(`/closing/trips/${T1.id}/manifest`)).j;
ok(m.status === 'REOPEN' && m.reopens.length === 1 && m.reopens[0].status === 'OPEN' && m.reopens[0].seq === 1 && m.reopens[0].reason === 'Khách thu nốt tiền' && m.reopens[0].opened_by_name === edt.name, 'manifest: Re-open #1 đang OPEN', m.reopens);
ok(m.summary.totals.ticket_count === 10 && m.parts.length === 1, 'summary sống đã có phát sinh, parts vẫn chỉ BASE', { t: m.summary.totals, parts: m.parts.length });

r = await pln.c.post(`/closing/trips/${T1.id}/reopen/close`, {});
ok(r.s === 403, 'không quyền đóng Re-open → 403', r);
r = await dsp.c.post(`/closing/trips/${T1.id}/reopen/close`, {});
ok(r.s === 200, 'D đóng Re-open', r);
r = await dsp.c.post(`/closing/trips/${T1.id}/reopen/close`, {});
ok(r.s === 409 && code(r) === 'NOTHING_TO_CLOSE', 'đóng Re-open khi không có cái nào mở → 409 NOTHING_TO_CLOSE', r);
m = (await dsp.c.get(`/closing/trips/${T1.id}/manifest`)).j;
const rp = m.parts.find((p) => p.part_type === 'REOPEN');
ok(m.status === 'REOPEN_CLOSED' && m.parts.length === 2 && rp && rp.reopen_seq === 1 && rp.captured_by_name === dsp.name, 'Re-open đóng: REOPEN_CLOSED + phần REOPEN #1', m.parts);
ok(rp.ticket_count === 1 && rp.total_amount === 250000 && rp.paid_amount === 500000 && rp.unpaid_amount === -250000 && rp.cash_amount === 500000 && rp.transfer_amount === 0, 'phần REOPEN = chênh (vé +1, tổng +250k, thu +500k, chưa thu −250k, tiền mặt +500k)', rp);
ok(rp.settled_ticket_count === 1 && rp.settled_amount === 250000, 'phần REOPEN: thu nốt 1 vé / 250k', rp);
const sumP = (k) => m.parts.reduce((s, p) => s + p[k], 0);
for (const k of ['ticket_count', 'passenger_count', 'total_amount', 'paid_amount', 'unpaid_amount', 'agent_ticket_count', 'agent_amount', 'cash_amount', 'transfer_amount', 'station_ticket_count', 'roadside_passenger_count']) {
  ok(sumP(k) === m.summary.totals[k], `tổng các phần = số liệu sống: ${k}`, { sum: sumP(k), live: m.summary.totals[k] });
}
// Re-open thứ hai không phát sinh gì → phần chênh bằng 0
ok((await edt.c.post(`/closing/trips/${T1.id}/reopen`, { reason: 'Kiểm tra lại' })).s === 200, 'mở Re-open #2');
ok((await dsp.c.post(`/closing/trips/${T1.id}/reopen/close`, {})).s === 200, 'đóng Re-open #2 (không phát sinh)');
m = (await dsp.c.get(`/closing/trips/${T1.id}/manifest`)).j;
const rp2 = m.parts.find((p) => p.reopen_seq === 2);
ok(m.parts.length === 3 && rp2 && ['ticket_count', 'total_amount', 'paid_amount', 'cash_amount', 'transfer_amount'].every((k) => rp2[k] === 0), 'Re-open #2: phần chênh toàn 0', rp2);

// =====================================================================================
// 5. Kết ca (trước khi đóng băng): báo cáo sống + kết ca
// =====================================================================================
const rep = async (c, q = '') => (await c.get('/closing/shift/report' + q));
r = await rep(sA.c);
ok(r.s === 200 && r.j.user_id === sA.userId && r.j.user_name === sA.name && r.j.station_name === stA.name, 'báo cáo của A: đúng người / trạm', r.j);
ok(r.j.cash_amount === 700000 && r.j.transfer_amount === 250000, 'A: tiền mặt 700k (bán 250k + cọc mặt 100k + rước đường 100k + A10 250k), chuyển khoản 250k; KHÔNG gồm cọc chuyển khoản và vé đại lý', r.j);
ok(r.j.sold_ticket_count === 5 && r.j.booked_ticket_count === 9, 'A: bán 5 vé (a1,a2,ag,rs,a10) / đặt 8 vé (g chỉ đếm một lần dù đã tách)', r.j);
ok(r.j.stations.length === 1 && r.j.stations[0].station_name === stA.name && r.j.stations[0].sold_ticket_count === 5 && r.j.stations[0].cash_amount === 700000, 'A: một dòng trạm', r.j.stations);
ok(r.j.advances.length === 0 && r.j.show_advance === false && r.j.period_from === null, 'A: không có tiền ứng, chưa kết ca lần nào', r.j);
ok(r.j.deposit_prepaid_amount === 0, 'A: cọc đã nộp 0 (A chỉ đặt)', r.j);
r = await rep(sB.c);
ok(r.j.cash_amount === 400000 && r.j.transfer_amount === 250000 && r.j.sold_ticket_count === 3 && r.j.booked_ticket_count === 0, 'B: tiền mặt 400k (h1 150k + g 250k), chuyển khoản 250k, bán 3 vé, đặt 0', r.j);
ok(r.j.deposit_prepaid_amount === 100000, 'B: cọc đã nộp 100k (cọc tiền mặt của h1 do A thu — chỉ hiển thị)', r.j);
r = await rep(admin);
ok(r.j.sold_ticket_count === 1 && r.j.booked_ticket_count === 1 && r.j.cash_amount === 0 && r.j.station_name, 'admin: 1 vé miễn phí, không có tiền', r.j);
r = await rep(dsp.c);
ok(r.j.show_advance === true && r.j.advances.length === 1 && r.j.advances[0].kind === 'given' && r.j.advances[0].amount === 500000 && r.j.advances[0].revision === 1 && r.j.advances[0].trip_label.includes(T1.depart_date), 'D: tiền ứng đã đưa 500k rev 1 kèm nhãn phơi + ngày', r.j.advances);
r = await rep(pln.c);
ok(r.j.stations.length === 0 && r.j.advances.length === 0 && r.j.sold_ticket_count === 0 && r.j.booked_ticket_count === 0, 'nhân viên không làm gì: báo cáo rỗng', r.j);
r = await rep(nos.c);
ok(r.s === 200 && r.j.station_name === '', 'nhân viên chưa có trạm vẫn xem được báo cáo (trạm rỗng)', r.j);

// ---- kiểm tra đầu vào kết ca ----
const body = (o = {}) => ({ actual_cash: 0, actual_transfer: 0, expenses: [], note: '', on_behalf_of_user_id: null, ...o });
for (const [label, o] of [
  ['thiếu actual_cash', { actual_cash: undefined }], ['actual_cash lẻ 1500', { actual_cash: 1500 }], ['actual_cash là chữ', { actual_cash: 'abc' }], ['actual_transfer lẻ', { actual_transfer: 250 }],
  ['thiếu expenses', { expenses: undefined }], ['chi thiếu lý do', { expenses: [{ reason: '  ', amount: 1000, approver: '' }] }], ['chi số tiền 0', { expenses: [{ reason: 'a', amount: 0, approver: '' }] }],
  ['chi số tiền âm', { expenses: [{ reason: 'a', amount: -1000, approver: '' }] }], ['chi số tiền lẻ', { expenses: [{ reason: 'a', amount: 1500, approver: '' }] }],
  ['51 dòng chi', { expenses: Array.from({ length: 51 }, () => ({ reason: 'a', amount: 1000, approver: '' })) }], ['ghi chú 1001 ký tự', { note: 'x'.repeat(1001) }],
]) {
  r = await pln.c.post('/closing/shift', body(o));
  ok(r.s === 422, `kết ca ${label} → 422`, r);
}
r = await pln.c.post('/closing/shift', body());
ok(r.s === 422 && code(r) === 'NOTHING_TO_CLOSE', 'kết ca rỗng → 422 NOTHING_TO_CLOSE', r);
r = await nos.c.post('/closing/shift', body());
ok(r.s === 422, 'nhân viên chưa có trạm chính không kết ca được → 422', r);
r = await sA.c.post('/closing/shift', body({ on_behalf_of_user_id: sB.userId, note: 'x' }));
ok(r.s === 403, 'nhân viên thường kết thay người khác → 403', r);
r = await sA.c.get(`/closing/shift/report?user_id=${sB.userId}`);
ok(r.s === 403, 'nhân viên thường xem báo cáo người khác → 403', r);
r = await admin.get(`/closing/shift/report?user_id=${sB.userId}`);
ok(r.s === 403, 'admin kết thay người còn làm việc / không khóa → 403', r);
ok((await admin.get('/closing/shift/report?user_id=khong-phai-uuid')).s === 404, 'user_id sai định dạng → 404');
ok((await admin.get('/closing/shift/report?user_id=00000000-0000-4000-8000-000000000000')).s === 404, 'user_id không tồn tại → 404');
ok((await sA.c.get(`/closing/shift/report?user_id=${sA.userId}`)).s === 200, 'tự truyền user_id của mình → 200');
ok((await sA.c.get('/closing/shift/pending-staff')).s === 403, 'pending-staff chỉ admin gốc → 403');
ok((await sA.c.get('/closing/reminders/shifts')).s === 403, 'nhắc kết ca chỉ admin gốc → 403');
ok((await sA.c.get('/closing/reminders/trips')).s === 403, 'nhắc phơi cần freeze_trip → 403');

// ---- kết ca của A ----
r = await sA.c.post('/closing/shift', body({ actual_cash: 650000, actual_transfer: 250000, expenses: [{ reason: 'Xăng xe', amount: 50000, approver: 'Trưởng ca' }], note: 'Ca sáng' }));
ok(r.s === 201, 'A kết ca', r);
const cA = r.j;
ok(cA.user_name === sA.name && cA.closed_on_behalf_by_name === null && cA.station_name === stA.name && cA.is_legacy === false, 'kết ca A: đúng người / trạm, không kết thay', cA);
ok(cA.cash_amount === 700000 && cA.transfer_amount === 250000 && cA.expense_amount === 50000 && cA.sold_ticket_count === 5 && cA.booked_ticket_count === 9, 'kết ca A: số tính lại ở server', cA);
ok(cA.payable_amount === 900000 && cA.actual_cash === 650000 && cA.actual_transfer === 250000 && cA.diff_amount === 0 && cA.note === 'Ca sáng', 'kết ca A: phải nộp 900k, thực tế khớp, diff 0', cA);
ok(cA.advance_given_amount === 0 && cA.advance_returned_amount === 0 && cA.closed_at && cA.shift_closing_id > 0, 'kết ca A: không tiền ứng', cA);
r = await rep(sA.c);
ok(r.j.cash_amount === 0 && r.j.sold_ticket_count === 0 && r.j.booked_ticket_count === 0 && r.j.stations.length === 0 && r.j.period_from, 'sau kết ca A: báo cáo rỗng + có period_from', r.j);
r = await sA.c.post('/closing/shift', body());
ok(r.s === 422 && code(r) === 'NOTHING_TO_CLOSE', 'kết ca lần hai ngay sau → NOTHING_TO_CLOSE (không đếm lại)', r);
r = await sA.c.get('/closing/shift/history');
ok(r.s === 200 && r.j.length === 1 && r.j[0].shift_closing_id === cA.shift_closing_id && r.j[0].payable_amount === 900000, 'history của A có đúng một bản ghi', r.j);
ok((await sB.c.get('/closing/shift/history')).j.length === 0, 'history chỉ của chính mình');

// ---- kết ca của B: lệch tiền ----
r = await sB.c.post('/closing/shift', body({ actual_cash: 400000, actual_transfer: 240000 }));
ok(r.s === 201 && r.j.payable_amount === 650000 && r.j.diff_amount === -10000, 'B kết ca lệch: phải nộp 650k, diff −10k', r);
// ---- admin: vé miễn phí, chỉ đếm số vé ----
r = await admin.post('/closing/shift', body());
ok(r.s === 201 && r.j.payable_amount === 0 && r.j.sold_ticket_count === 1 && r.j.booked_ticket_count === 1 && r.j.station_name, 'admin kết ca chỉ có số vé (không tiền)', r);
// ---- kết ca chỉ có chi (không dòng đếm) vẫn hợp lệ ----
r = await pln.c.post('/closing/shift', body({ actual_cash: -30000, expenses: [{ reason: 'Chi tự trả', amount: 30000, approver: '' }] }));
ok(r.s === 403, 'S1: người không có khóa nào và không còn dòng → kết ca chỉ gõ Chi bị 403', r);
r = await sB.c.post('/closing/shift', body({ actual_cash: -30000, expenses: [{ reason: 'Chi tự trả', amount: 30000, approver: '' }] }));
ok(r.s === 201 && r.j.payable_amount === -30000 && r.j.expense_amount === 30000 && r.j.diff_amount === 0, 'kết ca chỉ có chi (người có khóa): phải nộp −30k, thực tế −30k (được ÂM)', r);

// =====================================================================================
// 6. Đóng băng (Kết phơi)
// =====================================================================================
for (const [who, c] of [['không quyền', pln.c], ['assign_depart_reopen', dsp.c], ['edit_after_departure', edt.c]]) {
  r = await c.post(`/closing/trips/${T1.id}/freeze`, { note: '' });
  ok(r.s === 403, `${who}: đóng băng → 403`, r);
}
ok((await frz.c.post(`/closing/trips/${T1.id}/freeze`, { note: 'x'.repeat(1001) })).s === 422, 'ghi chú 1001 ký tự → 422');
r = await frz.c.post(`/closing/trips/${T1.id}/freeze`, { note: 'Đã đối chiếu' });
ok(r.s === 200, 'F đóng băng T1 (freeze_trip)', r);
const before = m;
m = (await frz.c.get(`/closing/trips/${T1.id}/manifest`)).j;
ok(m.frozen_at && m.frozen_by_name === frz.name && m.frozen_note === 'Đã đối chiếu', 'manifest đã đóng băng: frozen_at / frozen_by / ghi chú', { at: m.frozen_at, by: m.frozen_by_name, note: m.frozen_note });
for (const k of Object.keys(before.summary.totals)) ok(m.summary.totals[k] === before.summary.totals[k], `tổng thực tế (trip_closing) = số liệu sống trước đó: ${k}`, { k, a: m.summary.totals[k], b: before.summary.totals[k] });
ok(m.parts.length === 3 && m.parts.every((p) => p.part_type !== 'FINAL_ADJ'), 'dữ liệu mới không có FINAL_ADJ', m.parts.map((p) => p.part_type));
ok(m.summary.stations.reduce((s, x) => s + x.amount, 0) === m.summary.totals.total_amount, 'đóng băng: tổng theo trạm = tổng tiền vé');
const dsum = m.summary.denominations;
ok(dsum.filter((d) => d.category !== 'AGENT').reduce((s, d) => s + d.amount, 0) === m.summary.totals.total_amount, 'đóng băng: FARE + ROADSIDE + FREE cộng khớp total_amount (AGENT riêng)', dsum);
ok(dsum.some((d) => d.category === 'AGENT' && d.seat_count === 1 && d.amount === 250000), 'đóng băng: dòng AGENT 1 ghế / 250k', dsum);
ok(m.summary.roadside.length === 1 && m.summary.roadside[0].pickup_location === 'Ngã tư Bình Phước' && m.summary.roadside[0].seat_codes.join() === A8, 'đóng băng: danh sách khách rước đường', m.summary.roadside);
ok(m.advance.given_amount === 500000 && m.advance.returned === null, 'đóng băng không đòi nhận lại tiền ứng trước (O1)', m.advance);

r = await frz.c.post(`/closing/trips/${T1.id}/freeze`, { note: '' });
ok(r.s === 409 && code(r) === 'TRIP_FROZEN', 'đóng băng lần 2 → 409 TRIP_FROZEN', r);
r = await dsp.c.post(`/closing/trips/${T1.id}/reopen`, { reason: 'mở lại' });
ok(r.s === 409 && code(r) === 'TRIP_FROZEN', 'sau đóng băng không mở Re-open', r);
r = await admin.post(`/closing/trips/${T1.id}/reopen`, { reason: 'mở lại' });
ok(r.s === 409 && code(r) === 'TRIP_FROZEN', 'admin gốc cũng không mở lại được', r);
r = await dsp.c.post(`/closing/trips/${T1.id}/reopen/close`, {});
ok(r.s === 409 && code(r) === 'TRIP_FROZEN', 'đóng Re-open sau đóng băng → 409 TRIP_FROZEN', r);
for (const [who, c] of [['A', sA.c], ['admin', admin], ['edit_after_departure', edt.c]]) {
  r = await sellNew(c, T1, [A10]);
  ok(r.s === 409 && code(r) === 'TRIP_LOCKED' && msg(r).includes('đóng băng'), `${who} bán vé phơi đã đóng băng → 409 (khóa hẳn)`, r);
}
r = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: [A1], reason: 'x', refund: null });
ok(r.s === 409, 'hủy ghế phơi đã đóng băng (kể cả admin) → 409', r);
tl = (await admin.get(`/booking/trips?date=${T1.depart_date}`)).j.find((x) => x.id === T1.id);
ok(tl.sell_locked === true, 'danh sách phơi: sell_locked sau đóng băng', tl);

// ---- tiền ứng: nhận lại sau đóng băng, sửa chỉ admin ----
r = await edt.c.post(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 500000, shortfall_reason: '', note: '' });
ok(r.s === 403, 'không có assign_depart_reopen không nhận lại tiền ứng → 403', r);
for (const [label, o] of [['trả thiếu không lý do', { returned_amount: 300000, shortfall_reason: '  ' }], ['trả hơn đã ứng', { returned_amount: 600000, shortfall_reason: 'x' }], ['trả âm', { returned_amount: -1, shortfall_reason: 'x' }], ['thiếu số tiền', {}]]) {
  r = await dsp.c.post(`/closing/trips/${T1.id}/advance-return`, o);
  ok(r.s === 422, `nhận lại ${label} → 422`, r);
}
r = await dsp.c.post(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 300000, shortfall_reason: 'Đổ xăng dọc đường', note: 'Có hóa đơn' });
ok(r.s === 200, 'D nhận lại 300k/500k sau khi đã đóng băng (thiếu 200k xăng)', r);
r = await dsp.c.post(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 500000, shortfall_reason: '' });
ok(r.s === 409 && code(r) === 'ADVANCE_RETURNED', 'nhận lại lần hai → 409 ADVANCE_RETURNED', r);
m = (await dsp.c.get(`/closing/trips/${T1.id}/manifest`)).j;
ok(m.advance.returned?.returned_amount === 300000 && m.advance.returned.shortfall_reason === 'Đổ xăng dọc đường' && m.advance.returned.note === 'Có hóa đơn' && m.advance.returned.received_by_name === dsp.name && m.advance.returned.revision === 1, 'manifest: nhận lại 300k rev 1', m.advance);
r = await dsp.c.patch(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 350000, shortfall_reason: 'Đổ xăng', note: '' });
ok(r.s === 403, 'sau đóng băng người nhận KHÔNG sửa được nhận lại → 403', r);
r = await admin.patch(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 300000, shortfall_reason: 'Đổ xăng dọc đường', note: 'Có hóa đơn' });
ok(r.s === 422, 'sửa không đổi gì → 422', r);
r = await admin.patch(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 350000, shortfall_reason: 'Đổ xăng dọc đường', note: 'Có hóa đơn' });
ok(r.s === 200, 'admin gốc sửa nhận lại sau đóng băng → 350k (rev 2)', r);
m = (await dsp.c.get(`/closing/trips/${T1.id}/manifest`)).j;
ok(m.advance.returned.returned_amount === 350000 && m.advance.returned.revision === 2 && m.advance.returned.received_by_name === dsp.name, 'nhận lại rev 2, người nhận vẫn là D', m.advance.returned);
r = await admin.patch(`/closing/trips/${T1.id}/advance-given`, { advance_amount: 100000 });
ok(r.s === 409 && ['TRIP_FROZEN', 'ADVANCE_RETURNED'].includes(code(r)), 'sửa tiền ứng đã đưa sau đóng băng / nhận lại → 409', r);

// ---- kết ca của D: given 500k rev 1 + returned 350k rev 2 ----
r = await rep(dsp.c);
ok(r.j.advances.length === 2 && r.j.show_advance, 'D: hai dòng tiền ứng (given, returned)', r.j.advances);
const dg = r.j.advances.find((x) => x.kind === 'given'), dr = r.j.advances.find((x) => x.kind === 'returned');
ok(dg.amount === 500000 && dg.revision === 1 && dr.amount === 350000 && dr.revision === 2, 'D: given 500k rev 1, returned 350k rev 2 (số hiện hành, chưa ca nào đếm)', r.j.advances);
r = await dsp.c.post('/closing/shift', body({ actual_cash: -150000 }));
// Từ migration shift_advance_expense: tiền ứng đã đưa tự thành dòng chi "Ứng xe" → expense_amount = 500k, advance_given_amount (đã trừ phần Ứng xe) = 0; payable không đổi.
ok(r.s === 201 && r.j.expense_amount === 500000 && r.j.advance_given_amount === 0 && r.j.advance_returned_amount === 350000 && r.j.payable_amount === -150000 && r.j.diff_amount === 0, 'D kết ca: phải nộp = −500k + 350k = −150k, thực tế −150k', r);

// ---- S7a: sửa nhận lại SAU khi ca đã chốt → phần chênh rơi vào ca kế tiếp ----
r = await admin.patch(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 400000, shortfall_reason: 'Đổ xăng dọc đường', note: '' });
ok(r.s === 200, 'admin sửa nhận lại lần 3 → 400k (rev 3)', r);
r = await rep(dsp.c);
ok(r.j.advances.length === 1 && r.j.advances[0].kind === 'returned' && r.j.advances[0].amount === 50000 && r.j.advances[0].revision === 3 && r.j.cash_amount === 0, 'D: ca kế tiếp có dòng returned +50k (chênh) revision 3', r.j.advances);
r = await dsp.c.post('/closing/shift', body({ actual_cash: 50000 }));
ok(r.s === 201 && r.j.advance_returned_amount === 50000 && r.j.payable_amount === 50000 && r.j.diff_amount === 0, 'D kết ca chỉ có phần chênh: phải nộp +50k', r);
r = await admin.patch(`/closing/trips/${T1.id}/advance-return`, { returned_amount: 300000, shortfall_reason: 'Đổ xăng dọc đường', note: '' });
ok(r.s === 200, 'admin sửa giảm xuống 300k (rev 4)', r);
r = await rep(dsp.c);
ok(r.j.advances.length === 1 && r.j.advances[0].amount === -100000 && r.j.advances[0].revision === 4, 'D: dòng returned ÂM −100k (chênh giảm)', r.j.advances);
r = await dsp.c.post('/closing/shift', body({ actual_cash: -100000 }));
ok(r.s === 201 && r.j.advance_returned_amount === -100000 && r.j.payable_amount === -100000, 'D kết ca với phần chênh âm', r);
r = await rep(dsp.c);
ok(r.j.advances.length === 0, 'D: đã đếm hết, không còn dòng ứng', r.j.advances);

// =====================================================================================
// 7. Sửa tiền ứng đã đưa (T3) + kết ca nhiều lần
// =====================================================================================
const T3 = await mkTrip(3, '09:00');
r = await dsp.c.post(`/closing/trips/${T3.id}/depart`, { advance_amount: 200000 });
ok(r.s === 200, 'D khởi hành T3 với tiền ứng 200k', r);
for (const [label, c, v] of [['không quyền', pln.c, 300000], ['chỉ edit_after_departure', edt.c, 300000]]) {
  r = await c.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: v });
  ok(r.s === 403, `${label} sửa tiền ứng đã đưa → 403`, r);
}
ok((await dsp.c.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: 1500 })).s === 422, 'sửa tiền ứng lẻ → 422');
ok((await dsp.c.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: -1000 })).s === 422, 'sửa tiền ứng âm → 422');
r = await dsp.c.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: 200000 });
ok(r.s === 422, 'sửa tiền ứng không đổi → 422', r);
r = await dsp.c.patch(`/closing/trips/${T3.id}/advance-return`, { returned_amount: 100000, shortfall_reason: 'x' });
ok(r.s === 409, 'sửa nhận lại khi chưa có dòng nhận lại → 409', r);
r = await dsp.c.post(`/closing/trips/${T3.id}/advance-return`, { returned_amount: 100000, shortfall_reason: '' });
ok(r.s === 422, 'nhận lại thiếu không lý do → 422', r);
r = await rep(dsp.c);
ok(r.j.advances.length === 1 && r.j.advances[0].kind === 'given' && r.j.advances[0].amount === 200000 && r.j.advances[0].revision === 1, 'D: given 200k rev 1 (T3)', r.j.advances);
r = await dsp.c.post('/closing/shift', body({ actual_cash: -200000 }));
ok(r.s === 201 && r.j.expense_amount === 200000 && r.j.advance_given_amount === 0 && r.j.payable_amount === -200000, 'D kết ca #1 của T3 (ứng 200k thành chi Ứng xe)', r);
r = await dsp.c.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: 300000 });
ok(r.s === 200, 'D sửa tiền ứng đã đưa → 300k (rev 2)', r);
r = await rep(dsp.c);
ok(r.j.advances.length === 1 && r.j.advances[0].amount === 100000 && r.j.advances[0].revision === 2, 'D: given +100k (chênh) rev 2', r.j.advances);
r = await dsp.c.post('/closing/shift', body({ actual_cash: -100000 }));
ok(r.s === 201 && r.j.expense_amount === 100000 && r.j.advance_given_amount === 0, 'D kết ca #2: chênh +100k (thành chi Ứng xe)', r);
ok((await dsp.c.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: 100000 })).s === 200, 'D sửa xuống 100k (rev 3)');
r = await rep(dsp.c);
ok(r.j.advances.length === 1 && r.j.advances[0].amount === -200000 && r.j.advances[0].revision === 3, 'D: given −200k (hoàn lại) rev 3', r.j.advances);
r = await dsp.c.post('/closing/shift', body({ actual_cash: 200000 }));
ok(r.s === 201 && r.j.advance_given_amount === -200000 && r.j.payable_amount === 200000, 'D kết ca #3: chênh −200k → phải nộp +200k', r);
// admin nhận lại tiền ứng T3 → khóa vĩnh viễn số đã đưa
r = await admin.post(`/closing/trips/${T3.id}/advance-return`, { returned_amount: 100000, shortfall_reason: '', note: '' });
ok(r.s === 200, 'admin nhận lại đủ 100k của T3', r);
r = await dsp.c.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: 150000 });
ok(r.s === 409 && code(r) === 'ADVANCE_RETURNED', 'đã nhận lại → khóa số đã đưa → 409 ADVANCE_RETURNED', r);
r = await admin.patch(`/closing/trips/${T3.id}/advance-given`, { advance_amount: 150000 });
ok(r.s === 409 && code(r) === 'ADVANCE_RETURNED', 'khóa kể cả admin gốc', r);
r = await dsp.c.patch(`/closing/trips/${T3.id}/advance-return`, { returned_amount: 100000, shortfall_reason: '', note: 'x' });
ok(r.s === 403, 'phơi chưa đóng băng: người khác (không phải người nhận) sửa nhận lại → 403', r);
r = await admin.patch(`/closing/trips/${T3.id}/advance-return`, { returned_amount: 80000, shortfall_reason: 'Mua nước', note: '' });
ok(r.s === 200, 'người nhận (admin) sửa nhận lại khi chưa đóng băng', r);
r = await rep(admin);
ok(r.j.advances.length === 1 && r.j.advances[0].kind === 'returned' && r.j.advances[0].amount === 80000 && r.j.advances[0].revision === 2 && r.j.show_advance, 'admin: một dòng returned 80k rev 2 (sửa trước khi kết ca nên chỉ một dòng)', r.j.advances);
// khởi hành phơi không tiền ứng → không có dòng
const T8 = await mkTrip(8, '10:00');
ok((await dsp.c.post(`/closing/trips/${T8.id}/depart`, { advance_amount: 0 })).s === 200, 'khởi hành T8 không tiền ứng');
r = await rep(dsp.c);
ok(r.j.advances.length === 0, 'tiền ứng 0 → không có dòng given', r.j.advances);
r = await dsp.c.post(`/closing/trips/${T8.id}/advance-return`, { returned_amount: 0, shortfall_reason: '' });
ok(r.s === 422, 'phơi không có tiền ứng không nhận lại được → 422', r);
r = await dsp.c.patch(`/closing/trips/${T8.id}/advance-given`, { advance_amount: 50000 });
ok(r.s === 200, 'sửa tiền ứng đã đưa từ 0 lên 50k', r);
r = await rep(dsp.c);
ok(r.j.advances.length === 1 && r.j.advances[0].amount === 50000 && r.j.advances[0].revision === 2, 'T8: given 50k rev 2', r.j.advances);

// =====================================================================================
// 8. Hoàn sau bán, hoàn cọc hold, đồng thời, chia vé hold
// =====================================================================================
const T2 = await mkTrip(2, '11:00');
const T2seats = await seatsOf(T2);
r = await sellNew(sA.c, T2, [T2seats[0]]);
ok(r.s === 201, 'A bán vé s1 trên T2 (250k tiền mặt)', r);
r = await sA.c.post('/closing/shift', body({ actual_cash: 250000 }));
ok(r.s === 201 && r.j.cash_amount === 250000 && r.j.sold_ticket_count === 1 && r.j.booked_ticket_count === 1, 'A kết ca #2: 250k, bán 1, đặt 1', r);
r = await cancelSeats(sA.c, T2, [T2seats[0]], { amount: 250000, method: 'Tiền mặt' });
ok(r.s === 200, 'A hủy vé s1 đã bán và hoàn 250k tiền mặt (hoàn SAU BÁN)', r);
r = await rep(sA.c);
ok(r.j.cash_amount === -250000 && r.j.sold_ticket_count === 0 && r.j.booked_ticket_count === 0, 'A: hoàn sau bán → tiền mặt ÂM −250k; không trừ lại số vé đã đếm', r.j);
ok(r.j.stations.length === 1 && r.j.stations[0].cash_amount === -250000, 'A: dòng trạm âm', r.j.stations);
r = await sA.c.post('/closing/shift', body({ actual_cash: -250000 }));
ok(r.s === 201 && r.j.payable_amount === -250000 && r.j.diff_amount === 0, 'A kết ca #3 với số âm', r);
// hoàn cọc vé HOLD không tự trừ (O1): nhân viên tự gõ Chi
r = await book(sA.c, T2, [T2seats[1]], {}, { amount: 100000, method: 'Tiền mặt' });
ok(r.s === 201, 'A đặt vé hold với cọc mặt 100k', r);
r = await cancelSeats(sA.c, T2, [T2seats[1]], { amount: 100000, method: 'Tiền mặt' });
ok(r.s === 200, 'A hủy vé hold và hoàn cọc 100k', r);
r = await rep(sA.c);
ok(r.j.cash_amount === 100000 && r.j.booked_ticket_count === 0 && r.j.sold_ticket_count === 0, 'A: cọc mặt vẫn tính (+100k), hoàn cọc hold KHÔNG tự trừ (O1), vé hold đã hủy không đếm đặt', r.j);

// đồng thời: hai phiên của cùng một người cùng bấm kết ca
const sA2 = new Client();
sA2.cookie = sA.c.cookie; // luật một phiên: hai yêu cầu đồng thời dùng chung một phiên
const [c1, c2] = await Promise.all([sA.c.post('/closing/shift', body({ actual_cash: 100000, expenses: [] })), sA2.post('/closing/shift', body({ actual_cash: 100000 }))]);
const wins = [c1, c2].filter((x) => x.s === 201), losses = [c1, c2].filter((x) => x.s !== 201);
ok(wins.length === 1 && losses.length === 1 && code(losses[0]) === 'NOTHING_TO_CLOSE', 'hai phiên cùng kết ca: đúng một cái thắng, cái kia NOTHING_TO_CLOSE (không đếm trùng)', [c1.s, c2.s, code(c1), code(c2)]);
r = await sA.c.get('/closing/shift/history');
ok(r.j.length === 4 && r.j[0].shift_closing_id > r.j[1].shift_closing_id, 'history của A: 4 bản ghi, mới nhất trước', r.j.map((x) => x.shift_closing_id));
ok(r.j.every((x) => x.diff_amount === 0), 'mọi kết ca của A khớp', r.j.map((x) => x.diff_amount));

// đồng thời: nhiều người kết ca cùng lúc không ảnh hưởng nhau
const sB2 = await mkStaff('SellerB2', SELL, stB);
await sellNew(sB2.c, T2, [T2seats[2]]);
await sellNew(sB.c, T2, [T2seats[3]], {}, 'Chuyển khoản');
const [k1, k2] = await Promise.all([sB.c.post('/closing/shift', body({ actual_transfer: 250000 })), sB2.c.post('/closing/shift', body({ actual_cash: 250000 }))]);
ok(k1.s === 201 && k2.s === 201 && k1.j.transfer_amount === 250000 && k2.j.cash_amount === 250000, 'hai người khác nhau kết ca song song đều thành công', [k1.s, k2.s, k1.j, k2.j]);

// ---- chia vé hold (B21): người đặt gốc chỉ được đếm một lượt đặt ----
const gg = await book(sA.c, T2, [T2seats[4], T2seats[5]]);
ok(gg.s === 201, 'A đặt nhóm 2 ghế (T2)', gg);
r = await sellHold(sB.c, gg.j.tickets[0].ticket_id, 'Tiền mặt');
ok(r.s === 200, 'B bán một vé của nhóm (C16: mỗi ghế một vé)', r);
r = await rep(sA.c);
ok(r.j.booked_ticket_count === 2 && r.j.sold_ticket_count === 0, 'A: nhóm 2 ghế = 2 vé = 2 lượt đặt (C16)', r.j);
r = await rep(sB.c);
ok(r.j.sold_ticket_count === 1 && r.j.cash_amount === 250000, 'B: 1 lượt bán + 250k', r.j);
r = await sellHold(sB.c, gg.j.tickets[1].ticket_id, 'Tiền mặt');
ok(r.s === 200, 'B bán nốt vé còn lại của gg', r);
r = await rep(sB.c);
ok(r.j.sold_ticket_count === 2 && r.j.cash_amount === 500000, 'B: 2 lượt bán', r.j);
r = await rep(sA.c);
ok(r.j.booked_ticket_count === 2, 'A: bán nốt không làm tăng số lượt đặt', r.j);
r = await sA.c.post('/closing/shift', body({ actual_cash: 0 }));
ok(r.s === 201, 'A kết ca (chỉ số đặt)', r);
r = await sB.c.post('/closing/shift', body({ actual_cash: 500000 }));
ok(r.s === 201, 'B kết ca 500k', r);

// ---- vé hold CHUYỂN sang người khác: lượt đặt đếm cho người đang mang vé (B10) ----
const hh = await book(sA.c, T2, [T2seats[6]]);
r = await rep(sA.c);
ok(hh.s === 201 && r.j.booked_ticket_count === 1, 'A đặt hold mới → 1 lượt đặt', r.j);
const T2b = await mkTrip(9, '12:00');
const T2bSeats = await seatsOf(T2b);
r = await sB.c.post(`/booking/trips/${T2.id}/transfer`, { seat_codes: [T2seats[6]], to_trip_id: T2b.id, to_seat_codes: [T2bSeats[0]], reason: 'Đổi chuyến' });
ok(r.s === 200, 'B chuyển vé hold của A sang phơi khác', r);
r = await rep(sA.c);
ok(r.j.booked_ticket_count === 0, 'A: vé hold bị người khác chuyển đi → lượt đặt tính cho người chuyển (booked_by đổi), A không còn', r.j);
r = await rep(sB.c);
ok(r.j.booked_ticket_count === 1, 'B (người chuyển) mang lượt đặt', r.j);
r = await sB.c.post('/closing/shift', body({ actual_cash: 0 }));
ok(r.s === 201, 'B kết ca (chỉ số đặt)', r);

// =====================================================================================
// 9. Tiền đi theo vé khi chuyển liên phơi (method trên transfer_*)
// =====================================================================================
const T4 = await mkTrip(4, '13:00'), T5 = await mkTrip(5, '14:00');
const T4s = await seatsOf(T4), T5s = await seatsOf(T5);
const x1 = await sellNew(admin, T4, [T4s[0]], {}, 'Chuyển khoản');
r = await admin.post(`/booking/trips/${T4.id}/transfer`, { seat_codes: [T4s[0]], to_trip_id: T5.id, to_seat_codes: [T5s[0]] });
ok(x1.s === 201 && r.s === 200, 'chuyển vé đã bán (chuyển khoản 250k) T4 → T5', [x1.s, r.s]);
let p4 = (await admin.get(`/closing/trips/${T4.id}/depart-preview`)).j.summary.totals, p5 = (await admin.get(`/closing/trips/${T5.id}/depart-preview`)).j.summary.totals;
ok(p4.transfer_amount === 0 && p4.cash_amount === 0 && p5.transfer_amount === 250000 && p5.cash_amount === 0, 'tiền đi theo vé: T4 chuyển khoản 0, T5 +250k chuyển khoản', { p4, p5 });
const x2 = await book(admin, T4, [T4s[1], T4s[2]], {}, { amount: 100000, method: 'Tiền mặt' });
r = await sellHold(admin, x2.j.tickets[0].ticket_id, 'Chuyển khoản');
const r2b = await sellHold(admin, x2.j.tickets[1].ticket_id, 'Chuyển khoản');
r.s = r.s === 200 && r2b.s === 200 ? 200 : 500;
ok(x2.s === 201 && r.s === 200, 'vé 2 ghế thu cọc mặt 100k + chuyển khoản 400k', [x2.s, r.s]);
r = await admin.post(`/booking/trips/${T4.id}/transfer`, { seat_codes: [T4s[1]], to_trip_id: T5.id, to_seat_codes: [T5s[1]] });
ok(r.s === 200, 'chuyển 1 trong 2 ghế sang T5', r);
p4 = (await admin.get(`/closing/trips/${T4.id}/depart-preview`)).j.summary.totals; p5 = (await admin.get(`/closing/trips/${T5.id}/depart-preview`)).j.summary.totals;
ok(p4.cash_amount === 50000 && p4.transfer_amount === 200000, 'T4 còn 50k mặt + 200k chuyển khoản (chia theo tỷ lệ 1:4)', p4);
ok(p5.cash_amount === 50000 && p5.transfer_amount === 450000, 'T5 nhận 50k mặt + 200k chuyển khoản (cộng 250k trước đó)', p5);
ok(p4.cash_amount + p5.cash_amount === 100000 && p4.transfer_amount + p5.transfer_amount === 650000, 'tổng tiền hai phơi không đổi sau chuyển', { p4, p5 });
r = await rep(admin);
ok(r.j.cash_amount === 100000 && r.j.transfer_amount === 650000, 'kết ca KHÔNG đếm transfer_* (chỉ thu thật của admin)', r.j);

// =====================================================================================
// 10. Kết thay (admin gốc) + nhân viên nghỉ việc
// =====================================================================================
await sellNew(lvr.c, T2, [T2seats[7]]);
await sellNew(rsg.c, T2, [T2seats[8]], {}, 'Chuyển khoản');
let ps = (await admin.get('/closing/shift/pending-staff')).j;
ok(Array.isArray(ps) && !ps.some((x) => x.user_id === lvr.userId), 'nhân viên còn làm việc không nằm trong pending-staff', ps);
r = await admin.patch(`/admin/users/${lvr.userId}/status`, { is_active: false, reason: 'Nghỉ việc đột xuất' });
ok(r.s === 200, 'khóa tài khoản Leaver', r);
r = await admin.patch(`/admin/employees/${rsg.empId}`, { status_code: 'left', left_date: day(0), reason: 'Nghỉ việc' });
ok(r.s === 200, 'nhân viên Resign chuyển sang nghỉ việc', r);
ps = (await admin.get('/closing/shift/pending-staff')).j;
ok(ps.find((x) => x.user_id === lvr.userId)?.reason === 'locked' && ps.find((x) => x.user_id === rsg.userId)?.reason === 'resigned', 'pending-staff: Leaver = locked, Resign = resigned', ps);
ok(ps.find((x) => x.user_id === lvr.userId)?.name === lvr.name && ps.find((x) => x.user_id === lvr.userId)?.code, 'pending-staff có tên + mã nhân viên');
r = await admin.get(`/closing/shift/report?user_id=${lvr.userId}`);
ok(r.s === 200 && r.j.user_name === lvr.name && r.j.cash_amount === 250000 && r.j.sold_ticket_count === 1 && r.j.show_advance === false, 'admin xem báo cáo của Leaver', r.j);
r = await admin.post('/closing/shift', body({ actual_cash: 250000, on_behalf_of_user_id: lvr.userId }));
ok(r.s === 422, 'kết thay không ghi chú → 422', r);
r = await admin.post('/closing/shift', body({ actual_cash: 250000, on_behalf_of_user_id: lvr.userId, note: 'Nhân viên nghỉ việc, admin kết thay' }));
ok(r.s === 201 && r.j.user_name === lvr.name && r.j.closed_on_behalf_by_name && r.j.closed_on_behalf_by_name !== r.j.user_name && r.j.cash_amount === 250000 && r.j.diff_amount === 0, 'admin kết thay Leaver', r);
r = await admin.get(`/closing/shift/report?user_id=${lvr.userId}`);
ok(r.j.cash_amount === 0 && r.j.sold_ticket_count === 0, 'sau kết thay: báo cáo Leaver rỗng', r.j);
r = await admin.post('/closing/shift', body({ on_behalf_of_user_id: lvr.userId, note: 'lần hai' }));
ok(r.s === 422 && code(r) === 'NOTHING_TO_CLOSE', 'kết thay lần hai → NOTHING_TO_CLOSE', r);
r = await admin.post('/closing/shift', body({ actual_transfer: 250000, on_behalf_of_user_id: rsg.userId, note: 'Nghỉ việc' }));
ok(r.s === 201 && r.j.transfer_amount === 250000 && r.j.station_name === stA.name, 'admin kết thay Resign (trạm chính của nhân viên được kết thay)', r);
ps = (await admin.get('/closing/shift/pending-staff')).j;
ok(!ps.some((x) => [lvr.userId, rsg.userId].includes(x.user_id)), 'pending-staff hết sau khi kết thay', ps);
r = await admin.post('/closing/shift', body({ on_behalf_of_user_id: sB.userId, note: 'x' }));
ok(r.s === 403, 'kết thay người còn làm việc → 403', r);

// =====================================================================================
// 11. Nhắc việc
// =====================================================================================
r = await frz.c.get('/closing/reminders/trips');
ok(r.s === 200 && r.j.remind_hours === 72 && Array.isArray(r.j.items), 'nhắc phơi: ngưỡng 72 giờ + danh sách', r.j);
ok(!r.j.items.some((x) => x.trip_id === T1.id), 'phơi đã đóng băng không nằm trong nhắc', r.j.items);
r = await admin.get('/closing/reminders/shifts');
ok(r.s === 200 && r.j.remind_hours === 72 && Array.isArray(r.j.items), 'nhắc kết ca: ngưỡng 72 giờ + danh sách', r.j);
if (TEST_DB) {
  ok(psql(`UPDATE app_settings SET value = '0.0001' WHERE key IN ('trip_freeze_remind_hours', 'shift_remind_hours')`).ok, 'đặt ngưỡng nhắc rất nhỏ (DB test)');
  ok((await dsp.c.post(`/closing/trips/${T8.id}/reopen`, { reason: 'Kiểm tra nhắc' })).s === 200, 'mở Re-open T8');
  r = await frz.c.get('/closing/reminders/trips');
  const it3 = r.j.items.find((x) => x.trip_id === T3.id), it8 = r.j.items.find((x) => x.trip_id === T8.id);
  ok(r.j.remind_hours > 0 && r.j.remind_hours < 1 && it3 && it8, 'nhắc phơi quá hạn có T3 và T8', r.j);
  ok(it3 && it8 && it3.advance_pending === false && it3.has_open_reopen === false && it8.has_open_reopen === true && it8.advance_pending === true && it8.hours_since_departed >= 0, 'nhắc: advance_pending / has_open_reopen đúng', { it3, it8 });
  ok(it3 && it3.trip_label.includes(' - ') && it3.plate === veh.plate && it3.depart_date === T3.depart_date, 'nhắc: nhãn / biển số / ngày', it3);
  ok(r.j.items.every((x) => x.trip_id !== T1.id), 'T1 (đã đóng băng) không nhắc');
  r = await sellNew(pln.c, T2, [T2seats[9]]);
  ok(r.s === 201, 'Plain bán một vé trên T2', r);
  await new Promise((res) => setTimeout(res, 800)); // dòng chưa đếm phải cũ hơn ngưỡng 0,36 giây
  r = await admin.get('/closing/reminders/shifts');
  ok(r.j.items.some((x) => x.user_id === pln.userId && x.reason === 'active' && x.code && x.station_name === stB.name), 'nhắc kết ca có Plain (active)', { want: pln.userId, items: r.j.items.map((x) => [x.name, x.reason, x.station_name]) });
  ok(psql(`UPDATE app_settings SET value = '72' WHERE key IN ('trip_freeze_remind_hours', 'shift_remind_hours')`).ok, 'trả ngưỡng nhắc về 72');
}

// =====================================================================================
// 12. Bất biến ở mức DB (cần TEST_DB)
// =====================================================================================
if (TEST_DB) {
  const T1id = T1.id;
  let q = psql(`UPDATE shift_closings SET note = 'sửa' WHERE id = ${cA.shift_closing_id}`);
  ok(!q.ok && q.err.includes('chỉ thêm dòng'), 'DB: shift_closings không UPDATE được', q);
  q = psql(`DELETE FROM shift_closing_payments WHERE shift_closing_id = ${cA.shift_closing_id}`);
  ok(!q.ok && q.err.includes('chỉ thêm dòng'), 'DB: shift_closing_payments không DELETE được', q);
  q = psql(`UPDATE trip_parts SET cash_amount = 1 WHERE trip_id = ${T1id}`);
  ok(!q.ok && q.err.includes('chỉ thêm dòng'), 'DB: trip_parts không UPDATE được', q);
  q = psql(`DELETE FROM trip_closings WHERE trip_id = ${T1id}`);
  ok(!q.ok && q.err.includes('chỉ thêm dòng'), 'DB: trip_closings không DELETE được', q);
  q = psql(`UPDATE trip_advance_given_logs SET advance_amount = 1 WHERE trip_id = ${T1id}`);
  ok(!q.ok, 'DB: log tiền ứng đã đưa bất biến', q);
  q = psql(`DELETE FROM trip_advance_returns WHERE trip_id = ${T1id}`);
  ok(!q.ok && q.err.includes('không xóa'), 'DB: dòng nhận lại tiền ứng không xóa được', q);
  q = psql(`UPDATE tickets SET note = 'x' WHERE trip_id = ${T1id}`);
  ok(!q.ok && q.err.includes('đóng băng'), 'DB: không sửa vé của phơi đã đóng băng (kể cả SQL trực tiếp)', q);
  q = psql(`INSERT INTO ticket_payments (ticket_id, kind, amount, method, station_id, created_by) SELECT id, 'payment', 1000, 'Tiền mặt', selling_station_id, sold_by FROM tickets WHERE trip_id = ${T1id} LIMIT 1`);
  ok(!q.ok && q.err.includes('đóng băng'), 'DB: không ghi tiền cho phơi đã đóng băng', q);
  q = psql(`UPDATE trip_manifests SET advance_amount = 1, advance_revision = advance_revision + 1 WHERE trip_id = ${T1id}`);
  ok(!q.ok, 'DB: không sửa tiền ứng đã đưa của phơi đã đóng băng', q);
  q = psql(`UPDATE trip_manifests SET advance_amount = 150000, advance_revision = advance_revision + 1 WHERE trip_id = ${T3.id}`);
  ok(!q.ok && q.err.includes('khóa'), 'DB: đã nhận lại tiền ứng → khóa số đã đưa (trigger)', q);
  q = psql(`INSERT INTO shift_closings (user_id, station_id, cash_amount, payable_amount, actual_cash, actual_transfer, diff_amount) SELECT user_id, (SELECT id FROM stations LIMIT 1), 5, 5, 5, 0, 0 FROM users LIMIT 1`);
  ok(!q.ok && q.err.includes('Kết ca'), 'DB: header kết ca không khớp bảng con → từ chối lúc commit (S9)', q);
  q = psql(`INSERT INTO trip_closings (trip_id, closed_by, station_id, ticket_count, passenger_count, total_amount, paid_amount, cash_amount, transfer_amount) SELECT ${T3.id}, (SELECT user_id FROM users LIMIT 1), (SELECT id FROM stations LIMIT 1), 9, 9, 9, 9, 9, 9`);
  ok(!q.ok && q.err.includes('Tổng thực tế'), 'DB: tổng đóng băng khác tổng các phần → từ chối (P2)', q);
  q = psql(`SELECT count(*) FROM (SELECT payment_id FROM shift_closing_payments GROUP BY payment_id HAVING count(*) > 1) x`);
  ok(q.out === '0', 'DB: không dòng tiền nào bị đếm hai lần', q);
  q = psql(`SELECT count(*) FROM (SELECT origin_ticket_id, kind FROM shift_closing_tickets GROUP BY 1, 2 HAVING count(*) > 1) x`);
  ok(q.out === '0', 'DB: không lượt vé nào bị đếm hai lần', q);
  q = psql(`SELECT count(*) FROM shift_closings s WHERE NOT is_legacy AND (cash_amount <> COALESCE((SELECT sum(cash_amount) FROM shift_closing_stations WHERE shift_closing_id = s.id), 0) OR payable_amount <> cash_amount + transfer_amount - expense_amount - (advance_given_amount - advance_expense_amount) + advance_returned_amount)`);
  ok(q.out === '0', 'DB: mọi kết ca: header = tổng theo trạm, payable đúng công thức', q);
  q = psql(`SELECT count(DISTINCT event_type) FROM activity_logs WHERE event_type IN ('depart', 'open_reopen', 'close_reopen', 'freeze', 'receive_trip_advance', 'edit_trip_advance', 'edit_trip_advance_given', 'close_shift')`);
  ok(q.out === '8', 'nhật ký: đủ 8 loại sự kiện depart / open_reopen / close_reopen / freeze / tiền ứng / close_shift', q);
} else console.log('(bỏ qua phần kiểm tra mức DB: chưa đặt TEST_DB)');

console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
