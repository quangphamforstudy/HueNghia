// Quét TRƯỜNG HỢP BIÊN của Trung chuyển + các luồng nối từ Đặt vé sang Trung chuyển: lỗi người dùng (sai kiểu, quá dài, chuỗi độc hại, id lạ), lỗi hệ thống
// (mất kết nối DB, body quá lớn, session hỏng), tranh chấp đồng thời, và ĐO THỜI GIAN xử lý với dữ liệu lớn. Bổ sung cho transship-sweep.mjs (đường chính).
// CHỈ chạy trên DB TEST nhân bản (huenghia_test): phần "mất kết nối DB" đổi CONNECTION LIMIT của DB đó. Cách chạy:
//   API=http://localhost:8091/api npm run test:transship-edge     (backend trỏ DATABASE_URL=...huenghia_test; container DB tên huenghia-db-1)
import { execSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8091/api';
const DB = process.env.TEST_DB ?? 'huenghia_test';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
if (!/test|clean/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
const psql = (sql, db = DB) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${db} -v ON_ERROR_STOP=1`, { input: sql, encoding: 'utf8' });

let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : '')); };
const section = (s) => console.log(`\n== ${s}`);

// ---------- client có đo thời gian từng request ----------
const timings = []; // { k: 'GET /transship/rows', ms }
class Client {
  cookie = '';
  async call(method, path, body) {
    const t0 = performance.now();
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const text = await res.text();
    timings.push({ k: `${method} ${path.split('?')[0].replace(/\/\d+/g, '/:id')}`, ms: performance.now() - t0 });
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j, text };
  }
  /** Gửi nguyên văn (body hỏng, content-type lạ, body khổng lồ). */
  async raw(method, path, rawBody, headers = { 'Content-Type': 'application/json' }) {
    const res = await fetch(B + path, { method, headers: { ...headers, ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: rawBody });
    const text = await res.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j, text };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
  put = (p, b) => this.call('PUT', p, b);
  del = (p) => this.call('DELETE', p);
}
const code = (r) => r.j?.error?.code;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);
let phoneSeq = 0;
const phone = () => `09${sfx}${String(++phoneSeq).padStart(2, '0')}`.slice(0, 10).padEnd(10, '0');
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- đăng nhập + dữ liệu tham chiếu ----------
const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

const [dirs, routes, stations, vtypes, vehicles, etypes, employees] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employee-types', 'employees'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const lineOk = (t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null;
// TC-15 bán 1 ghế đôi cho 2 khách cần loại xe CÓ giá ghế đôi cho cặp trạm test: ưu tiên loại xe có khung giá đôi trên tuyến này, không thì loại đầu tiên hợp lệ.
const frames = (await admin.get('/admin/price-frames')).j ?? [];
const dblName = frames.filter((f) => f.route_id === route?.id && f.from_station_ids.includes(stFrom?.id) && f.to_station_ids.includes(stTo?.id)).flatMap((f) => f.vehicles).find((v) => v.double_seat_price > 0)?.vehicle_type;
const lineType = vtypes.find((t) => lineOk(t) && t.name === dblName) ?? vtypes.find(lineOk);
const shuttleType = vtypes.find((t) => t.scope === 'shuttle' && t.is_active && !t.deleted_at);
const shuttleVeh = vehicles.find((v) => v.is_active && v.vehicle_type_id === shuttleType.id);
const lineVeh = vehicles.find((v) => v.is_active && vtypes.find((t) => t.id === v.vehicle_type_id)?.scope === 'line');
const driverType = etypes.find((t) => t.code === 'shuttle_driver');
const callCenterEmp = employees.find((e) => e.status_code === 'working' && etypes.find((t) => t.id === e.employee_type_id)?.code === 'call_center');
if (!(dir && route && stFrom && stTo && lineType && shuttleVeh && lineVeh && driverType && callCenterEmp)) { console.log('thiếu dữ liệu tham chiếu'); process.exit(1); }

// Bán vé cần phơi đã có xe (NO_VEHICLE): xe cùng loại cho phơi test.
const tripVeh = vehicles.find((v) => v.is_active && v.vehicle_type_id === lineType.id);
if (!tripVeh) { console.log('thiếu xe cùng loại với loại xe test'); process.exit(1); }
const mkTrip = async (n, time = '06:00') => {
  const x = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: time, vehicle_type_id: lineType.id, name: `Phơi biên ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: day(40 + Math.floor(Math.random() * 600)), vehicle_id: tripVeh.id, driver_id: null, helper_id: null });
  ok(x.s === 201, `tạo phơi ${n}`, x);
  return x.j;
};
const map = async (t) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j;
const freeSeats = async (t, n) => (await map(t)).seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, n).map((s) => s.seat_code);
const emp = (o) => ({ employee_type_id: driverType.id, full_name: `Tài xế biên ${sfx}`, phone_number: '0909111222', email: null, address: null, license: 'D', license_expiry: '2030-01-01', hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [stFrom.id], primary_station_id: stFrom.id, region_keys: [], reason: null, ...o });
const D1 = (await admin.post('/admin/employees', emp({}))).j;
const D2 = (await admin.post('/admin/employees', emp({ full_name: `Tài xế biên ${sfx} B` }))).j;
const Dsus = (await admin.post('/admin/employees', emp({ full_name: `Tài xế ngưng ${sfx}`, status_code: 'suspended' }))).j;
const T1 = await mkTrip(1);
const T2 = await mkTrip(2, '00:30');

const rows = async (q = '?date=all') => (await admin.get('/transship/rows' + q)).j ?? [];
const rowOf = async (key, q = '?date=all') => (await rows(q)).find((x) => x.key === key);
const pk = (o = {}) => ({ customer_name: `Khách biên ${sfx}`, phone: phone(), phone_extra: [], ticket_count: 1, pickup_date: day(0), from_station_id: stFrom.id, pickup_address: '12 Lê Lợi, Q1', to_station_id: stTo.id, dropoff_address: null, note: null, ...o });
const newPickup = async (o = {}) => { const x = await admin.post('/transship/pickups', pk(o)); ok(x.s === 201, 'tạo khách Rước liền', x); return x.j?.pickup_request_id; };
const asg = (o = {}) => ({ trip_id: T1.id, seat_codes: [], unit_price: 280000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', expect_ticket_id: null, ...o });
const tgtP = (pid, leg = 'pickup') => ({ ticket_id: null, pickup_request_id: pid, leg });
const tgtT = (id, leg = 'pickup') => ({ ticket_id: id, pickup_request_id: null, leg });
const legs = (items, driver, vehicle = null, clear = false) => admin.post('/transship/legs/update', { items, driver_id: driver?.id ?? null, vehicle_id: vehicle, clear_driver: clear });
const info = (o = {}) => ({ customer_name: `Khách TC ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Trung chuyển', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: '88 Hậu Giang, Q6', dropoff_address: 'Chợ Tân Châu', has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 270000, is_double_seat: false, zero_price_reason: null, ...o });
const book = (trip, seats, o = {}, deposit = null) => admin.post('/booking/tickets', { trip_id: trip.id, seat_codes: seats, ...info(o), deposit, rebook: false });
const sellNew = (trip, seats, o = {}) => admin.post('/booking/tickets/sell', { trip_id: trip.id, seat_codes: seats, ...info(o), payment_method: 'Tiền mặt', rebook: false });
const tkOf = async (trip, id) => (await map(trip)).tickets.find((x) => x.ticket_id === id);
const editBody = (t, o = {}) => ({ customer_name: t.customer_name, phone: t.phone, phone_extra: t.phone_extra, guest_type: t.guest_type, from_station_id: t.from_station_id, to_station_id: t.to_station_id, first_stop: t.first_stop, last_stop: t.last_stop, pickup_address: t.pickup_address, dropoff_address: t.dropoff_address, has_luggage: t.has_luggage, luggage_note: t.luggage_note, note: t.note, agent_id: t.agent_id, unit_price: t.unit_price, is_double_seat: t.is_double_seat, zero_price_reason: t.zero_price_reason, deposit_amount: t.deposit_amount, deposit_method: t.deposit_method ?? 'Tiền mặt', price_scope: 'one', ...o });

// =====================================================================================================================
section('A. LỖI NGƯỜI DÙNG: dữ liệu vào sai');
const P0 = await newPickup();
ok((await admin.raw('POST', '/transship/pickups', '{bad json')).s === 400, 'JSON hỏng → 400 (không 500)');
ok((await admin.raw('POST', '/transship/pickups', '')).s === 422, 'body rỗng → 422');
ok((await admin.raw('POST', '/transship/pickups', JSON.stringify(pk()), { 'Content-Type': 'text/plain' })).s === 422, 'sai Content-Type → 422');
ok((await admin.raw('POST', '/transship/pickups', JSON.stringify(pk({ note: 'x'.repeat(5_000_000) })))).s === 413, 'body 5MB (vượt giới hạn 4mb của main.ts) → 413 (không 500)');
for (const [label, o] of [
  ['ticket_count dạng chuỗi', { ticket_count: '2' }], ['ticket_count thập phân', { ticket_count: 2.5 }], ['ticket_count null', { ticket_count: null }], ['ticket_count 61', { ticket_count: 61 }],
  ['tên 201 ký tự', { customer_name: 'a'.repeat(201) }], ['tên chỉ khoảng trắng', { customer_name: '   ' }], ['phone chữ cái', { phone: 'abcdefghij' }], ['phone 12 số', { phone: '091234567890' }],
  ['phone_extra 6 số', { phone_extra: ['0901000001', '0901000002', '0901000003', '0901000004', '0901000005', '0901000006'] }], ['phone_extra sai', { phone_extra: ['abc'] }],
  ['địa chỉ đón 501 ký tự', { pickup_address: 'a'.repeat(501) }], ['ghi chú 1001 ký tự', { note: 'a'.repeat(1001) }], ['pickup_date 2026-13-45', { pickup_date: '2026-13-45' }], ['pickup_date chữ', { pickup_date: 'hôm nay' }],
  ['from_station_id âm', { from_station_id: -1 }], ['from_station_id không tồn tại', { from_station_id: 999999 }], ['from_station_id vượt MAX', { from_station_id: 2 ** 60 }],
]) ok([400, 422].includes((await admin.post('/transship/pickups', pk(o))).s), `khách Rước liền: ${label} → 4xx`, o);
for (const [label, name] of [['SQL injection', "'); DROP TABLE tickets;--"], ['XSS', '<script>alert(1)</script>'], ['emoji + Unicode', 'Nguyễn Văn Ạ 😀 漢字'], ['200 ký tự', 'a'.repeat(200)]]) {
  const id = await newPickup({ customer_name: name });
  const row = await rowOf(`P:${id}`);
  ok(row?.customer_name === name, `tên "${label}" lưu và trả nguyên văn`, row?.customer_name);
}
ok((await admin.get('/transship/rows?date=all')).s === 200 && (await tkOf(T1, -1)) === undefined, 'bảng tickets còn nguyên sau chuỗi SQL injection');
r = await admin.post('/transship/pickups', pk({ phone: '+84 912 345 678', phone_extra: ['0912345678', '0901000009', '0901000009'] }));
let row = await rowOf(`P:${r.j.pickup_request_id}`);
ok(r.s === 201 && row.phone === '0912345678' && row.phone_extra.join() === '0901000009', 'SĐT +84 → 0…, SĐT phụ bỏ trùng số chính và trùng nhau', row);
r = await admin.post('/transship/pickups', { ...pk(), station_id: 999, created_by: '00000000-0000-0000-0000-000000000000', pickup_request_id: 1, ticket_id: 1 });
ok(r.s === 201, 'trường lạ (station_id, created_by, ticket_id) bị bỏ qua, không lỗi', r);
row = await rowOf(`P:${r.j.pickup_request_id}`);
ok(row && row.ticket_id === null, 'ticket_id gửi lên không làm khách có vé');
ok([200].includes((await admin.get('/transship/rows?date=2026-13-45')).s) && (await admin.get('/transship/rows?date=%27OR%201=1')).s === 200, 'rows?date= sai / SQL injection → 200, không 500');
const far = await newPickup({ pickup_date: '2099-12-31' });
const past = await newPickup({ pickup_date: '2000-01-01' });
ok((await rows('?date=2099-12-31')).some((x) => x.key === `P:${far}`) && (await rows('?date=2000-01-01')).some((x) => x.key === `P:${past}`), 'ngày rước rất xa / rất cũ vẫn lọc đúng');
for (const p of ['0', 'abc', '-1', '99999999999999999999', '1.5']) {
  ok((await admin.post(`/transship/pickups/${p}/assign`, asg({ seat_codes: ['A1'] }))).s === 404, `id đường dẫn "${p}" → 404`);
}
ok((await admin.post('/transship/print-batches/abc/dismiss')).s === 404 && (await admin.del('/transship/driver-vehicles/abc')).s === 404 && (await admin.post('/transship/notices/0/dismiss')).s === 404, 'id lạ ở dismiss / driver-vehicles → 404');

// =====================================================================================================================
section('B. CHỈ ĐỊNH XE: ghế, giá, tiền, phơi');
const s1 = await freeSeats(T1, 14);
let pid = await newPickup({ ticket_count: 2 });
for (const [label, body] of [
  ['ghế trùng nhau (A,A) cho 2 khách', asg({ seat_codes: [s1[0], s1[0]] })], ['ghế rỗng', asg({ seat_codes: [''] })], ['ghế không tồn tại', asg({ seat_codes: ['ZZ99', 'ZZ98'] })],
  ['61 ghế', asg({ seat_codes: Array.from({ length: 61 }, (_, i) => `G${i}`) })], ['không có ghế', asg({ seat_codes: [] })], ['giá âm', asg({ seat_codes: [s1[0], s1[1]], unit_price: -1 })],
  ['giá thập phân', asg({ seat_codes: [s1[0], s1[1]], unit_price: 1.5 })], ['giá 10 tỷ', asg({ seat_codes: [s1[0], s1[1]], unit_price: 1e10 })], ['phương thức thanh toán lạ', asg({ seat_codes: [s1[0], s1[1]], payment_method: 'Bitcoin' })],
  ['thiếu trip_id', { ...asg({ seat_codes: [s1[0], s1[1]] }), trip_id: undefined }], ['trip_id chuỗi', asg({ seat_codes: [s1[0], s1[1]], trip_id: 'abc' })], ['ghế đôi + 2 ghế = 4 khách', asg({ seat_codes: [s1[0], s1[1]], is_double_seat: true })],
]) ok([400, 422].includes((await admin.post(`/transship/pickups/${pid}/assign`, body)).s), `chỉ định: ${label} → 4xx`);
ok((await admin.post(`/transship/pickups/${pid}/assign`, asg({ trip_id: 999999999, seat_codes: [s1[0], s1[1]] }))).s === 404, 'phơi không tồn tại → 404');
r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ seat_codes: [s1[0]], is_double_seat: true }));
row = await rowOf(`T:${r.j?.ticket_id}`);
ok(r.s === 200 && row?.guest_count === 2 && row.is_double_seat, '1 ghế đôi cho 2 khách → được, guest_count 2 (TC-15)', r);
let pid2 = await newPickup();
ok(code(await admin.post(`/transship/pickups/${pid2}/assign`, asg({ seat_codes: [s1[0]] }))) === 'SEAT_TAKEN', 'ghế đã có người → 409 SEAT_TAKEN');
r = await admin.post(`/transship/pickups/${pid2}/assign`, asg({ seat_codes: [s1[2]], unit_price: 0, zero_price_reason: 'Khuyến mãi' }));
let tk = await tkOf(T1, r.j?.ticket_id);
ok(r.s === 200 && tk?.unit_price === 0 && tk.zero_price_reason === 'Khuyến mãi' && tk.paid_amount === 0, 'giá 0đ + lý do (admin có change_price) → vé 0đ, không có dòng thu tiền', tk);
// trạng thái phơi
const T3 = await mkTrip(3);
ok((await admin.post(`/admin/trips/${T3.id}/cancel`, { cancel_reason_id: 1, cancel_note: null })).s === 200, 'hủy phơi T3');
pid = await newPickup();
ok(code(await admin.post(`/transship/pickups/${pid}/assign`, asg({ trip_id: T3.id, seat_codes: ['A1'] }))) === 'TRIP_LOCKED', 'chỉ định vào phơi đã hủy → 409 TRIP_LOCKED');
// đổi chỉ định: giá thấp hơn → hoàn chênh lệch, giá cao hơn → thu thêm
pid = await newPickup();
r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ seat_codes: [s1[3]], unit_price: 300000 }));
const a1 = r.j.ticket_id;
r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ seat_codes: [s1[4]], unit_price: 200000, expect_ticket_id: a1 }));
const a2 = r.j.ticket_id;
tk = await tkOf(T1, a2);
ok(r.s === 200 && tk.paid_amount === 200000 && tk.total_amount === 200000 && !(await tkOf(T1, a1)), 'đổi chỉ định giá thấp hơn: hoàn chênh, vé mới thu đúng 200000', tk);
r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ seat_codes: [s1[4]], unit_price: 350000, expect_ticket_id: a2 }));
tk = await tkOf(T1, r.j?.ticket_id);
ok(r.s === 200 && tk.paid_amount === 350000 && tk.seat_codes.join() === s1[4], 'đổi chỉ định đúng ghế của chính vé cũ, giá cao hơn: thu thêm → 350000', r);
ok((await admin.get(`/booking/history?q=${tk.phone}`)).s === 200, 'booking/history đọc được vé sinh từ Rước liền');

// =====================================================================================================================
section('C. GÁN TÀI XẾ: đầu vào sai');
pid = await newPickup();
const bulk = await Promise.all(Array.from({ length: 20 }, () => newPickup()));
ok((await admin.post('/transship/legs/update', { items: [], driver_id: D1.id, vehicle_id: null, clear_driver: false })).s === 422, 'items rỗng → 422');
ok((await admin.post('/transship/legs/update', { items: Array.from({ length: 201 }, () => tgtP(pid)), driver_id: D1.id, vehicle_id: null, clear_driver: false })).s === 422, '201 items → 422');
ok((await admin.post('/transship/legs/update', { items: [{ leg: 'pickup' }], driver_id: D1.id, vehicle_id: null, clear_driver: false })).s === 422, 'item thiếu cả ticket_id lẫn pickup_request_id → 422');
ok((await admin.post('/transship/legs/update', { items: [{ ...tgtP(pid), leg: 'giua' }], driver_id: D1.id, vehicle_id: null, clear_driver: false })).s === 422, 'leg lạ → 422');
ok((await admin.post('/transship/legs/update', { items: [tgtP(pid)], driver_id: D1.id, vehicle_id: null })).s === 422, 'thiếu clear_driver → 422');
ok((await legs([tgtP(pid)], { id: callCenterEmp.id })).s === 422, 'gán nhân viên KHÔNG phải tài xế trung chuyển → 422');
ok((await legs([tgtP(pid)], Dsus)).s === 422, 'gán tài xế đang tạm ngưng → 422');
ok((await legs([tgtP(pid)], D1, lineVeh.id)).s === 422, 'gán xe tuyến (không phải xe trung chuyển) → 422');
r = await admin.post('/admin/vehicles', { plate: `TC${sfx}X`, vehicle_type_id: shuttleType.id, is_active: false, note: null, default_driver_id: null, default_helper_id: null });
ok(r.s === 201 && (await legs([tgtP(pid)], D1, r.j.id)).s === 422, 'gán xe trung chuyển đã tắt → 422', r);
ok((await legs([tgtP(pid), tgtP(pid)], D1)).s === 200 && (await rowOf(`P:${pid}`)).pickup.driver_id === D1.id, 'cùng một dòng hai lần trong một lệnh → vẫn đúng');
let t0 = performance.now();
r = await legs(bulk.map((i) => tgtP(i)), D2, shuttleVeh.id);
const bulkMs = performance.now() - t0;
const bulkRows = await rows();
ok(r.s === 200 && bulk.every((i) => bulkRows.find((x) => x.key === `P:${i}`)?.pickup.status === 'enroute'), 'gán hàng loạt 20 khách trong MỘT lệnh → cả 20 enroute');
console.log(`   thời gian gán hàng loạt 20 dòng: ${bulkMs.toFixed(0)}ms`);
ok((await legs(bulk.map((i) => tgtP(i, 'dropoff')), D1)).s === 422 && bulk.every(async (i) => true), 'chặng trả của khách chờ → 422 cả lệnh');
// chặng trả của vé không có điểm trả
pid = await newPickup();
r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ seat_codes: [s1[5]] }));
ok((await legs([tgtT(r.j.ticket_id, 'dropoff')], D1)).s === 422, 'vé không có điểm trả: gán chặng trả → 422');

// =====================================================================================================================
section('D. GHI CHÚ');
pid = await newPickup();
ok((await admin.patch('/transship/legs/office-note', { ...tgtP(pid), office_note: 'a'.repeat(1001) })).s === 422, 'office_note 1001 ký tự → 422');
ok((await admin.patch('/transship/legs/office-note', { ...tgtP(pid), office_note: 'a'.repeat(1000) })).s === 200, 'office_note 1000 ký tự → ok');
ok((await admin.patch('/transship/legs/office-note', { ...tgtP(pid), office_note: '   ' })).s === 200 && (await rowOf(`P:${pid}`)).pickup.office_note === null, 'ghi chú chỉ khoảng trắng → xóa (null)');
ok((await admin.patch('/transship/legs/driver-note', { ...tgtP(pid), driver_note: 'Gọi 3 lần không bắt máy 📵' })).s === 200 && (await rowOf(`P:${pid}`)).pickup.driver_note === 'Gọi 3 lần không bắt máy 📵', 'driver_note có emoji');
ok((await admin.patch('/transship/legs/driver-note', { ...tgtP(pid, 'dropoff'), driver_note: 'x' })).s === 422, 'ghi chú chặng trả của khách chờ → 422');
ok((await admin.patch('/transship/legs/driver-note', { ticket_id: 999999999, pickup_request_id: null, leg: 'pickup', driver_note: 'x' })).s === 404, 'ghi chú vé không tồn tại → 404');
ok((await admin.patch('/transship/legs/driver-note', { leg: 'pickup', driver_note: 'x' })).s === 422, 'ghi chú không chỉ rõ dòng → 422');

// =====================================================================================================================
section('E. PHIÊN ĐĂNG NHẬP');
const bad = new Client(); bad.cookie = 'hn_session=garbage';
ok((await bad.get('/transship/rows?date=all')).s === 401 && (await bad.post('/transship/pickups', pk())).s === 401, 'cookie rác → 401');
const tNone = (await admin.post('/admin/employee-types', { name: `tc_biên ${sfx}`, requires_license: false, is_active: true, note: null, permissions: ['view_transship'], grantable_permissions: [] })).j;
const eu = (await admin.post('/admin/employees', emp({ employee_type_id: tNone.id, full_name: `Mới ${sfx}`, license: null, license_expiry: null }))).j;
const uname = `moi${sfx}`.slice(0, 20);
await admin.post('/admin/users', { employee_id: eu.id, username: uname, password: 'Pass12345' });
const fresh = new Client();
await fresh.post('/auth/login', { username: uname, password: 'Pass12345' });
ok(code(await fresh.get('/transship/rows?date=all')) === 'PASSWORD_CHANGE_REQUIRED', 'tài khoản chưa đổi mật khẩu → chặn /transship/rows (PASSWORD_CHANGE_REQUIRED)');
await fresh.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
await fresh.post('/auth/login', { username: uname, password: 'Pass54321' });
ok((await fresh.get('/transship/rows?date=all')).s === 200, 'đổi mật khẩu xong → vào được');
await fresh.post('/auth/logout');
ok((await fresh.get('/transship/rows?date=all')).s === 401, 'đã đăng xuất → dùng lại cookie cũ bị 401');

// =====================================================================================================================
section('F. LUỒNG ĐẶT VÉ → TRUNG CHUYỂN');
// F1. đặt vé hold (có cọc) → hiện bên Trung chuyển → sửa vé → gán tài xế → khóa SĐT
const sF = await freeSeats(T2, 24);
r = await book(T2, [sF[0]], { phone: '0911000001' }, { amount: 100000, method: 'Tiền mặt' });
const F1 = r.j.ticket_id;
row = await rowOf(`T:${F1}`);
ok(r.s === 201 && row?.ticket_status === 'hold' && row.phone === '0911000001' && row.pickup.status === 'waiting' && row.dropoff.status === 'waiting', 'F1 đặt vé hold Trung chuyển → hiện ngay ở rows (cả 2 chặng waiting)', row);
tk = await tkOf(T2, F1);
r = await admin.patch(`/booking/tickets/${F1}`, editBody(tk, { phone: '0911000002', customer_name: 'Đã sửa tên' }));
ok(r.s === 200 && (await rowOf(`T:${F1}`)).phone === '0911000002', 'F1 chưa có tài xế: sửa SĐT chính được, rows cập nhật', r);
await legs([tgtT(F1)], D1, shuttleVeh.id);
tk = await tkOf(T2, F1);
r = await admin.patch(`/booking/tickets/${F1}`, editBody(tk, { phone: '0911000003' }));
ok(code(r) === 'SHUTTLE_PHONE_LOCKED', 'F1 đã có tài xế: đổi SĐT chính → 422 SHUTTLE_PHONE_LOCKED (TC-21 c)', r);
r = await admin.patch(`/booking/tickets/${F1}`, editBody(tk, { phone_extra: ['0911000009'] }));
ok(r.s === 200 && (await rowOf(`T:${F1}`)).phone_extra.join() === '0911000009', 'F1 đã có tài xế: THÊM SĐT phụ → được');
tk = await tkOf(T2, F1);
ok(code(await admin.patch(`/booking/tickets/${F1}`, editBody(tk, { phone_extra: [] }))) === 'SHUTTLE_PHONE_LOCKED', 'F1 xóa SĐT phụ đã có → bị khóa');
ok((await admin.patch(`/booking/tickets/${F1}`, editBody(tk, { customer_name: 'Tên mới', unit_price: 260000, note: 'ghi chú vé' }))).s === 200, 'F1 đã có tài xế: sửa tên / giá / ghi chú → được');
ok((await admin.get(`/booking/search?q=0911000001`)).s === 200 && (await admin.get(`/booking/search?q=${encodeURIComponent('0911000009')}`)).s === 200, 'F1 tìm kiếm đặt vé theo SĐT chạy bình thường');
// F2. bán vé hold đã có tài xế → Đã đón + sổ tiền đúng
r = await admin.post(`/booking/tickets/${F1}/sell`, { payment_method: 'Chuyển khoản' });
row = await rowOf(`T:${F1}`);
tk = await tkOf(T2, F1);
ok(r.s === 200 && row.pickup.status === 'done' && row.sold_at && tk.status === 'sold' && tk.paid_amount === 260000, 'F2 bán vé hold có tài xế → Đã đón; thu đủ (cọc + phần còn lại)', { row: row?.pickup, tk: tk?.paid_amount });
ok(code(await admin.patch(`/booking/tickets/${F1}`, editBody(tk, { note: 'x' }))) === 'TICKET_SOLD', 'F2 vé sold: sửa vé → 409 TICKET_SOLD (chỉ xem)');
// F3. đặt thêm cho nhóm, bán tách vé, hủy bớt ghế, chuyển một phần ghế
r = await book(T2, [sF[1], sF[2]], { phone: '0911000010' });
const F3 = r.j.ticket_id;
const F3b = r.j.tickets[1].ticket_id; // C16: mỗi ghế một vé
await legs([tgtT(F3)], D2, shuttleVeh.id);
r = await admin.post(`/booking/tickets/${F3}/group-add`, { seat_codes: [sF[3]] });
const F3g = r.j.ticket_id;
row = await rowOf(`T:${F3g}`);
ok(r.s === 201 && row?.pickup.status === 'waiting' && row.pickup.driver_id === null && row.phone === '0911000010' && row.guest_count === 1, 'F3 đặt thêm ghế cho nhóm → vé mới hiện ở rows, copy khách + địa chỉ, chưa có tài xế (không thừa kế)', row);
r = await admin.post(`/booking/tickets/${F3b}/sell`, { payment_method: 'Tiền mặt' });
const F3s = r.j.ticket_id;
const rS = await rowOf(`T:${F3s}`), rO = await rowOf(`T:${F3}`);
ok(r.s === 200 && F3s !== F3 && rS?.ticket_status === 'sold' && rO?.ticket_status === 'hold' && rO.pickup.driver_id === D2.id && rO.pickup.status === 'enroute' && rO.guest_count === 1, 'F3 bán 1 trong 2 vé của nhóm (C16) → vé bán là vé kia, vé hold còn lại GIỮ tài xế + enroute, mỗi vé đúng số khách', { rS: rS?.pickup, rO: rO?.pickup });
ok(rS?.pickup.driver_id === null, 'F3 vé tách mới chưa có tài xế (điều hành phải gán — hành vi hiện tại, ghi nhận)');
r = await admin.post(`/booking/trips/${T2.id}/cancel-seats`, { seat_codes: [sF[2]], reason: 'Hủy bớt ghế', refund: null });
ok(r.s === 200 && (await rowOf(`T:${F3s}`)) === undefined, 'F3 hủy hẳn vé đã bán (chưa tài xế) → dòng biến mất khỏi Trung chuyển', { s: r.s, e: r.j, seats: (await tkOf(T2, F3s))?.seat_codes, status: (await tkOf(T2, F3s))?.status });
// chuyển MỘT PHẦN ghế của vé 2 ghế
r = await book(T2, [sF[4], sF[5]], { phone: '0911000011' });
const F4 = r.j.ticket_id;
await legs([tgtT(F4)], D1);
const sT = await freeSeats(T1, 20);
r = await admin.post(`/booking/trips/${T2.id}/transfer`, { seat_codes: [sF[5]], to_trip_id: T1.id, to_seat_codes: [sT[10]], scope: 'ticket', reason: null });
const movedRow = (await rows()).find((x) => x.phone === '0911000011' && x.trip_id === T1.id);
const stayRow = await rowOf(`T:${F4}`);
ok(r.s === 200 && stayRow?.guest_count === 1 && stayRow.pickup.driver_id === D1.id && movedRow?.guest_count === 1 && movedRow.pickup.driver_id === null, 'F4 chuyển 1/2 ghế sang phơi khác: vé gốc giữ tài xế + còn 1 khách; vé mới 1 khách chưa tài xế', { stay: stayRow?.pickup, moved: movedRow?.pickup });
// F5. đặt lại ghế đã hủy
const cx = (await map(T2)).cancellations.find((c) => c.prev_status === 'hold') ?? null;
r = await book(T2, [sF[6]], { phone: '0911000012' });
await admin.post(`/booking/trips/${T2.id}/cancel-seats`, { seat_codes: [sF[6]], reason: 'Đổi ý', refund: null });
const cx2 = (await map(T2)).cancellations.find((c) => c.seat_code === sF[6]);
r = await admin.post(`/booking/cancellations/${cx2.cancellation_id}/restore`, { to_trip_id: T2.id, to_seat_code: sF[7] });
row = await rowOf(`T:${r.j?.ticket_id}`);
ok(r.s === 201 && row?.ticket_status === 'hold' && row.phone === '0911000012' && row.pickup.status === 'waiting', 'F5 đặt lại vé đã hủy → vé hold mới hiện ở Trung chuyển, chưa tài xế', r);
// F6. vé sold + tài xế → hủy: chặng done không còn nhãn đỏ
r = await sellNew(T2, [sF[8]], { phone: '0911000013' });
const F6 = r.j.ticket_id;
await legs([tgtT(F6)], D1);
ok((await rowOf(`T:${F6}`)).pickup.status === 'done', 'F6 vé sold, gán tài xế sau → Đã đón');
r = await admin.post(`/booking/trips/${T2.id}/cancel-seats`, { seat_codes: [sF[8]], reason: 'Khách bỏ', refund: { amount: 270000, method: 'Tiền mặt' } });
ok(r.s === 200 && (await rowOf(`T:${F6}`)) === undefined, 'F6 hủy vé đã Đã đón (done) → biến mất, không còn nhãn "Vé đã hủy" (TC-16 b)');
// F7. vòng đời Rước liền: chỉ định → hủy → chỉ định lại × 3, đổi sang phơi khác, rồi chuyển cả vé
pid = await newPickup({ phone: '0911000020' });
const T7a = await mkTrip('7a'), T7b = await mkTrip('7b');
let last = null; let expect = null; const nos = new Set();
for (let i = 0; i < 3; i++) {
  const seat = (await freeSeats(T7a, 5))[0];
  r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ trip_id: T7a.id, seat_codes: [seat], expect_ticket_id: expect }));
  ok(r.s === 200, `F7 lần ${i + 1}: chỉ định`, r);
  nos.add(r.j.ticket_no); last = r.j.ticket_id;
  if (i < 2) {
    r = await admin.post(`/booking/trips/${T7a.id}/cancel-seats`, { seat_codes: [seat], reason: 'Thử vòng đời', refund: { amount: 280000, method: 'Tiền mặt' } });
    ok(r.s === 200 && (await rowOf(`P:${pid}`)) && !(await rowOf(`T:${last}`)), `F7 lần ${i + 1}: hủy → khách về hàng chờ`);
    expect = null;
  }
}
ok(nos.size === 3, 'F7 mỗi lần chỉ định ra mã vé mới (không tái dùng mã)', [...nos]);
await legs([tgtT(last)], D1);
const sTT = await freeSeats(T7b, 5);
r = await admin.post(`/booking/trips/${T7a.id}/transfer`, { seat_codes: [(await tkOf(T7a, last)).seat_codes[0]], to_trip_id: T7b.id, to_seat_codes: [sTT[0]], scope: 'ticket', reason: null });
const afterMove = (await rows()).find((x) => x.pickup_request_id === pid);
ok(r.s === 200 && afterMove && afterMove.key !== `T:${last}` && afterMove.trip_id === T7b.id && afterMove.pickup.driver_id === D1.id, 'F7 chuyển cả vé Rước liền sang phơi khác → khách chờ + chặng + tài xế đi theo vé mới', afterMove);
r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ trip_id: T7b.id, seat_codes: [sTT[1]], expect_ticket_id: last }));
ok(code(r) === 'PICKUP_CHANGED', 'F7 expect_ticket_id cũ (vé đã chuyển) → 409, buộc tải lại');
r = await admin.post(`/transship/pickups/${pid}/assign`, asg({ trip_id: T7b.id, seat_codes: [sTT[1]], expect_ticket_id: afterMove.ticket_id }));
ok(r.s === 200, 'F7 chỉ định lại với vé mới nhất → ok', r);

// =====================================================================================================================
section('G. TRANH CHẤP ĐỒNG THỜI');
const TG = await mkTrip('g');
const sG = await freeSeats(TG, 34);
const asgG = (o) => asg({ trip_id: TG.id, ...o });
// G1: 10 người cùng chỉ định MỘT khách chờ vào 10 ghế khác nhau → đúng 1 thành công
pid = await newPickup();
let res = await Promise.all(Array.from({ length: 10 }, (_, i) => admin.post(`/transship/pickups/${pid}/assign`, asgG({ seat_codes: [sG[10 + i]] }))));
const won = res.filter((x) => x.s === 200);
ok(won.length === 1 && res.filter((x) => x.s === 409).length === 9 && res.every((x) => x.s !== 500), 'G1 10 lệnh chỉ định song song một khách → đúng 1 thắng, 9 bị 409, không 500', res.map((x) => x.s));
const held = (await map(TG)).seats.filter((s) => sG.slice(10, 20).includes(s.seat_code) && s.ticket_id != null).length;
ok(held === 1, 'G1 chỉ 1 ghế bị giữ (không rò ghế của các lệnh thua)', held);
// G2: hai khách tranh cùng 1 ghế
const [pa, pb] = [await newPickup(), await newPickup()];
res = await Promise.all([pa, pb].map((p) => admin.post(`/transship/pickups/${p}/assign`, asgG({ seat_codes: [sG[5]] }))));
ok(res.filter((x) => x.s === 200).length === 1 && res.filter((x) => code(x) === 'SEAT_TAKEN').length === 1, 'G2 hai khách tranh một ghế → 1 thắng, 1 SEAT_TAKEN', res.map((x) => x.s));
// G3: 20 lệnh gán tài xế song song vào khách chưa có dòng chặng
pid = await newPickup();
res = await Promise.all(Array.from({ length: 20 }, (_, i) => legs([tgtP(pid)], i % 2 ? D1 : D2)));
row = await rowOf(`P:${pid}`);
ok(res.every((x) => [200, 409].includes(x.s)) && res.some((x) => x.s === 200) && row.pickup.status === 'enroute' && [D1.id, D2.id].includes(row.pickup.driver_id), 'G3 20 lệnh gán song song → không 500, kết quả cuối nhất quán (enroute + 1 trong 2 tài xế)', { codes: [...new Set(res.map((x) => `${x.s}/${code(x) ?? ''}`))], row: row?.pickup });
const dupCount = Number(psql(`SELECT count(*) FROM shuttle_assignments WHERE pickup_request_id = ${pid}`).match(/\n\s*(\d+)\n/)?.[1]);
ok(dupCount === 1, 'G3 chỉ có đúng 1 dòng shuttle_assignment cho (khách, chặng)', dupCount);
// G4: tạo 30 khách song song
res = await Promise.all(Array.from({ length: 30 }, () => admin.post('/transship/pickups', pk())));
ok(res.every((x) => x.s === 201) && new Set(res.map((x) => x.j.pickup_request_id)).size === 30, 'G4 30 khách tạo song song → 30 id khác nhau');
// G5: ghi chú song song
const callType = (await admin.post('/admin/employee-types', { name: `tc_goi_biên ${sfx}`, requires_license: false, is_active: true, note: null, permissions: ['transship_pickup', 'sell_ticket'], grantable_permissions: [] })).j;
const ce = (await admin.post('/admin/employees', emp({ employee_type_id: callType.id, full_name: `Tổng đài ${sfx}`, license: null, license_expiry: null }))).j;
await admin.post('/admin/users', { employee_id: ce.id, username: `td${sfx}`, password: 'Pass12345' });
const call = new Client();
await call.post('/auth/login', { username: `td${sfx}`, password: 'Pass12345' });
await call.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
await call.post('/auth/login', { username: `td${sfx}`, password: 'Pass54321' });
const cp = (await call.post('/transship/pickups', pk())).j.pickup_request_id;
res = await Promise.all(Array.from({ length: 6 }, (_, i) => call.patch('/transship/legs/office-note', { ...tgtP(cp), office_note: `Ghi chú song song ${i}` })));
const nn = (await admin.get('/transship/notices')).j.filter((n) => n.row_key === `P:${cp}`).length;
ok(res.every((x) => [200, 409].includes(x.s)) && nn === res.filter((x) => x.s === 200).length && nn >= 1, 'G5 6 ghi chú song song → mỗi lần ghi thành công sinh đúng 1 thông báo, không 500', { nn, codes: res.map((x) => x.s) });

// =====================================================================================================================
section('H. LỖI HỆ THỐNG: mất kết nối DB, rồi hồi phục');
psql(`ALTER DATABASE ${DB} CONNECTION LIMIT 0`, 'postgres');
psql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${DB}' AND pid <> pg_backend_pid()`, 'postgres');
const downAt = performance.now();
const dr = await admin.get('/transship/rows?date=all');
const downMs = performance.now() - downAt;
ok(dr.s === 500 && dr.j?.error?.code === 'INTERNAL_ERROR' && !/prisma|node_modules|at .*\.ts|password/i.test(dr.text), 'H1 mất DB: đọc → 500 INTERNAL_ERROR, thông báo tiếng Việt, KHÔNG lộ stack / chi tiết nội bộ', dr.text.slice(0, 200));
const dw = await admin.post('/transship/pickups', pk());
ok(dw.s === 500 && dw.j?.error?.code === 'INTERNAL_ERROR', 'H2 mất DB: ghi → 500 gọn');
ok(downMs < 15_000, `H3 mất DB: báo lỗi trong ${downMs.toFixed(0)}ms (< 15s, không treo)`, downMs);
psql(`ALTER DATABASE ${DB} CONNECTION LIMIT -1`, 'postgres');
let back = false; const tBack = performance.now();
for (let i = 0; i < 60 && !back; i++) { back = (await admin.get('/transship/options')).s === 200; if (!back) await sleep(500); }
const backMs = performance.now() - tBack;
console.log(`   thời gian API tự hồi phục sau khi DB trở lại: ${backMs.toFixed(0)}ms`);
ok(back && backMs < 30_000, `H4 DB hồi phục: API tự dùng lại được sau ${backMs.toFixed(0)}ms (< 30s, không cần khởi động lại)`);
let flushed = 0; for (let round = 0; round < 3; round++) flushed += (await Promise.all(Array.from({ length: 40 }, () => admin.get('/transship/options')))).filter((x) => x.s !== 200).length; // song song để chạm hết kết nối cũ trong pool
console.log(`   số request lỗi 500 do kết nối cũ trong pool sau khi DB trở lại (tự hết): ${flushed}`);
await sleep(1000);
timings.length = 0; // bỏ các request trong giai đoạn mất DB khỏi thống kê thời gian
ok((await admin.post('/transship/pickups', pk())).s === 201, 'H5 sau hồi phục ghi lại bình thường');

// =====================================================================================================================
section('I. HIỆU NĂNG với dữ liệu lớn');
// 200 vé hold Trung chuyển trên 8 phơi (song song giữa các phơi) + 3000 khách chờ + 1500 chặng + 300 thông báo bằng SQL
const perfTrips = await Promise.all(Array.from({ length: 8 }, (_, i) => mkTrip(`p${i}`)));
t0 = performance.now();
await Promise.all(perfTrips.map(async (t) => { const seats = await freeSeats(t, 25); for (const s of seats) await book(t, [s]); }));
console.log(`   tạo 200 vé hold (8 luồng song song): ${(performance.now() - t0).toFixed(0)}ms`);
psql(`
DELETE FROM shuttle_notices WHERE note_snapshot = 'Thông báo tải';
DELETE FROM shuttle_assignments WHERE pickup_request_id IN (SELECT pickup_request_id FROM pickup_requests WHERE customer_name LIKE 'Khách tải %');
DELETE FROM pickup_requests WHERE customer_name LIKE 'Khách tải %';
INSERT INTO pickup_requests (customer_name, phone, ticket_count, from_station_id, to_station_id, pickup_address, station_id, created_by, pickup_date)
SELECT 'Khách tải ' || g, '09' || lpad((10000000 + g)::text, 8, '0'), 1, ${stFrom.id}, ${stTo.id}, 'Địa chỉ ' || g, ${stFrom.id}, (SELECT user_id FROM users WHERE username = 'admin'), current_date + (g % 3) FROM generate_series(1, 3000) g;
INSERT INTO shuttle_assignments (pickup_request_id, leg, driver_id, status, started_at, updated_by)
SELECT pickup_request_id, 'pickup', ${D1.id}, 'enroute', now(), (SELECT user_id FROM users WHERE username = 'admin') FROM pickup_requests WHERE customer_name LIKE 'Khách tải %' AND pickup_request_id % 2 = 0;
INSERT INTO shuttle_notices (pickup_request_id, leg, phone, note_snapshot, station_id, created_by)
SELECT pickup_request_id, 'pickup', phone, 'Thông báo tải', ${stFrom.id}, (SELECT user_id FROM users WHERE username = 'an.tongdai') FROM pickup_requests WHERE customer_name LIKE 'Khách tải %' AND pickup_request_id % 10 = 0;`);
const bench = async (label, fn, n = 15) => {
  const ms = [];
  for (let i = 0; i < n; i++) { const a = performance.now(); const x = await fn(); ms.push(performance.now() - a); if (![200, 201].includes(x.s)) { ok(false, `${label} trả ${x.s}`); break; } }
  console.log(`   ${label.padEnd(44)} p50 ${pct(ms, 50).toFixed(0).padStart(5)}ms   p95 ${pct(ms, 95).toFixed(0).padStart(5)}ms   max ${Math.max(...ms).toFixed(0).padStart(5)}ms`);
  ok(pct(ms, 95) < 3000, `${label}: p95 < 3s`, pct(ms, 95));
  return ms;
};
const total = (await rows()).length;
console.log(`   rows không lọc ngày trả ${total} dòng`);
await bench('GET rows (tất cả ngày, ~3000+ dòng)', () => admin.get('/transship/rows?date=all'));
await bench('GET rows?date=hôm nay', () => admin.get(`/transship/rows?date=${day(0)}`));
await bench('GET rows?date=ngày không có dữ liệu', () => admin.get('/transship/rows?date=2031-01-01'));
await bench('GET options', () => admin.get('/transship/options'));
await bench('GET print-banner', () => admin.get('/transship/print-banner'));
await bench('GET notices (≥300 thông báo)', () => admin.get('/transship/notices'));
await bench('GET booking seat-map (phơi 25 vé Trung chuyển)', () => admin.get(`/booking/trips/${perfTrips[0].id}/seat-map`));
await bench('POST pickups (ghi 1 khách)', () => admin.post('/transship/pickups', pk()), 20);
const pAll = (await rows()).filter((x) => x.pickup_request_id && !x.ticket_id).slice(0, 20);
let k = 0;
await bench('POST legs/update (1 dòng)', () => legs([tgtP(pAll[k++ % pAll.length].pickup_request_id)], k % 2 ? D1 : D2), 20);
const conc = performance.now();
const burstFrom = timings.length;
const cr = await Promise.all(Array.from({ length: 30 }, () => admin.get('/transship/rows?date=all')));
timings.length = burstFrom; // cú nổ 30 request song song chạy nối tiếp trên một tiến trình Node (30 × ~0,6s): chỉ kiểm tổng thời gian ở dòng dưới, không tính vào ngưỡng 6s / request
console.log(`   30 request rows song song (3000+ dòng): tổng ${(performance.now() - conc).toFixed(0)}ms`);
ok(cr.every((x) => x.s === 200), '30 request rows song song đều 200');
ok(performance.now() - conc < 60_000, '30 request rows song song xong < 60s');

// ---------- tổng kết thời gian theo endpoint ----------
section('THỜI GIAN XỬ LÝ THEO ENDPOINT (toàn bộ request của lần chạy)');
const by = new Map();
for (const t of timings) by.set(t.k, [...(by.get(t.k) ?? []), t.ms]);
for (const [k, v] of [...by].sort((a, b) => pct(b[1], 95) - pct(a[1], 95)).slice(0, 18)) console.log(`   ${k.padEnd(48)} n=${String(v.length).padStart(4)}  p50 ${pct(v, 50).toFixed(0).padStart(5)}ms  p95 ${pct(v, 95).toFixed(0).padStart(5)}ms  max ${Math.max(...v).toFixed(0).padStart(5)}ms`);
const slow = timings.filter((t) => t.ms > 6000); // burst 30 request song song tải toàn bộ ~3.4k dòng: mỗi cái ~3s do một tiến trình Node
ok(slow.length === 0, `không request nào > 6s (đã bỏ giai đoạn mất DB): ${slow.length}`, slow.slice(0, 3));
console.log(`\ntransship-edge-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
