// Quét API các mục BACKEND_TODO C15 / C16 / C17 / C18 / C19 + lọc lịch sử kết ca theo ngày (2026-11-20).
// Cần backend đang chạy trên DB TEST nhân bản + DB đã seed. Dùng: API=http://localhost:8081/api TESTDB=huenghia_t2_test node scripts/todo2-sweep.mjs
// Mỗi lần chạy tạo vài phơi ở ngày xa rồi hủy hết vé / phơi. C19 sửa trip_date bằng SQL (docker exec huenghia-db-1) vì API không cho tạo phơi quá khứ.
import { execSync } from 'node:child_process';
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : '')); };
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
const sfx = Date.now().toString().slice(-6);
const sf = (n) => `09${sfx}${n}`.slice(0, 10);
const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập');

const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
let plan = null;
for (const d of dirs.filter((x) => x.active && (x.via_region_ids ?? []).length)) {
  const route = routes.find((x) => x.direction_id === d.id && x.active);
  const st = (rg) => stations.find((s) => s.active && s.region_id === rg);
  const [a, m, c] = [st(d.from_region_id), st(d.via_region_ids[0]), st(d.to_region_id)];
  if (route && a && m && c) { plan = { d, route, a, m, c }; break; }
}
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
if (!plan || !type) { console.log('thiếu dữ liệu: cần hướng có tỉnh qua + 3 trạm'); process.exit(1); }
const { d, route, a: A, m: Bst, c: C } = plan;
const vehs = ((await admin.get('/admin/vehicles')).j ?? []).filter((v) => v.is_active && v.vehicle_type_id === type.id);
const date = new Date(Date.now() + (60 + Math.floor(Math.random() * 300)) * 86_400_000).toISOString().slice(0, 10);
const mkT = async (n, dt, time, pickups = []) => {
  const x = await admin.post('/admin/trips', { direction_id: d.id, route_id: route.id, from_station_id: A.id, to_station_id: C.id, depart_time: time, vehicle_type_id: type.id, vehicle_id: vehs[0]?.id ?? null, name: `T2 ${n} ${sfx}`, note: null, pickup_station_ids: pickups, depart_date: dt });
  ok(x.s === 201, `tạo phơi ${n}`, x);
  return x.j;
};
const T = await mkT('chính', date, '05:15', [Bst.id]);
const map = async () => (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
const form = (from, to, o = {}) => ({ trip_id: T.id, customer_name: `T2 ${sfx}`, phone: sf(1), phone_extra: [], guest_type: 'Khách trạm', from_station_id: from.id, to_station_id: to.id, first_stop: from.name, last_stop: to.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null, ...o });
const bookN = (seats, from, to, o = {}) => admin.post('/booking/tickets', { ...form(from, to), seat_codes: seats, deposit: null, rebook: false, ...o });
const sellN = (seats, from, to, o = {}) => admin.post('/booking/tickets/sell', { ...form(from, to), seat_codes: seats, payment_method: 'Tiền mặt', rebook: false, ...o });
let m = await map();
const seatsL = m.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra').map((s) => s.seat_code);

// --- C15: lên = lộ trình trừ trạm cuối, xuống = trừ trạm đầu; sai chiều → 422
ok(m.from_stations.map((x) => x.id).join() === [A.id, Bst.id].join() && m.to_stations.map((x) => x.id).join() === [Bst.id, C.id].join(), 'C15 seat-map: from_stations = lộ trình trừ trạm cuối, to_stations = trừ trạm đầu', { f: m.from_stations, t: m.to_stations });
r = await bookN([seatsL[0]], Bst, A); ok(r.s === 422, 'C15 đặt ngược chiều (B→A) → 422', r);
r = await sellN([seatsL[0]], C, Bst); ok(r.s === 422, 'C15 bán ngược chiều (C→B) → 422', r);
r = await bookN([seatsL[0]], Bst, Bst); ok(r.s === 422, 'trạm đi trùng trạm đến → 422', r);
r = await bookN([seatsL[0]], A, Bst); ok(r.s === 201, 'C15 A→B đúng chiều → 201', r);
const tAB = r.j.ticket_id;
r = await admin.patch(`/booking/tickets/${tAB}`, { ...form(Bst, A), deposit_amount: 0, deposit_method: 'Tiền mặt' }); ok(r.s === 422, 'C15 sửa vé thành ngược chiều → 422', r);
r = await admin.get(`/booking/trips?date=${date}`); const trow = r.j.find((x) => x.id === T.id);
ok(Array.isArray(trow?.route_station_ids) && trow.route_station_ids.join() === [A.id, Bst.id, C.id].join(), 'C15 /booking/trips: route_station_ids = lộ trình', trow?.route_station_ids);

// --- C16: mỗi ghế một vé, cùng nhóm; cọc chia đều (phần dư dồn vé đầu)
r = await bookN([seatsL[1], seatsL[2], seatsL[3]], A, C, { phone: sf(2), deposit: { amount: 100001, method: 'Tiền mặt' } });
ok(r.s === 201 && r.j.tickets?.length === 3 && r.j.tickets[0].ticket_id === r.j.ticket_id, 'C16 đặt 3 ghế → 3 vé, tickets[] đủ, vé đầu = ticket_id', r.j);
const G = r.j.tickets;
m = await map();
const gt = G.map((x) => m.tickets.find((y) => y.ticket_id === x.ticket_id));
ok(gt.every((x) => x.group_ticket_id === G[0].ticket_id && x.seat_codes.length === 1), 'C16 3 vé cùng group_ticket_id = vé đầu, mỗi vé 1 ghế', gt.map((x) => [x.ticket_id, x.group_ticket_id]));
ok(gt.map((x) => x.deposit_amount).join() === '33335,33333,33333', 'C16 cọc 100001 chia 33335 + 33333 + 33333 (dư dồn vé đầu)', gt.map((x) => x.deposit_amount));
r = await bookN([seatsL[4]], A, C, { phone: sf(3), deposit: { amount: 300000, method: 'Tiền mặt' } }); ok(r.s === 422, 'C16 cọc vượt tiền vé → 422', r);
const patch = (id, o) => admin.patch(`/booking/tickets/${id}`, { ...form(A, C), phone: sf(2), deposit_amount: 0, deposit_method: 'Tiền mặt', ...o });
const noteOf = (id) => m.tickets.find((x) => x.ticket_id === id)?.note;
r = await patch(G[0].ticket_id, { note: 'chỉ một vé', info_scope: 'one' }); m = await map();
ok(r.s === 200 && noteOf(G[0].ticket_id) === 'chỉ một vé' && noteOf(G[1].ticket_id) !== 'chỉ một vé', 'C16 info_scope one: chỉ vé này đổi', r);
r = await patch(G[0].ticket_id, { note: 'cả nhóm', info_scope: 'group' }); m = await map();
ok(r.s === 200 && G.every((x) => noteOf(x.ticket_id) === 'cả nhóm'), 'C16 info_scope group: cả nhóm hold đổi', r);
r = await patch(G[0].ticket_id, { note: 'mặc định' }); m = await map();
ok(r.s === 200 && G.every((x) => noteOf(x.ticket_id) === 'mặc định'), 'C16 không truyền info_scope = group', r);
r = await patch(G[0].ticket_id, { info_scope: 'abc' }); ok(r.s === 422, 'info_scope sai → 422', r);
r = await sellN([seatsL[5], seatsL[6]], A, C, { phone: sf(4) }); m = await map();
const sold2 = (r.j.tickets ?? []).map((x) => m.tickets.find((y) => y.ticket_id === x.ticket_id));
ok(r.s === 201 && sold2.length === 2 && sold2.every((x) => x.status === 'sold' && x.paid_amount === 250000 && x.group_ticket_id === r.j.ticket_id), 'C16 bán thẳng 2 ghế → 2 vé sold, mỗi vé thu 250000, cùng nhóm', sold2);
const SOLD = sold2[0];
r = await admin.get(`/booking/history?q=${encodeURIComponent(sf(4))}`);
ok(r.s === 200 && r.j.items.length >= 1 && r.j.items.every((x) => 'group_ticket_id' in x) && r.j.items.some((x) => x.group_ticket_id === SOLD.group_ticket_id && x.ticket_nos?.length === 2 && x.seat_count === 2), 'C16 + C21 history trả group_ticket_id, nhóm 2 vé gộp một dòng (ticket_nos, seat_count)', r.j.items?.[0]);
r = await admin.get(`/booking/search?q=${sf(4)}`);
ok(r.s === 200 && r.j.length >= 1 && r.j.every((x) => 'group_ticket_id' in x) && r.j.some((x) => x.group_ticket_id === SOLD.group_ticket_id && x.ticket_nos?.length === 2 && x.seat_codes.length === 2), 'C16 + C21 search trả group_ticket_id, nhóm 2 vé gộp một dòng (ticket_nos, seat_codes)', r.j?.[0]);
r = await admin.get('/transship/rows');
ok(r.s === 200 && Array.isArray(r.j) && r.j.every((x) => 'group_ticket_id' in x), 'C16 transship/rows có group_ticket_id', r.j?.[0]);
r = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [seatsL[2]], reason: 'hủy 1 ghế nhóm', refund: null }); m = await map();
ok(r.s === 200 && !m.tickets.some((x) => x.ticket_id === G[1].ticket_id) && m.tickets.some((x) => x.ticket_id === G[0].ticket_id) && m.tickets.some((x) => x.ticket_id === G[2].ticket_id), 'C16 hủy 1 ghế: chỉ vé đó mất, 2 vé kia còn', r);

// --- C18: xác nhận lên xe thủ công
const bd = (items, c = admin) => c.post(`/booking/trips/${T.id}/boarding`, { items });
r = await bd([{ ticket_id: G[0].ticket_id, seat_code: seatsL[1] }]); ok(r.s === 422, 'C18 vé hold (chưa bán) → 422', r);
r = await bd([{ ticket_id: SOLD.ticket_id, seat_code: 'ZZ99' }]); ok(r.s === 422, 'C18 ghế sai → 422', r);
r = await bd([]); ok(r.s === 422, 'C18 danh sách rỗng → 422', r);
r = await bd([{ ticket_id: 'x', seat_code: 'A1' }]); ok(r.s === 422, 'C18 ticket_id sai kiểu → 422', r);
r = await bd([{ ticket_id: SOLD.ticket_id, seat_code: SOLD.seat_codes[0] }]); ok(r.s === 200 && r.j.confirmed === 1, 'C18 xác nhận vé sold → confirmed 1', r);
r = await bd([{ ticket_id: SOLD.ticket_id, seat_code: SOLD.seat_codes[0] }]); ok(r.s === 200 && r.j.confirmed === 0, 'C18 lặp lại → idempotent (confirmed 0)', r);
m = await map();
const bs = m.seats.find((s) => s.seat_code === SOLD.seat_codes[0]);
ok(bs.boarded_at && bs.boarded_manual === true && bs.tickets[0].boarded_manual === true && bs.boarded_by_name, 'C18 seat-map: boarded_at + boarded_manual true + người xác nhận', bs);
ok(m.seats.filter((s) => s.boarded_at).length === 1 && m.seats.every((s) => typeof s.boarded_manual === 'boolean'), 'C18 chỉ ghế đã xác nhận có boarded_at; boarded_manual luôn là boolean');
const qrSeat = m.seats.find((s) => s.seat_code === sold2[1].seat_codes[0]);
r = await admin.post('/booking/boarding/scan', { qr_text: qrSeat.qr_text }); m = await map();
ok(r.s === 200 && m.seats.find((s) => s.seat_code === qrSeat.seat_code).boarded_manual === false, 'C18 quét QR → boarded_manual false', r);
r = await admin.post('/booking/boarding/undo', { qr_text: qrSeat.qr_text }); ok(r.s === 200, 'undo QR vẫn chạy', r);
const nope = new Client(); r = await nope.post('/auth/login', { username: 'test.driver', password: 'Test12345' });
if (r.s === 200) { r = await bd([{ ticket_id: SOLD.ticket_id, seat_code: SOLD.seat_codes[0] }], nope); ok(r.s === 403, 'C18 không có sell_ticket → 403', r); } else console.log('(bỏ qua kiểm quyền: không đăng nhập được test.driver)');
r = await new Client().post(`/booking/trips/${T.id}/boarding`, { items: [{ ticket_id: 1, seat_code: 'A1' }] }); ok(r.s === 401, 'C18 chưa đăng nhập → 401', r);
r = await admin.post('/booking/trips/99999999/boarding', { items: [{ ticket_id: 1, seat_code: 'A1' }] }); ok(r.s === 404, 'C18 phơi không có → 404', r);
r = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [SOLD.seat_codes[0]], reason: 'test lên xe', refund: null }); m = await map();
ok(r.s === 200 && !m.seats.find((s) => s.seat_code === SOLD.seat_codes[0]).boarded_at, 'C18 hủy vé: dấu lên xe bị xóa', r);

// --- C17: in vé trung chuyển cả chặng trả + shuttle_printed_legs
r = await sellN([seatsL[7]], A, C, { phone: sf(5), guest_type: 'Trung chuyển', pickup_address: '12 Lê Lợi', dropoff_address: '34 Trần Hưng Đạo' });
ok(r.s === 201, 'C17 bán vé trung chuyển', r); const TC = r.j.ticket_id;
const legsOf = async () => (await map()).tickets.find((x) => x.ticket_id === TC).shuttle_printed_legs;
ok((await legsOf()).length === 0, 'C17 chưa in: shuttle_printed_legs = []');
r = await admin.post('/transship/legs/print-tickets', { items: [{ ticket_id: TC, leg: 'dropoff' }] }); ok(r.s === 200, 'C17 in chặng trả → 200', r);
ok((await legsOf()).join() === 'dropoff', 'C17 shuttle_printed_legs = [dropoff]');
r = await admin.post('/transship/legs/print-tickets', { items: [{ ticket_id: TC, leg: 'pickup' }] }); ok(r.s === 200, 'C17 in chặng đón → 200', r);
ok((await legsOf()).join() === 'pickup,dropoff', 'C17 cả hai chặng đã in, đúng thứ tự');
r = await admin.get('/transship/rows'); const trow2 = r.j.find((x) => x.ticket_id === TC);
ok(trow2?.pickup.ticket_printed_at && trow2?.dropoff.ticket_printed_at, 'C17 /transship/rows: ticket_printed_at ở cả hai chặng', { p: trow2?.pickup?.ticket_printed_at, d: trow2?.dropoff?.ticket_printed_at });
r = await admin.post('/transship/legs/print-tickets', { items: [{ ticket_id: TC, leg: 'xyz' }] }); ok(r.s === 422, 'C17 leg sai → 422', r);
r = await admin.post('/transship/legs/print-tickets', { items: [{ ticket_id: 999999999, leg: 'dropoff' }] }); ok(r.s === 404 || r.s === 422, 'C17 vé không có → 404/422', r);
r = await new Client().post('/transship/legs/print-tickets', { items: [{ ticket_id: TC, leg: 'dropoff' }] }); ok(r.s === 401, 'C17 chưa đăng nhập → 401', r);
if (nope.cookie) { r = await nope.post('/transship/legs/print-tickets', { items: [{ ticket_id: TC, leg: 'dropoff' }] }); ok(r.s === 403, 'C17 thiếu print_transship_ticket → 403', r); }

const dbq = (sql) => execSync(`docker exec -i huenghia-db-1 psql -U huenghia -d ${process.env.TESTDB ?? 'huenghia_t2_test'} -tA`, { input: sql }).toString().trim();
// --- B4: Chỉ định xe rước nối tuyến (ghế có vé ở chặng khác không chồng) + đúng chiều + quyền
const pkd = (from, to, o = {}) => ({ customer_name: `Rước ${sfx}`, phone: sf(6), phone_extra: [], ticket_count: 1, pickup_date: new Date().toISOString().slice(0, 10), from_station_id: from.id, pickup_address: '1 Lê Lợi', to_station_id: to.id, dropoff_address: null, note: null, ...o });
const asg = (o = {}) => ({ trip_id: T.id, seat_codes: [], unit_price: 250000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', expect_ticket_id: null, ...o });
const segSeat = seatsL[10];
r = await sellN([segSeat], A, Bst, { phone: sf(7) }); ok(r.s === 201, 'B4 chuẩn bị: vé A→B trên ghế nối tuyến', r);
r = await admin.post('/transship/pickups', pkd(Bst, C)); const pBC = r.j?.pickup_request_id; ok(r.s === 201, 'B4 tạo khách rước B→C', r);
r = await admin.post('/transship/pickups', pkd(A, C, { phone: sf(8) })); const pAC = r.j?.pickup_request_id; ok(r.s === 201, 'B4 tạo khách rước A→C', r);
r = await admin.post('/transship/pickups', pkd(Bst, A, { phone: sf(9) })); const pBA = r.j?.pickup_request_id; ok(r.s === 201, 'B4 tạo khách rước B→A (ngược chiều)', r);
r = await admin.post(`/transship/pickups/${pAC}/assign`, asg({ seat_codes: [segSeat] })); ok(r.s === 409 && r.j?.error?.code === 'SEAT_TAKEN', 'B4 A→C chồng chặng vé A→B → 409 SEAT_TAKEN', r);
r = await admin.post(`/transship/pickups/${pBA}/assign`, asg({ seat_codes: [seatsL[11]] })); ok(r.s === 422, 'C15 chỉ định khách ngược chiều (B→A) → 422', r);
r = await admin.post(`/transship/pickups/${pBC}/assign`, asg({ seat_codes: [segSeat] })); ok(r.s === 200 || r.s === 201, 'B4 B→C không chồng A→B → gán được vào ghế đã có vé (nối tuyến)', r);
m = await map();
const ss = m.seats.find((s) => s.seat_code === segSeat);
ok(ss.tickets.length === 2 && ss.tickets[0].to_seq === 1 && ss.tickets[1].from_seq === 1, 'B4 seat-map: ghế có 2 vé theo chặng A→B, B→C', ss.tickets);
r = await admin.post(`/transship/pickups/${pBC}/assign`, asg({ seat_codes: [seatsL[12]], expect_ticket_id: r.j?.ticket_id })); ok(r.s === 200 || r.s === 201, 'B4 đổi chỉ định sang ghế khác trong cùng phơi → 200 (vé cũ không tính chồng chặng)', r);
m = await map();
ok(m.seats.find((s) => s.seat_code === segSeat).tickets.length === 1 && m.seats.find((s) => s.seat_code === seatsL[12]).tickets.length === 1, 'B4 sau đổi: ghế cũ còn 1 vé (A→B), ghế mới có 1 vé; không để dòng phụ mồ côi', { old: m.seats.find((s) => s.seat_code === segSeat).tickets, nw: m.seats.find((s) => s.seat_code === seatsL[12]).tickets });
const orphan = dbq(`SELECT count(*) FROM trip_seats WHERE trip_id = ${T.id} AND is_extra AND ticket_id IS NULL`);
ok(orphan === '0', 'B4 không có dòng ghế phụ (is_extra) mồ côi sau đổi chỉ định', orphan);

// --- C19: notDeparted (API không cho tạo phơi quá khứ → đổi trip_date bằng SQL)
const tNow = new Date(Date.now() + 7 * 3_600_000);
const ymd = (x) => x.toISOString().slice(0, 10);
const yest = ymd(new Date(tNow.getTime() - 86_400_000)), tomo = ymd(new Date(tNow.getTime() + 86_400_000));
const late = await mkT('late', date, '05:00'), fresh = await mkT('fresh', date, '23:00'), noveh = await mkT('noveh', date, '05:30');
dbq(`UPDATE trips SET trip_date = '${yest}' WHERE id IN (${late.id}, ${noveh.id}); UPDATE trips SET vehicle_id = NULL WHERE id = ${noveh.id}; UPDATE trips SET trip_date = '${tomo}' WHERE id = ${fresh.id};`);
const lst = async (status) => (await admin.get(`/admin/trips?status=${status}&from=${ymd(new Date(tNow.getTime() - 5 * 86_400_000))}&to=${ymd(new Date(tNow.getTime() + 3 * 86_400_000))}`)).j.map((x) => x.id);
let ids = await lst('notDeparted');
ok(ids.includes(late.id) && !ids.includes(fresh.id) && !ids.includes(noveh.id), 'C19 notDeparted: có phơi quá giờ + có xe; không có phơi chưa tới giờ / chưa có xe', ids);
ids = await lst('selling'); ok(ids.includes(fresh.id) && !ids.includes(late.id), 'C19 selling loại phơi quá giờ', ids);
ids = await lst('unassigned'); ok(ids.includes(noveh.id) && !ids.includes(late.id), 'C19 unassigned giữ phơi chưa có xe', ids);
r = await admin.get('/admin/trips?status=bogus'); ok(r.s === 422, 'C19 status lạ → 422', r.s);
r = await admin.get(`/admin/trips?status=notDeparted&date=${yest}&limit=50&offset=0`); ok(r.s === 200 && r.j.items.some((x) => x.id === late.id) && r.j.total >= 1, 'C19 notDeparted + phân trang limit/offset', r.j?.total);
const hm = (ms) => new Date(tNow.getTime() + ms).toISOString().slice(11, 16);
if (tNow.getUTCHours() >= 3) {
  const edge1 = await mkT('edge1', date, hm(-3_600_000)), edge3 = await mkT('edge3', date, hm(-3 * 3_600_000));
  dbq(`UPDATE trips SET trip_date = '${ymd(tNow)}' WHERE id IN (${edge1.id}, ${edge3.id});`);
  const edgeIds = (await admin.get(`/admin/trips?status=notDeparted&date=${ymd(tNow)}`)).j.map((x) => x.id);
  ok(edgeIds.includes(edge3.id) && !edgeIds.includes(edge1.id), 'C19 ranh giới: quá giờ 3h = notDeparted, 1h = chưa', edgeIds);
  for (const t of [edge1, edge3]) await admin.post(`/admin/trips/${t.id}/cancel`, { reason_code: 'other', reason_note: 'dọn test' });
} else console.log('(bỏ qua ranh giới C19: giờ VN < 03:00)');
for (const t of [late, fresh, noveh]) await admin.post(`/admin/trips/${t.id}/cancel`, { reason_code: 'other', reason_note: 'dọn test' });

// --- kết ca: lọc lịch sử theo ngày
const today = ymd(tNow);
r = await admin.get('/closing/shift/history'); ok(r.s === 200 && Array.isArray(r.j), 'shift/history không lọc → 200', r.s);
r = await admin.get(`/closing/shift/history?date_from=${today}&date_to=${today}`); ok(r.s === 200 && Array.isArray(r.j), 'shift/history lọc hôm nay → 200', r.s);
r = await admin.get('/closing/shift/history?date_from=2099-01-01'); ok(r.s === 200 && r.j.length === 0, 'shift/history từ năm 2099 → rỗng', r.j);
r = await admin.get('/closing/shift/history?date_from=2000-01-01&date_to=2000-01-02'); ok(r.s === 200 && r.j.length === 0, 'shift/history khoảng năm 2000 → rỗng', r.j);
for (const bad of ['date_from=abc', 'date_to=2026-13-45', `date_from=${encodeURIComponent("2026-01-01';drop table users;--")}`]) { r = await admin.get(`/closing/shift/history?${bad}`); ok(r.s === 422, `shift/history ngày sai (${bad.slice(0, 24)}) → 422`, r.s); }
r = await new Client().get('/closing/shift/history'); ok(r.s === 401, 'shift/history chưa đăng nhập → 401');

// dọn
const mm = await map();
for (const t of mm.tickets.filter((x) => x.status === 'hold' || x.status === 'sold')) await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: t.seat_codes, reason: 'dọn test', refund: null });
await admin.post(`/admin/trips/${T.id}/cancel`, { reason_code: 'other', reason_note: 'dọn test' });
console.log(`todo2-sweep: ${pass} đạt, ${fail} lỗi`);
