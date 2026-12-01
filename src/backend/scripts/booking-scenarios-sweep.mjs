// Kịch bản "tấn công" cho Đặt vé: đua ghế (nhiều request song song), toàn vẹn tiền, máy trạng thái vé, quyền, dữ liệu rác, hủy / đặt lại / chuyển ghế, tìm kiếm.
// Cần backend đang chạy trên DB TEST (SINGLE_DEVICE_LOGIN=off) + DB đã seed. Chạy:
//   API=http://localhost:8091/api TESTDB=huenghia_test npm run test:booking-scenarios
// Mỗi lần chạy tạo vài phơi ở ngày xa + vài tài khoản; cuối cùng hủy vé, hủy phơi. Cuối cùng kiểm các BẤT BIẾN trực tiếp trong DB (psql).
import { execSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8091/api';
const DB = process.env.TESTDB ?? 'huenghia_test';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : '')); };
const psql = (sql) => execSync(`docker exec -i huenghia-db-1 psql -U huenghia -d ${DB} -tA`, { input: sql, encoding: 'utf8' }).trim();

class Client {
  cookie = '';
  async call(method, path, body) {
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const text = await res.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
  put = (p, b) => this.call('PUT', p, b);
  del = (p, b) => this.call('DELETE', p, b);
}
const code = (r) => r.j?.error?.code;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);
let phoneN = 0;
const phone = () => `09${sfx}${String(++phoneN).padStart(2, '0')}`.slice(0, 10);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// Các kịch bản quyền (mục 5) chỉ đúng khi cờ kiểm quyền BẬT (migration mặc định 'false'): tự bật, trả lại giá trị cũ khi thoát (kể cả lỗi / process.exit).
const ENFORCE = 'ticket_permission_enforced';
const oldEnforce = psql(`SELECT value FROM app_settings WHERE key = '${ENFORCE}'`);
psql(`UPDATE app_settings SET value = 'true' WHERE key = '${ENFORCE}'`);
process.on('exit', () => { try { if (oldEnforce) psql(`UPDATE app_settings SET value = '${oldEnforce}' WHERE key = '${ENFORCE}'`); } catch { /* DB không với tới: bỏ qua */ } });

const [dirs, routes, stations, types, vehicles] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const veh = vehicles.find((v) => v.is_active && v.vehicle_type_id === type?.id);
if (!(dir && route && stFrom && stTo && type && veh)) { console.log('thiếu dữ liệu tham chiếu'); process.exit(1); }

const trips = [];
const mkTrip = async (tag, time = '06:00') => {
  const x = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: time, vehicle_type_id: type.id, name: `KB ${tag} ${sfx}`, note: null, pickup_station_ids: [], depart_date: day(400 + Math.floor(Math.random() * 600)), vehicle_id: veh.id, driver_id: null, helper_id: null });
  ok(x.s === 201, `tạo phơi ${tag}`, x);
  trips.push(x.j);
  return x.j;
};
const info = (o = {}) => ({ customer_name: `Khách ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, ...o });
const form = (o = {}) => ({ ...info(), unit_price: 250000, is_double_seat: false, zero_price_reason: null, ...o });
const bookB = (c, trip, seats, o = {}, deposit = null) => c.post('/booking/tickets', { trip_id: trip.id, seat_codes: seats, ...form(o), deposit, rebook: false });
const sellB = (c, trip, seats, o = {}, pm = 'Tiền mặt') => c.post('/booking/tickets/sell', { trip_id: trip.id, seat_codes: seats, ...form(o), payment_method: pm, rebook: false });
const map = async (t, c = admin) => (await c.get(`/booking/trips/${t.id}/seat-map`)).j;
const seatsOf = async (t, n) => (await map(t)).seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra' && s.floor_type !== 'sub' && !s.ticket_id).slice(0, n).map((s) => s.seat_code);
const seatRow = (m, c) => m.seats.find((s) => s.seat_code === c);
const net = (id) => Number(psql(`SELECT COALESCE(sum(CASE WHEN kind IN ('deposit','payment','transfer_in') THEN amount ELSE -amount END),0) FROM ticket_payments WHERE ticket_id = ${id}`));
const cancel = (c, trip, seats, o = {}) => c.post(`/booking/trips/${trip.id}/cancel-seats`, { seat_codes: seats, reason: 'kịch bản', ...o });

// ---------- tài khoản nhiều mức quyền ----------
const mkUser = async (tag, perms) => {
  const et = (await admin.post('/admin/employee-types', { name: `kb_${tag} ${sfx}`, requires_license: false, is_active: true, note: null, permissions: perms, grantable_permissions: [] })).j;
  const e = (await admin.post('/admin/employees', { employee_type_id: et.id, full_name: `KB ${tag} ${sfx}`, phone_number: '0909000000', status_code: 'working', hired_date: '2026-01-01', station_ids: [stFrom.id], primary_station_id: stFrom.id, region_keys: [] })).j;
  const username = `kb${tag}${sfx}`;
  await admin.post('/admin/users', { employee_id: e.id, username, password: 'Pass12345' });
  const c = new Client();
  const l = await c.post('/auth/login', { username, password: 'Pass12345' });
  ok(l.s === 200, `${username} đăng nhập`, l);
  await c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
  return c;
};
const uBook = await mkUser('book', ['book_ticket', 'view_tickets']);
const uSell = await mkUser('sell', ['sell_ticket', 'view_tickets']);
const uBoth = await mkUser('both', ['book_ticket', 'sell_ticket', 'view_tickets', 'change_price']);
const uView = await mkUser('view', ['view_tickets']);
const uNone = await mkUser('none', ['view_customers']);
const uCancel = await mkUser('cancel', ['sell_ticket', 'book_ticket', 'view_tickets', 'cancel_sold_ticket']);
const uOther = await mkUser('other', ['book_ticket', 'view_tickets']);

// =====================================================================
// 1. ĐUA GHẾ
// =====================================================================
const TR = await mkTrip('đua');
let s = await seatsOf(TR, 12);
let rs = await Promise.all(Array.from({ length: 10 }, () => bookB(admin, TR, [s[0]])));
ok(rs.filter((x) => x.s === 201).length === 1, '10 request đặt CÙNG 1 ghế song song → đúng 1 thành công', rs.map((x) => x.s));
ok(rs.filter((x) => x.s !== 201).every((x) => x.s === 409 && ['SEAT_TAKEN', 'SEAT_HELD'].includes(code(x))), 'các request thua → 409 SEAT_TAKEN / SEAT_HELD (không 500)', rs.map((x) => [x.s, code(x)]));
ok(Number(psql(`SELECT count(*) FROM trip_seats WHERE trip_id = ${TR.id} AND seat_code = '${s[0]}' AND ticket_id IS NOT NULL`)) === 1, 'DB: ghế chỉ thuộc đúng 1 vé');

rs = await Promise.all([bookB(admin, TR, [s[1]]), sellB(admin, TR, [s[1]]), bookB(admin, TR, [s[1]]), sellB(admin, TR, [s[1]])]);
ok(rs.filter((x) => x.s === 201).length === 1, 'đặt + bán CÙNG ghế song song → đúng 1 thắng', rs.map((x) => [x.s, code(x)]));

rs = await Promise.all([bookB(admin, TR, [s[2], s[3]]), bookB(admin, TR, [s[3], s[4]])]);
ok(rs.filter((x) => x.s === 201).length === 1, 'hai nhóm ghế chồng nhau 1 ghế → đúng 1 nhóm thắng (không bán nửa nhóm)', rs.map((x) => [x.s, code(x)]));
const mm = await map(TR);
ok(!(seatRow(mm, s[2]).ticket_id && seatRow(mm, s[4]).ticket_id), 'nhóm thua không để lại ghế lẻ', [seatRow(mm, s[2]).ticket_id, seatRow(mm, s[4]).ticket_id]);

// giữ ghế vs đặt
const HA = uBoth, HB = uOther;
r = await HA.post(`/booking/trips/${TR.id}/holds`, { seat_codes: [s[5]] });
ok(r.s === 200, 'A giữ ghế', r);
r = await bookB(HB, TR, [s[5]]);
ok(r.s === 409 && code(r) === 'SEAT_HELD', 'B đặt ghế A đang giữ → 409 SEAT_HELD', r);
r = await HB.post(`/booking/trips/${TR.id}/holds`, { seat_codes: [s[5]] });
ok(r.s === 409, 'B giữ ghế A đang giữ → 409', r);
r = await HB.del(`/booking/trips/${TR.id}/holds`, { seat_codes: [s[5]] });
r = await bookB(HB, TR, [s[5]]);
ok(r.s === 409, 'B nhả ghế của A (không được) rồi đặt → vẫn 409', r);
r = await bookB(HA, TR, [s[5]]);
ok(r.s === 201, 'A đặt chính ghế mình đang giữ → 201', r);
ok(Number(psql(`SELECT count(*) FROM seat_holds WHERE trip_id = ${TR.id} AND seat_code = '${s[5]}'`)) === 0, 'đặt xong thì giữ ghế tạm được dọn');
await HA.post(`/booking/trips/${TR.id}/holds`, { seat_codes: [s[6]] });
psql(`UPDATE seat_holds SET expires_at = now() - interval '1 minute' WHERE trip_id = ${TR.id} AND seat_code = '${s[6]}'`);
r = await bookB(HB, TR, [s[6]]);
ok(r.s === 201, 'giữ ghế HẾT HẠN → người khác đặt được', r);
r = await HA.post(`/booking/trips/${TR.id}/holds`, { seat_codes: [s[5]] });
ok(r.s === 409, 'giữ ghế đã có vé → 409', r);
r = await HA.post(`/booking/trips/${TR.id}/holds`, { seat_codes: [s[7], s[7]] });
ok([200, 422].includes(r.s), 'giữ ghế trùng mã trong cùng request không gây 500', r);

// hủy song song
const c1 = await bookB(admin, TR, [s[8]]);
rs = await Promise.all([cancel(admin, TR, [s[8]]), cancel(admin, TR, [s[8]]), cancel(admin, TR, [s[8]])]);
ok(rs.filter((x) => x.s === 200).length === 1 && rs.filter((x) => x.s !== 200).every((x) => x.s < 500), 'hủy CÙNG ghế 3 lần song song → đúng 1 thành công, không 500', rs.map((x) => [x.s, code(x)]));
ok(Number(psql(`SELECT count(*) FROM seat_cancellations WHERE ticket_id = ${c1.j.ticket_id}`)) === 1, 'DB: chỉ 1 dòng seat_cancellations');

// đặt lại song song
const cl = (await admin.get(`/booking/trips/${TR.id}/seat-map`)).j.cancellations.find((x) => x.seat_code === s[8]);
rs = await Promise.all([admin.post(`/booking/cancellations/${cl.cancellation_id}/restore`, { to_trip_id: TR.id, to_seat_code: s[8] }), admin.post(`/booking/cancellations/${cl.cancellation_id}/restore`, { to_trip_id: TR.id, to_seat_code: s[9] })]);
ok(rs.filter((x) => x.s === 201).length === 1, 'đặt lại CÙNG dòng hủy 2 lần song song → đúng 1 vé mới', rs.map((x) => [x.s, code(x)]));

// bán song song cùng vé hold
const hv = await bookB(admin, TR, [s[10]], {}, { amount: 50000, method: 'Tiền mặt' });
rs = await Promise.all([admin.post(`/booking/tickets/${hv.j.ticket_id}/sell`, { payment_method: 'Tiền mặt' }), admin.post(`/booking/tickets/${hv.j.ticket_id}/sell`, { payment_method: 'Chuyển khoản' })]);
ok(rs.filter((x) => x.s === 200).length === 1, 'bán CÙNG vé hold 2 lần song song → đúng 1 thành công', rs.map((x) => [x.s, code(x)]));
ok(net(hv.j.ticket_id) === 250000, 'DB: vé bán song song thu đúng 250.000 (không thu hai lần)', net(hv.j.ticket_id));

// chuyển song song
const t2 = await mkTrip('đua-chuyển');
const s2 = await seatsOf(t2, 6);
await bookB(admin, TR, [s[11]]);
rs = await Promise.all([admin.post(`/booking/trips/${TR.id}/transfer`, { seat_codes: [s[11]], to_trip_id: t2.id, to_seat_codes: [s2[0]] }), admin.post(`/booking/trips/${TR.id}/transfer`, { seat_codes: [s[11]], to_trip_id: t2.id, to_seat_codes: [s2[1]] })]);
ok(rs.filter((x) => x.s === 200).length === 1 && rs.every((x) => x.s < 500), 'chuyển CÙNG vé sang 2 ghế khác nhau song song → đúng 1 thành công', rs.map((x) => [x.s, code(x)]));
const m2 = await map(t2);
ok(m2.seats.filter((x) => x.ticket_id).length === 1, 'phơi đích chỉ nhận 1 vé', m2.seats.filter((x) => x.ticket_id).length);
rs = await Promise.all([bookB(admin, t2, [s2[3]]), admin.post(`/booking/trips/${TR.id}/transfer`, { seat_codes: [s[0]], to_trip_id: t2.id, to_seat_codes: [s2[3]] })]);
ok(rs.filter((x) => x.s === 200 || x.s === 201).length === 1, 'đặt ghế X trong lúc có người chuyển vào ghế X → đúng 1 thắng', rs.map((x) => [x.s, code(x)]));

// bán vs hủy song song cùng 1 vé đặt: kết cục phải nhất quán (hoặc đã bán, hoặc đã hủy — không lai)
const t3 = await mkTrip('đua-bán-hủy');
const s3 = await seatsOf(t3, 6);
for (let i = 0; i < 3; i++) {
  const v = (await bookB(admin, t3, [s3[i]], {}, { amount: 50000, method: 'Tiền mặt' })).j;
  rs = await Promise.all([admin.post(`/booking/tickets/${v.ticket_id}/sell`, { payment_method: 'Tiền mặt' }), cancel(admin, t3, [s3[i]])]);
  const st = psql(`SELECT status FROM tickets WHERE id = ${v.ticket_id}`);
  const seatLeft = Number(psql(`SELECT count(*) FROM trip_seats WHERE ticket_id = ${v.ticket_id}`));
  ok(rs.every((x) => x.s < 500) && ((st === 'cancelled' && seatLeft === 0) || (st === 'sold' && seatLeft === 1 && net(v.ticket_id) === 250000)), `đua ${i + 1}: bán vs hủy cùng vé → kết cục nhất quán (${st})`, { rs: rs.map((x) => [x.s, code(x)]), st, seatLeft, net: net(v.ticket_id) });
}
// sửa cọc vs bán song song: không bao giờ thu quá giá vé
for (let i = 3; i < 5; i++) {
  const v = (await bookB(admin, t3, [s3[i]], {}, { amount: 50000, method: 'Tiền mặt' })).j;
  rs = await Promise.all([admin.post(`/booking/tickets/${v.ticket_id}/sell`, { payment_method: 'Tiền mặt' }), admin.patch(`/booking/tickets/${v.ticket_id}`, { ...form({ phone: phone() }), deposit_amount: 200000, deposit_method: 'Tiền mặt' })]);
  const n = net(v.ticket_id);
  ok(rs.every((x) => x.s < 500) && n <= 250000, `đua ${i - 2}: sửa cọc vs bán cùng vé → không thu quá giá vé (net ${n})`, { rs: rs.map((x) => [x.s, code(x)]), n });
}

// =====================================================================
// 2. TIỀN
// =====================================================================
const TM = await mkTrip('tiền');
const sm = await seatsOf(TM, 14);
r = await sellB(admin, TM, [sm[0]]);
ok(r.s === 201 && net(r.j.ticket_id) === 250000, 'bán thẳng 1 ghế: thu đúng 250.000', [r.s, r.j && net(r.j.ticket_id)]);
const sold1 = r.j;
r = await sellB(admin, TM, [sm[1], sm[2], sm[3]]);
ok(r.s === 201, 'bán thẳng 3 ghế', r);
const m3 = await map(TM);
const sum3 = [sm[1], sm[2], sm[3]].reduce((a, c) => a + net(seatRow(m3, c).ticket_id), 0);
ok(sum3 === 750000, 'bán 3 ghế: tổng tiền thu = 750.000', sum3);
r = await bookB(admin, TM, [sm[4]], {}, { amount: 100000, method: 'Tiền mặt' });
const hold1 = r.j;
ok(r.s === 201 && net(hold1.ticket_id) === 100000, 'đặt + cọc 100.000', r);
r = await admin.post(`/booking/tickets/${hold1.ticket_id}/sell`, { payment_method: 'Chuyển khoản' });
ok(r.s === 200 && net(hold1.ticket_id) === 250000, 'bán vé có cọc: thu thêm đúng phần còn lại → tổng 250.000', [r.s, net(hold1.ticket_id)]);
r = await bookB(admin, TM, [sm[5]], {}, { amount: 250000, method: 'Tiền mặt' });
ok(r.s === 201 || r.s === 422, 'cọc đúng bằng giá vé: không gây 500', r);
r = await bookB(admin, TM, [sm[6]], {}, { amount: 250001, method: 'Tiền mặt' });
ok(r.s === 422, 'cọc vượt giá vé → 422', r);
r = await bookB(admin, TM, [sm[6]], {}, { amount: 0, method: 'Tiền mặt' });
ok(r.s === 422, 'cọc 0 → 422', r);
r = await bookB(admin, TM, [sm[6]], {}, { amount: -5, method: 'Tiền mặt' });
ok(r.s === 422, 'cọc âm → 422', r);
r = await bookB(admin, TM, [sm[6]], {}, { amount: 1000.5, method: 'Tiền mặt' });
ok(r.s === 422, 'cọc số lẻ → 422', r);
r = await bookB(admin, TM, [sm[6]], {}, { amount: '1000', method: 'Tiền mặt' });
ok(r.s === 422, 'cọc là chuỗi → 422', r);
for (const [p, m] of [[250500, 'giá không bội số 1.000đ'], [-1000, 'giá âm'], [1.5, 'giá số lẻ'], [100_000_001, 'giá vượt trần 100 triệu'], ['250000', 'giá là chuỗi'], [null, 'giá null'], [1e21, 'giá 1e21']]) {
  r = await bookB(admin, TM, [sm[6]], { unit_price: p });
  ok(r.s === 422, `${m} → 422`, r);
}
r = await bookB(admin, TM, [sm[6]], { unit_price: 100_000_000 });
ok(r.s === 201, 'giá đúng trần 100.000.000 → 201', r);
r = await sellB(admin, TM, [sm[7]], { unit_price: 0, zero_price_reason: 'Vé mời' });
ok(r.s === 201 && net(r.j.ticket_id) === 0, 'bán 0đ có lý do: thu 0', r);
r = await sellB(admin, TM, [sm[8]], { unit_price: 0, zero_price_reason: '   ' });
ok(r.s === 422, 'bán 0đ lý do toàn khoảng trắng → 422', r);

r = await bookB(admin, TM, [sm[9]], {}, { amount: 80000, method: 'Tiền mặt' });
const hc = r.j;
r = await cancel(admin, TM, [sm[9]], { refund: { amount: 80001, method: 'Tiền mặt' } });
ok(r.s === 422, 'hoàn nhiều hơn đã thu → 422', r);
r = await cancel(admin, TM, [sm[9]], { refund: { amount: 80000, method: 'Vàng' } });
ok(r.s === 422, 'phương thức hoàn lạ → 422', r);
r = await cancel(admin, TM, [sm[9]], { reason: '' });
ok(r.s === 422, 'hủy thiếu lý do → 422', r);
r = await cancel(admin, TM, [sm[9]], { refund: { amount: 80000, method: 'Tiền mặt' } });
ok(r.s === 200 && net(hc.ticket_id) === 0, 'hủy vé cọc 80.000 hoàn đủ → net = 0', [r.s, net(hc.ticket_id)]);
r = await cancel(admin, TM, [sm[9]]);
ok(r.s >= 400 && r.s < 500, 'hủy lại vé đã hủy → 4xx', r);
r = await cancel(admin, TM, [sm[0]], { refund: { amount: 250001, method: 'Tiền mặt' } });
ok(r.s === 422, 'hủy vé bán, hoàn vượt đã thu → 422', r);
r = await cancel(admin, TM, [sm[0]], { refund: { amount: 100000, method: 'Chuyển khoản' } });
ok(r.s === 200 && net(sold1.ticket_id) === 150000, 'hủy vé bán hoàn một phần 100.000 → net = 150.000', [r.s, net(sold1.ticket_id)]);

r = await bookB(admin, TM, [sm[10], sm[11]], {}, { amount: 100000, method: 'Tiền mặt' });
ok(r.s === 201, 'đặt nhóm 2 ghế + cọc 100.000', r);
const gm = await map(TM);
const gIds = [seatRow(gm, sm[10]).ticket_id, seatRow(gm, sm[11]).ticket_id];
const before = gIds.reduce((a, i) => a + net(i), 0);
r = await cancel(admin, TM, [sm[10]]);
ok(r.s === 200, 'hủy 1 ghế trong nhóm có cọc', r);
const afterNet = gIds.reduce((a, i) => a + net(i), 0);
ok(before === 100000 && afterNet === 100000, 'hủy 1 ghế của nhóm: tiền cọc KHÔNG biến mất (tổng giữ 100.000 trên các vé còn lại)', { before, afterNet });

r = await bookB(admin, TM, [sm[12]], {}, { amount: 100000, method: 'Tiền mặt' });
const ed = r.j;
const edPhone = info().phone;
const edit = (o = {}) => admin.patch(`/booking/tickets/${ed.ticket_id}`, { ...form({ phone: edPhone }), deposit_amount: 100000, deposit_method: 'Tiền mặt', ...o });
r = await edit({ deposit_amount: 250001 });
ok(r.s === 422, 'sửa cọc vượt giá vé → 422', r);
r = await edit({ unit_price: 200000, deposit_amount: 250000 });
ok(r.s === 422, 'giảm giá còn 200.000 mà cọc 250.000 → 422', r);
r = await edit({ unit_price: 300000, deposit_amount: 120000 });
ok(r.s === 200 && net(ed.ticket_id) === 120000, 'sửa giá 300.000 + cọc 120.000 → net = 120.000', [r.s, net(ed.ticket_id)]);
r = await edit({ deposit_amount: 0 });
ok(r.s === 200 && net(ed.ticket_id) === 0, 'sửa cọc về 0 → net = 0 (hoàn cọc)', [r.s, net(ed.ticket_id)]);
r = await edit({ deposit_amount: -1 });
ok(r.s === 422, 'sửa cọc âm → 422', r);
r = await admin.patch(`/booking/tickets/${sold1.ticket_id}`, { ...form(), deposit_amount: 0, deposit_method: 'Tiền mặt' });
ok(r.s >= 400 && r.s < 500, 'sửa vé ĐÃ BÁN/đã hủy bằng PATCH → 4xx', r);

// =====================================================================
// 3. MÁY TRẠNG THÁI
// =====================================================================
const TS = await mkTrip('trạng thái');
const ss = await seatsOf(TS, 10);
r = await sellB(admin, TS, [ss[0]]);
const sd = r.j;
r = await admin.post(`/booking/tickets/${sd.ticket_id}/sell`, { payment_method: 'Tiền mặt' });
ok(r.s >= 400 && r.s < 500, 'bán lại vé ĐÃ BÁN → 4xx (không thu tiền lần 2)', r);
ok(net(sd.ticket_id) === 250000, 'vé đã bán: sau bán lại vẫn 250.000', net(sd.ticket_id));
r = await bookB(admin, TS, [ss[1]]);
const hd = r.j;
await cancel(admin, TS, [ss[1]]);
r = await admin.post(`/booking/tickets/${hd.ticket_id}/sell`, { payment_method: 'Tiền mặt' });
ok(r.s >= 400 && r.s < 500, 'bán vé ĐÃ HỦY → 4xx', r);
r = await admin.post('/booking/tickets/999999999/sell', { payment_method: 'Tiền mặt' });
ok(r.s === 404, 'bán vé không tồn tại → 404', r);
r = await admin.post('/booking/cancellations/999999999/restore', { to_trip_id: TS.id, to_seat_code: ss[2] });
ok(r.s === 404, 'đặt lại dòng hủy không tồn tại → 404', r);
const cm = (await map(TS)).cancellations.find((x) => x.seat_code === ss[1]);
await bookB(admin, TS, [ss[2]]);
r = await admin.post(`/booking/cancellations/${cm.cancellation_id}/restore`, { to_trip_id: TS.id, to_seat_code: ss[2] });
ok(r.s === 409, 'đặt lại vào ghế ĐÃ CÓ NGƯỜI → 409', r);
r = await admin.post(`/booking/cancellations/${cm.cancellation_id}/restore`, { to_trip_id: TS.id, to_seat_code: 'ZZ99' });
ok(r.s === 422 || r.s === 404, 'đặt lại vào ghế không tồn tại → 4xx', r);
r = await admin.post(`/booking/cancellations/${cm.cancellation_id}/restore`, { to_trip_id: TS.id, to_seat_code: ss[3] });
ok(r.s === 201, 'đặt lại vào ghế trống → 201', r);
r = await admin.post(`/booking/cancellations/${cm.cancellation_id}/restore`, { to_trip_id: TS.id, to_seat_code: ss[4] });
ok(r.s === 409 && code(r) === 'ALREADY_RESTORED', 'đặt lại dòng đã đặt lại → 409 ALREADY_RESTORED', r);
const TX = await mkTrip('chuyển ghế', '09:00');
const sx = await seatsOf(TX, 6);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[3]], to_trip_id: TS.id, to_seat_codes: [ss[3]] });
ok(r.s >= 400 && r.s < 500, 'chuyển ghế về chính nó → 4xx', r);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[3]], to_trip_id: TX.id, to_seat_codes: [sx[0], sx[1]] });
ok(r.s === 422, 'chuyển 1 ghế sang 2 ghế đích (lệch số lượng) → 422', r);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[3]], to_trip_id: 999999999, to_seat_codes: [sx[0]] });
ok(r.s === 404, 'chuyển sang phơi không có → 404', r);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[3]], to_trip_id: TX.id, to_seat_codes: ['ZZ99'] });
ok(r.s >= 400 && r.s < 500, 'chuyển sang ghế không tồn tại → 4xx', r);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[9]], to_trip_id: TX.id, to_seat_codes: [sx[0]] });
ok(r.s >= 400 && r.s < 500, 'chuyển ghế TRỐNG (không có vé) → 4xx', r);
await bookB(admin, TX, [sx[2]]);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[3]], to_trip_id: TX.id, to_seat_codes: [sx[2]] });
ok(r.s === 409, 'chuyển vào ghế ĐÃ CÓ NGƯỜI → 409', r);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[0]], to_trip_id: TX.id, to_seat_codes: [sx[3]] });
ok(r.s === 200, 'chuyển vé ĐÃ BÁN sang phơi khác', r);
const soldTx = Number(psql(`SELECT COALESCE(sum(CASE WHEN kind IN ('deposit','payment','transfer_in') THEN amount ELSE -amount END),0) FROM ticket_payments WHERE ticket_id IN (SELECT id FROM tickets WHERE trip_id = ${TX.id} AND status='sold')`));
ok(soldTx === 250000, 'chuyển vé bán: tiền đi theo vé (tổng 250.000 còn nguyên ở phơi đích)', soldTx);
const TC = await mkTrip('hủy phơi', '10:00');
const sc = await seatsOf(TC, 2);
r = await admin.post(`/admin/trips/${TC.id}/cancel`, { cancel_reason_id: 4, cancel_note: 'kịch bản' });
ok(r.s === 200, 'hủy phơi trống có lý do → 200', r);
r = await bookB(admin, TC, [sc[0]]);
ok(r.s >= 400 && r.s < 500, 'đặt vé phơi ĐÃ HỦY → 4xx', r);
r = await sellB(admin, TC, [sc[0]]);
ok(r.s >= 400 && r.s < 500, 'bán vé phơi ĐÃ HỦY → 4xx', r);
r = await admin.post(`/booking/trips/${TC.id}/holds`, { seat_codes: [sc[0]] });
ok(r.s >= 400 && r.s < 500, 'giữ ghế phơi ĐÃ HỦY → 4xx', r);
r = await admin.post(`/booking/trips/${TS.id}/transfer`, { seat_codes: [ss[3]], to_trip_id: TC.id, to_seat_codes: [sc[0]] });
ok(r.s >= 400 && r.s < 500, 'chuyển vào phơi ĐÃ HỦY → 4xx', r);

// =====================================================================
// 4. DỮ LIỆU RÁC
// =====================================================================
const TF = await mkTrip('rác', '11:00');
const sf = await seatsOf(TF, 12);
const bad = async (m, o, seats = [sf[0]]) => { const x = await bookB(admin, TF, seats, o); ok(x.s === 422 || x.s === 400, `${m} → 4xx (không 500)`, x); return x; };
await bad('SĐT chữ', { phone: 'abcdefghij' });
await bad('SĐT 5 số', { phone: '12345' });
await bad('SĐT quá dài', { phone: '0'.repeat(40) });
await bad('SĐT phụ sai', { phone_extra: ['abc'] });
await bad('SĐT phụ 6 số (tối đa 5)', { phone_extra: Array.from({ length: 6 }, () => '0912345678') });
await bad('loại khách lạ', { guest_type: 'Vua' });
await bad('tên 201 ký tự', { customer_name: 'a'.repeat(201) });
await bad('ghi chú 1001 ký tự', { note: 'a'.repeat(1001) });
await bad('trạm đi id âm', { from_station_id: -1 });
await bad('trạm đi id không có', { from_station_id: 99999999 });
await bad('trạm đến id không có', { to_station_id: 99999999 });
await bad('trạm đi = trạm đến', { to_station_id: stFrom.id });
await bad('agent_id chuỗi', { agent_id: 'x' });
await bad('has_luggage chuỗi', { has_luggage: 'có' });
await bad('mảng ghế rỗng', {}, []);
await bad('ghế viết thường', {}, ['a1']);
await bad('mã ghế rất dài', {}, ['A'.repeat(500)]);
await bad('61 ghế', {}, Array.from({ length: 61 }, (_, i) => `A${i + 1}`));
r = await bookB(admin, TF, [sf[2]], { customer_name: "Nguyễn Văn 😀 ' OR 1=1; --" });
ok(r.s === 201, 'tên có emoji + ký tự SQL → lưu bình thường (không lỗi, không injection)', r);
r = await admin.get('/booking/search?q=' + encodeURIComponent("' OR 1=1; --"));
ok(r.s === 200, 'tìm kiếm chuỗi SQL không lỗi', r);
r = await bookB(admin, TF, [sf[3]], { customer_name: 'a\u0000b' });
ok(r.s >= 400 && r.s < 500, 'tên chứa ký tự NUL → 4xx (không 500)', r);
r = await bookB(admin, TF, [sf[4]], { phone: '+84 ' + info().phone.slice(1) });
ok(r.s === 201, 'SĐT dạng +84 → chấp nhận', r);
r = await bookB(admin, TF, [sf[5]], { phone: '84' + info().phone.slice(1) });
ok(r.s === 201 || r.s === 422, 'SĐT dạng 84xxxxxxxxx không gây 500', r);
const ph = info().phone;
r = await bookB(admin, TF, [sf[6]], { phone: ph.slice(0, 4) + ' ' + ph.slice(4, 7) + '.' + ph.slice(7) });
ok(r.s === 201 || r.s === 422, 'SĐT có khoảng trắng + dấu chấm không gây 500', r);
r = await admin.post('/booking/tickets', '{"trip_id":');
ok(r.s >= 400 && r.s < 500, 'JSON hỏng → 4xx', r);
r = await admin.post('/booking/tickets', '[]');
ok(r.s >= 400 && r.s < 500, 'body là mảng → 4xx', r);
r = await admin.post('/booking/tickets', 'null');
ok(r.s >= 400 && r.s < 500, 'body null → 4xx', r);
r = await admin.post('/booking/tickets', { trip_id: '12abc', seat_codes: ['A1'], ...form() });
ok(r.s >= 400 && r.s < 500, 'trip_id chuỗi → 4xx', r);
r = await admin.post('/booking/tickets', { trip_id: 9e15, seat_codes: ['A1'], ...form() });
ok(r.s >= 400 && r.s < 500, 'trip_id quá lớn → 4xx', r);
r = await admin.get('/booking/trips/abc/seat-map');
ok(r.s >= 400 && r.s < 500, 'GET seat-map id chữ → 4xx', r);
r = await admin.get('/booking/trips/-5/seat-map');
ok(r.s >= 400 && r.s < 500, 'GET seat-map id âm → 4xx', r);

// =====================================================================
// 5. QUYỀN
// =====================================================================
const TP = await mkTrip('quyền', '12:00');
const sp = await seatsOf(TP, 14);
r = await bookB(uBook, TP, [sp[0]]);
ok(r.s === 201, 'chỉ book_ticket: đặt được', r);
const pBook = r.j;
r = await sellB(uBook, TP, [sp[1]]);
ok(r.s === 403, 'chỉ book_ticket: bán thẳng → 403', r);
r = await uBook.post(`/booking/tickets/${pBook.ticket_id}/sell`, { payment_method: 'Tiền mặt' });
ok(r.s === 403, 'chỉ book_ticket: bán vé đã đặt → 403', r);
r = await bookB(uSell, TP, [sp[2]]);
ok(r.s === 201, 'chỉ sell_ticket: đặt được (sell bao gồm book)', r);
r = await sellB(uSell, TP, [sp[3]]);
ok(r.s === 201, 'chỉ sell_ticket: bán được', r);
r = await bookB(uView, TP, [sp[4]]);
ok(r.s === 403, 'chỉ view_tickets: đặt → 403', r);
r = await sellB(uView, TP, [sp[4]]);
ok(r.s === 403, 'chỉ view_tickets: bán → 403', r);
r = await uView.get(`/booking/trips/${TP.id}/seat-map`);
ok(r.s === 200, 'view_tickets: xem sơ đồ ghế được', r);
r = await uNone.get(`/booking/trips?date=${TP.depart_date}`);
ok(r.s === 200 || r.s === 403, 'không có quyền vé: xem danh sách phơi không gây 500', r);
r = await bookB(uNone, TP, [sp[5]]);
ok(r.s === 403, 'không có quyền đặt/bán: đặt → 403', r);
r = await uBook.post(`/booking/trips/${TP.id}/holds`, { seat_codes: [sp[6]] });
ok(r.s === 200, 'book_ticket: giữ ghế được', r);
r = await uView.post(`/booking/trips/${TP.id}/holds`, { seat_codes: [sp[7]] });
ok(r.s === 403, 'view_tickets: giữ ghế → 403', r);
r = await sellB(uSell, TP, [sp[8]], { unit_price: 0, zero_price_reason: 'x' });
ok(r.s === 403, 'không có change_price: bán 0đ → 403', r);
r = await bookB(uBoth, TP, [sp[8]], { unit_price: 1000 });
ok(r.s === 201, 'có change_price: giá tùy chọn → 201', r);
await sellB(admin, TP, [sp[9]]);
r = await cancel(uSell, TP, [sp[9]]);
ok(r.s === 403, 'sell_ticket không có cancel_sold_ticket: hủy vé đã bán → 403', r);
r = await cancel(uCancel, TP, [sp[9]]);
ok(r.s === 200, 'có cancel_sold_ticket: hủy vé đã bán → 200', r);
await bookB(admin, TP, [sp[10]]);
r = await cancel(uBook, TP, [sp[10]]);
ok(r.s === 200, 'book_ticket: hủy vé ĐÃ ĐẶT (chưa bán) được', r);
r = await cancel(uView, TP, [sp[0]]);
ok(r.s === 403, 'view_tickets: hủy → 403', r);
const cmP = (await map(TP)).cancellations.find((x) => x.seat_code === sp[9]);
r = await admin.post(`/booking/cancellations/${cmP.cancellation_id}/restore`, { to_trip_id: TP.id, to_seat_code: sp[11] });
ok(r.s === 201, 'admin đặt lại ghế hủy của vé đã bán', r);
r = await uOther.patch(`/booking/tickets/${pBook.ticket_id}`, { ...form(), deposit_amount: 0, deposit_method: 'Tiền mặt' });
ok([200, 403].includes(r.s), 'người khác sửa vé không gây 500', r);
r = await admin.patch('/admin/ticket-settings', { permission_enforced: false });
ok(r.s === 200, 'tắt cờ kiểm quyền', r);
r = await bookB(uView, TP, [sp[12]]);
ok(r.s === 201, 'cờ kiểm quyền TẮT: view_tickets đặt được', r);
await sellB(admin, TP, [sp[13]]);
r = await cancel(uSell, TP, [sp[13]]);
ok(r.s === 403, 'cờ kiểm quyền TẮT: hủy vé đã bán VẪN cần cancel_sold_ticket', r);
r = await admin.patch('/admin/ticket-settings', { permission_enforced: true });
ok(r.s === 200, 'bật lại cờ kiểm quyền', r);


// ---------- hoàn tiền + Re-open (quyền cancel_sold_ticket / sell_ticket / edit_after_departure) ----------
const uOnlyCancel = await mkUser('oc', ['cancel_sold_ticket']);
const uCancelEdit = await mkUser('ce', ['cancel_sold_ticket', 'edit_after_departure']);
const uEditSell = await mkUser('es', ['edit_after_departure', 'sell_ticket']);
const driver = ((await admin.get('/admin/employees')).j ?? []).find((e) => e.license);
const TD = await mkTrip('re-open');
await admin.patch(`/admin/trips/${TD.id}/crew`, { vehicle_id: veh.id, driver_id: driver.id, helper_id: null }).catch(() => undefined);
const sd2 = await seatsOf(TD, 8);
const sellD = async (i) => (await sellB(admin, TD, [sd2[i]])).j;
const rf = { amount: 100000, method: 'Tiền mặt' };
let tdA = await sellD(0);
r = await cancel(uOnlyCancel, TD, [sd2[0]], { refund: rf });
ok(r.s === 403, 'chỉ cancel_sold_ticket: hủy vé đã bán KÈM HOÀN TIỀN → 403 (hoàn tiền cần sell_ticket)', r);
ok(net(tdA.ticket_id) === 250000, 'bị chặn thì tiền không đổi', net(tdA.ticket_id));
r = await cancel(uOnlyCancel, TD, [sd2[0]]);
ok(r.s === 200, 'chỉ cancel_sold_ticket: hủy vé đã bán KHÔNG hoàn tiền → 200', r);
tdA = await sellD(1);
r = await cancel(uCancel, TD, [sd2[1]], { refund: rf });
ok(r.s === 200 && net(tdA.ticket_id) === 150000, 'cancel_sold_ticket + sell_ticket: hủy + hoàn 100.000 → net 150.000', [r.s, net(tdA.ticket_id)]);
const sdR = await sellD(2);
const dep = await admin.post(`/closing/trips/${TD.id}/depart`, { advance_amount: 0 });
ok(dep.s === 200, 'admin khởi hành phơi', dep);
r = await cancel(admin, TD, [sd2[2]]);
ok(r.s === 409 && code(r) === 'TRIP_LOCKED', 'phơi đã khởi hành, chưa Re-open: admin cũng không hủy được → 409 TRIP_LOCKED', r);
r = await uEditSell.post(`/closing/trips/${TD.id}/reopen`, { reason: 'kiểm Re-open' });
ok(r.s === 200, 'edit_after_departure mở Re-open', r);
r = await cancel(uOnlyCancel, TD, [sd2[2]]);
ok(r.s === 403, 'Re-open: chỉ cancel_sold_ticket → 403 (cần edit_after_departure)', r);
r = await cancel(uCancel, TD, [sd2[2]]);
ok(r.s === 403, 'Re-open: cancel_sold_ticket + sell_ticket nhưng thiếu edit_after_departure → 403', r);
r = await cancel(uCancelEdit, TD, [sd2[2]], { refund: rf });
ok(r.s === 403, 'Re-open: cancel + edit nhưng hoàn tiền thiếu sell_ticket → 403', r);
r = await cancel(uCancelEdit, TD, [sd2[2]]);
ok(r.s === 200, 'Re-open: cancel_sold_ticket + edit_after_departure hủy không hoàn → 200', r);
const sdR2 = await sellD(3);
r = await cancel(admin, TD, [sd2[3]], { refund: rf });
ok(r.s === 200 && net(sdR2.ticket_id) === 150000, 'Re-open: admin hủy + hoàn 100.000 → net 150.000', [r.s, net(sdR2.ticket_id)]);
ok(Number(psql(`SELECT count(*) FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id WHERE t.trip_id = ${TD.id} AND p.kind = 'refund' AND p.reopen_event_id IS NOT NULL AND p.after_sale`)) === 1, 'hoàn tiền trong Re-open ghi gắn reopen_event_id + after_sale');
await admin.post(`/closing/trips/${TD.id}/reopen/close`, {});
r = await admin.patch('/admin/ticket-settings', { permission_enforced: false });
ok(r.s === 200, 'tắt cờ kiểm quyền', r);
await admin.post(`/closing/trips/${TD.id}/reopen`, { reason: 'lần 2' });
const sdF = await sellD(4);
r = await cancel(uOnlyCancel, TD, [sd2[4]]);
ok(r.s === 403, 'cờ kiểm quyền TẮT, Re-open: chỉ cancel_sold_ticket VẪN cần edit_after_departure → 403', r);
r = await cancel(uCancelEdit, TD, [sd2[4]]);
ok(r.s === 200, 'cờ TẮT, Re-open: cancel + edit → 200', r);
void sdF; void sdR;
r = await admin.patch('/admin/ticket-settings', { permission_enforced: true });
ok(r.s === 200, 'bật lại cờ kiểm quyền', r);
await admin.post(`/closing/trips/${TD.id}/reopen/close`, {});

// =====================================================================
// 6. TÌM KIẾM / LỊCH SỬ / DÒNG THỜI GIAN
// =====================================================================
const uniq = `Zq${sfx}`;
r = await bookB(admin, TF, [sf[7]], { customer_name: `${uniq} Trần Văn Ánh`, phone: '0911223344' });
const sv = r.j;
for (const [q, m] of [[uniq, 'tên'], ['0911223344', 'SĐT'], ['911223344', 'SĐT bỏ số 0'], [sv.ticket_no, 'mã vé'], [sv.ticket_no.toLowerCase(), 'mã vé chữ thường'], [`${uniq} tran van anh`, 'tên không dấu']]) {
  r = await admin.get('/booking/search?q=' + encodeURIComponent(q));
  ok(r.s === 200 && JSON.stringify(r.j).includes(sv.ticket_no), `tìm theo ${m} ra đúng vé`, { q, n: JSON.stringify(r.j).length });
}
for (const q of ['', 'a', '%', '_', '\\', 'x'.repeat(100)]) {
  r = await admin.get('/booking/search?q=' + encodeURIComponent(q));
  ok(r.s === 200 || r.s === 422, `tìm kiếm "${q.slice(0, 10)}" không 500`, r);
}
r = await admin.get('/booking/search?q=' + 'x'.repeat(101));
ok(r.s === 422 || r.s === 400, 'từ khóa 101 ký tự → 4xx', r);
r = await admin.get('/booking/history?page=0');
ok(r.s >= 200 && r.s < 500, 'history page=0 không 500', r);
r = await admin.get('/booking/history?page=-3&page_size=-1');
ok(r.s >= 200 && r.s < 500, 'history page âm không 500', r);
r = await admin.get('/booking/history?page_size=100000');
ok(r.s >= 200 && r.s < 500 && (!Array.isArray(r.j?.items) || r.j.items.length <= 500), 'history page_size khổng lồ bị chặn trần', { n: r.j?.items?.length });
r = await admin.get('/booking/history?date=2026-13-45');
ok(r.s === 422 || r.s === 200, 'history ngày sai không 500', r);
r = await admin.get('/booking/history/cancellations?kind=sold');
ok(r.s === 200, 'history/cancellations kind=sold', r);
r = await admin.get('/booking/history/cancellations?kind=lạ');
ok(r.s === 422, 'history/cancellations kind lạ → 422', r);
r = await admin.get(`/booking/tickets/${sd.ticket_id}/timeline`);
ok(r.s === 200 && Array.isArray(r.j) && r.j.length >= 2, 'timeline vé có ≥ 2 sự kiện (đặt/bán/chuyển...)', r.j?.length);
r = await admin.get('/booking/tickets/999999999/timeline');
ok(r.s === 404, 'timeline vé không có → 404', r);
r = await uOther.get(`/booking/history?q=${uniq}`);
ok(r.s === 200, 'người khác xem lịch sử không lỗi', r);

const ids = (await map(TF)).tickets.map((x) => x.ticket_id);
r = await admin.put(`/booking/trips/${TF.id}/pax-order`, { ticket_ids: ids.slice().reverse() });
ok(r.s === 204, 'lưu thứ tự hành khách', r);
r = await admin.put(`/booking/trips/${TF.id}/pax-order`, { ticket_ids: [999999999] });
ok(r.s >= 400 && r.s < 500, 'pax-order có vé không thuộc phơi → 4xx', r);
r = await admin.put(`/booking/trips/${TF.id}/pax-order`, { ticket_ids: ['a'] });
ok(r.s >= 400 && r.s < 500, 'pax-order id chuỗi → 4xx', r);
r = await admin.post(`/booking/trips/${TX.id}/reprints`, { seat_codes: [sx[3]], reason: '' });
ok(r.s === 422, 'in lại thiếu lý do → 422', r);
r = await admin.post(`/booking/trips/${TX.id}/reprints`, { seat_codes: [sx[3]], reason: 'in lại' });
ok(r.s === 204, 'in lại vé đã bán có lý do → 204', r);

r = await admin.post(`/booking/trips/${TF.id}/sub-seats`, {});
ok(r.s === 201 && /^S\d+$/.test(r.j.seat_code), 'thêm ghế phụ → mã S<n>', r);
const sub = r.j.seat_code;
r = await bookB(admin, TF, [sub], { unit_price: 280000 });
ok(r.s === 201, 'đặt ghế phụ', r);

// =====================================================================
// 7. BẤT BIẾN TRONG DB (trên mọi phơi kịch bản)
// =====================================================================
const ids2 = trips.map((t) => t.id).join(',');
const inv = (sql) => Number(psql(sql));
const NET = `COALESCE((SELECT sum(CASE WHEN kind IN ('deposit','payment','transfer_in') THEN amount ELSE -amount END) FROM ticket_payments p WHERE p.ticket_id = t.id),0)`;
ok(inv(`SELECT count(*) FROM trip_seats s JOIN tickets t ON t.id = s.ticket_id WHERE s.trip_id IN (${ids2}) AND t.status = 'cancelled'`) === 0, 'BẤT BIẾN: không ghế nào gắn với vé đã hủy');
ok(inv(`SELECT count(*) FROM tickets t WHERE t.trip_id IN (${ids2}) AND t.status IN ('hold','sold') AND NOT EXISTS (SELECT 1 FROM trip_seats s WHERE s.ticket_id = t.id)`) === 0, 'BẤT BIẾN: vé hold / sold nào cũng có ít nhất 1 ghế');
ok(inv(`SELECT count(*) FROM (SELECT trip_id, seat_code FROM trip_seats WHERE trip_id IN (${ids2}) AND ticket_id IS NOT NULL GROUP BY 1,2 HAVING count(*) > 1) x`) === 0, 'BẤT BIẾN: không ghế nào có 2 vé cùng lúc');
ok(inv(`SELECT count(*) FROM tickets t WHERE t.trip_id IN (${ids2}) AND t.status = 'sold' AND (SELECT count(*) FROM trip_seats s WHERE s.ticket_id = t.id) = 1 AND t.unit_price > 0 AND ${NET} > t.unit_price`) === 0, 'BẤT BIẾN: vé đã bán 1 ghế không bị thu nhiều hơn giá vé');
ok(inv(`SELECT count(*) FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id WHERE t.trip_id IN (${ids2}) AND p.amount <= 0`) === 0, 'BẤT BIẾN: mọi dòng tiền có số tiền > 0');
ok(inv(`SELECT count(*) FROM tickets t WHERE t.trip_id IN (${ids2}) AND t.status = 'cancelled' AND ${NET} < 0`) === 0, 'BẤT BIẾN: vé hủy không bị hoàn lố (net < 0)');
ok(inv(`SELECT count(*) FROM seat_cancellations c WHERE c.trip_id IN (${ids2}) AND c.prev_status NOT IN ('hold','sold')`) === 0, 'BẤT BIẾN: dòng hủy chỉ có prev_status hold / sold');
ok(inv(`SELECT count(*) FROM (SELECT ticket_no FROM tickets GROUP BY ticket_no HAVING count(*) > 1) x`) === 0, 'BẤT BIẾN: mã vé không trùng trong toàn hệ thống');

// ---------- dọn: hủy hết vé còn lại + hủy phơi ----------
for (const t of trips) {
  const m = await map(t);
  const live = [...new Set(m.seats.filter((x) => x.ticket_id).map((x) => x.seat_code))];
  if (live.length) await cancel(admin, t, live);
  await admin.post(`/admin/trips/${t.id}/cancel`, { cancel_reason_id: 4, cancel_note: 'dọn kịch bản' });
}
console.log(`\nbooking-scenarios-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
