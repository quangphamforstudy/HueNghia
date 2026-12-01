// Quét C20 / C21 / C22 (BACKEND_TODO): chỉ định xe Rước liền = mỗi ghế một vé; Lịch sử + Tìm kiếm phân trang / đếm theo NHÓM vé; In lại vé có batch_id.
// Cần backend đang chạy + DB test (xem README, chạy: API=http://localhost:8091/api npm run test:group-ticket). Mỗi lần chạy tạo 2 phơi ở ngày xa + vài vé; không dọn.
// Lưu ý: DB test cần nhân bản mới sau mỗi lần chạy các sweep khác (một số sweep đổi mật khẩu admin).
const B = process.env.API ?? 'http://localhost:8080/api';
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
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);
const phone = (n) => `09${sfx}${n}`.slice(0, 10);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

const [dirs, routes, stations, vtypes, vehicles] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const type = vtypes.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const lineVeh = vehicles.find((v) => v.is_active && v.vehicle_type_id === type?.id);
if (!(dir && route && stFrom && stTo && type && lineVeh)) { console.log('thiếu dữ liệu tham chiếu'); process.exit(1); }

const mkTrip = async (n) => {
  const x = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '07:00', vehicle_type_id: type.id, name: `Phơi nhóm vé ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: day(40 + Math.floor(Math.random() * 300)), vehicle_id: lineVeh.id, driver_id: null, helper_id: null });
  ok(x.s === 201, `tạo phơi test ${n}`, x);
  return x.j;
};
const T1 = await mkTrip(1);
const T2 = await mkTrip(2);
const map = async (t) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j;
const freeSeats = async (t, n) => (await map(t)).seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, n).map((s) => s.seat_code);
const info = (o = {}) => ({ customer_name: `Khách NV ${sfx}`, phone: phone(1), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: '', dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 200000, is_double_seat: false, zero_price_reason: null, ...o });

// ---------- C21: Lịch sử + Tìm kiếm theo NHÓM ----------
const sg = await freeSeats(T1, 8);
r = await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: sg.slice(0, 3), ...info(), payment_method: 'Tiền mặt', rebook: false });
ok(r.s === 201 && r.j.tickets?.length === 3, 'bán 3 ghế → 3 vé', r);
const G = r.j.tickets.map((x) => x.ticket_id);
r = await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: [sg[3]], ...info({ customer_name: `Khách Lẻ ${sfx}` }), payment_method: 'Tiền mặt', rebook: false });
ok(r.s === 201, 'bán 1 ghế (cùng SĐT, khác tên, không nhóm)', r);
const L = r.j.ticket_id;
r = await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: sg.slice(4, 6), ...info({ has_luggage: true, luggage_note: 'Thùng' }), payment_method: 'Tiền mặt', rebook: false });
ok(r.s === 201, 'bán nhóm thứ hai 2 ghế (khác baga)', r);
const G2 = r.j.tickets.map((x) => x.ticket_id);

r = await admin.get(`/booking/history?q=${phone(1)}&page=1&page_size=15`);
const grp = r.j?.items?.find((x) => x.ticket_id === G[0]);
ok(r.s === 200 && r.j.total === 3, 'history: total đếm theo nhóm (nhóm 3 ghế + 1 vé lẻ + nhóm 2 ghế = 3)', r.j?.total);
ok(grp && grp.seat_codes.length === 3 && grp.seat_count === 3 && grp.total_amount === 600000 && grp.ticket_nos?.length === 3 && grp.group_ticket_id === G[0] && grp.has_luggage === false, 'history: nhóm 1 dòng — ghế cộng, tiền cộng, ticket_nos đủ, trả baga / đại lý / mã điểm dừng', grp);
const grp2 = r.j?.items?.find((x) => x.ticket_id === G2[0]);
ok(grp2 && grp2.seat_count === 2 && grp2.has_luggage === true && grp2.luggage_note === 'Thùng', 'history: nhóm khác baga là dòng riêng (không gộp với nhóm 1)', grp2);
ok(r.j.items.some((x) => x.ticket_id === L && x.seat_count === 1), 'history: vé lẻ không nhóm giữ dòng riêng');
// phân trang theo nhóm: mỗi trang 1 dòng, không trang nào cắt nhóm
const seen = [];
for (let p = 1; p <= 3; p++) {
  const x = await admin.get(`/booking/history?q=${phone(1)}&page=${p}&page_size=1`);
  ok(x.j.items.length === 1 && x.j.total === 3, `history page ${p}/size 1: đúng 1 dòng, total 3`, x.j);
  seen.push(...x.j.items.map((i) => `${i.ticket_id}:${i.seat_count}`));
}
ok(seen.includes(`${G[0]}:3`) && seen.includes(`${G2[0]}:2`) && seen.includes(`${L}:1`), 'history: nhóm không bị cắt giữa hai trang (đủ 3 + 2 + 1 ghế)', seen);
r = await admin.get(`/booking/search?q=${phone(1)}`);
const hit = r.j?.find((x) => x.ticket_id === G[0]);
ok(r.s === 200 && r.j.length === 3 && hit && hit.seat_codes.length === 3 && hit.ticket_nos.length === 3 && hit.group_ticket_id === G[0], 'search: tối đa 20 NHÓM, nhóm 3 vé một dòng (seat_codes + ticket_nos đủ)', r.j);

// ---------- C22: In lại vé có batch_id ----------
r = await admin.post(`/booking/trips/${T1.id}/reprints`, { seat_codes: sg.slice(0, 3), reason: 'Rách vé' });
ok(r.s === 204, 'in lại 3 ghế (3 vé)', r);
r = await admin.post(`/booking/trips/${T1.id}/reprints`, { seat_codes: [sg[0]], reason: 'Mất vé' });
ok(r.s === 204, 'in lại lần hai 1 ghế', r);
const rps = (await map(T1)).reprints;
const first = rps.filter((x) => x.reason === 'Rách vé');
const second = rps.filter((x) => x.reason === 'Mất vé');
ok(first.length === 3 && first.every((x) => x.batch_id && x.batch_id === first[0].batch_id), 'reprints[]: 3 vé cùng một lần in dùng chung batch_id', first);
ok(second.length === 1 && second[0].batch_id && second[0].batch_id !== first[0].batch_id, 'lần in sau có batch_id khác', second);

// ---------- C20: chỉ định xe Rước liền, mỗi ghế một vé ----------
const pk = { customer_name: `Khách RL ${sfx}`, phone: phone(2), phone_extra: [], ticket_count: 3, pickup_date: day(0), from_station_id: stFrom.id, pickup_address: '12 Lê Lợi, Q1', to_station_id: stTo.id, dropoff_address: null, note: 'Đi 3 người' };
r = await admin.post('/transship/pickups', pk);
ok(r.s === 201, 'nhập khách Rước liền 3 người', r);
const P = r.j.pickup_request_id;
const asg = (o = {}) => ({ trip_id: T2.id, seat_codes: [], unit_price: 250000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', expect_ticket_id: null, ...o });
const s2 = await freeSeats(T2, 6);
r = await admin.post(`/transship/pickups/${P}/assign`, asg({ seat_codes: s2.slice(0, 3) }));
ok(r.s === 200 && r.j.tickets?.length === 3 && r.j.ticket_id === r.j.tickets[0].ticket_id, 'assign 3 ghế → 3 vé, tickets[] có vé đầu', r);
const R = r.j.tickets.map((x) => x.ticket_id);
let rows = (await admin.get('/transship/rows?date=all')).j;
const mine = rows.filter((x) => R.includes(x.ticket_id));
ok(mine.length === 3 && mine.every((x) => x.group_ticket_id === R[0] && x.pickup_request_id === P && x.guest_count === 1 && x.unit_price === 250000), 'rows: 3 dòng cùng group_ticket_id, cùng pickup_request_id, mỗi vé 1 khách', mine);
// sửa khách Rước liền → áp cho cả nhóm vé
r = await admin.patch(`/transship/pickups/${P}`, { ...pk, note: 'Đổi ghi chú' });
ok(r.s === 204 || r.s === 200, 'sửa khách Rước liền', r);
const m2 = await map(T2);
ok(R.every((id) => m2.tickets.find((x) => x.ticket_id === id)?.note === 'Đổi ghi chú'), 'sửa khách Rước liền: ghi chú áp cho cả 3 vé');
// hủy vé đầu: khách còn 2 vé nên KHÔNG về hàng chờ
r = await admin.post(`/booking/trips/${T2.id}/cancel-seats`, { seat_codes: [s2[0]], reason: 'Bỏ một ghế', refund: { amount: 250000, method: 'Tiền mặt' } });
ok(r.s === 200, 'hủy ghế của vé đầu', r);
rows = (await admin.get('/transship/rows?date=all')).j;
ok(!rows.some((x) => x.key === `P:${P}`) && rows.filter((x) => [R[1], R[2]].includes(x.ticket_id) && x.pickup_request_id === P).length === 2, 'hủy một ghế: khách vẫn còn 2 vé, không quay về hàng chờ, 2 dòng vẫn gắn khách');
// đổi chỉ định bằng dòng của ghế thứ ba (không phải vé pickup_request trỏ trực tiếp) sang phơi khác, 3 ghế mới
const s1b = await freeSeats(T1, 8);
const newSeats = s1b.filter((c) => !sg.includes(c)).slice(0, 3);
r = await admin.post(`/transship/pickups/${P}/assign`, asg({ trip_id: T1.id, seat_codes: newSeats, expect_ticket_id: R[2] }));
ok(r.s === 200 && r.j.tickets?.length === 3, 'đổi chỉ định bằng expect_ticket_id của vé cùng nhóm → 3 vé mới', r);
if (r.s === 200) {
  const N = r.j.tickets.map((x) => x.ticket_id);
  const m1 = await map(T1);
  const nt = N.map((id) => m1.tickets.find((x) => x.ticket_id === id));
  ok(nt.every((x) => x?.status === 'sold' && x.group_ticket_id === N[0]) && nt.reduce((s, x) => s + x.paid_amount, 0) === 750000, 'vé mới cùng nhóm, tổng đã thu 750000 (500000 chuyển từ 2 vé cũ + 250000 bù)', nt.map((x) => x?.paid_amount));
  const m2b = await map(T2);
  ok(!m2b.tickets.some((x) => R.includes(x.ticket_id)), 'các vé cũ nhả ghế');
  r = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: newSeats, reason: 'Hủy hết', refund: { amount: 750000, method: 'Tiền mặt' } });
  rows = (await admin.get('/transship/rows?date=all')).j;
  ok(r.s === 200 && rows.some((x) => x.key === `P:${P}` && x.ticket_id === null), 'hủy hết vé của nhóm → khách về hàng chờ', r);
}

console.log(`\ngroup-ticket-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
