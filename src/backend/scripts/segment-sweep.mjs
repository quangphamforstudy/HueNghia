// Quét API NỐI TUYẾN (BACKEND_TODO C13) + history_count (A5) + trường Ghế hủy (C11) trên backend thật.
// Cần backend đang chạy + DB đã seed. Dùng: API=http://localhost:8092/api node scripts/segment-sweep.mjs. Mỗi lần chạy tạo 1 phơi ở ngày xa, hủy hết vé rồi hủy phơi.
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
}
const code = (r) => r.j?.error?.code;
const sfx = Date.now().toString().slice(-6);
const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập');

const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
// Hướng có tỉnh qua + trạm ở tỉnh đi / qua / đến → phơi 3 trạm A → B → C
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
const date = new Date(Date.now() + (60 + Math.floor(Math.random() * 300)) * 86_400_000).toISOString().slice(0, 10);
r = await admin.post('/admin/trips', { direction_id: d.id, route_id: route.id, from_station_id: A.id, to_station_id: C.id, depart_time: '05:15', vehicle_type_id: type.id, name: `Phơi nối tuyến ${sfx}`, note: null, pickup_station_ids: [Bst.id], depart_date: date, vehicle_id: null, driver_id: null, helper_id: null });
ok(r.s === 201, 'tạo phơi 3 trạm A→B→C', r);
const T = r.j;
const map = async () => (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
const form = (from, to, o = {}) => ({ trip_id: T.id, customer_name: `NT ${sfx}`, phone: `09${sfx}1`.slice(0, 10), phone_extra: [], guest_type: 'Khách trạm', from_station_id: from.id, to_station_id: to.id, first_stop: from.name, last_stop: to.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 100000, is_double_seat: false, zero_price_reason: null, deposit: null, rebook: false, ...o });
const book = (seats, from, to, o) => admin.post('/booking/tickets', { ...form(from, to), seat_codes: seats, ...o });

let m = await map();
ok(Array.isArray(m.route_stops) && m.route_stops.map((x) => x.station_id).join() === [A.id, Bst.id, C.id].join(), 'route_stops = A, B, C', m.route_stops);
ok(m.seats.every((s) => Array.isArray(s.tickets) && s.tickets.length === 0), 'mọi ghế trống có tickets = []');
const [s1, s2] = m.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra').map((s) => s.seat_code);

// A→B trên ghế 1
r = await book([s1], A, Bst); ok(r.s === 201, 'đặt A→B ghế 1', r); const t1 = r.j?.ticket_id;
// chồng chặng bị từ chối; liền kề B→C được
r = await book([s1], A, C); ok(r.s === 409 && code(r) === 'SEAT_TAKEN', 'A→C chồng A→B → 409 SEAT_TAKEN', r);
r = await book([s1], A, Bst); ok(r.s === 409 && code(r) === 'SEAT_TAKEN', 'A→B trùng → 409', r);
r = await book([s1], Bst, C); ok(r.s === 201, 'B→C liền kề trên cùng ghế 1 → được', r); const t2 = r.j?.ticket_id;
m = await map();
const seat1 = m.seats.find((s) => s.seat_code === s1);
ok(seat1.tickets.length === 2 && seat1.tickets[0].ticket_id === t1 && seat1.tickets[0].from_seq === 0 && seat1.tickets[0].to_seq === 1 && seat1.tickets[1].ticket_id === t2 && seat1.tickets[1].from_seq === 1 && seat1.tickets[1].to_seq === 2, 'seat-map: ghế 1 có 2 vé theo chặng', seat1.tickets);
ok(seat1.ticket_id === t1, 'seats[].ticket_id = vé đầu tiên');
ok(m.seats.filter((s) => s.seat_code === s1).length === 1, 'mỗi mã ghế chỉ một phần tử seats[]');
ok(m.tickets.find((x) => x.ticket_id === t2)?.seat_codes.join() === s1 && m.tickets.every((x) => typeof x.history_count === 'number' && x.history_count >= 1), 'tickets[]: seat_codes + history_count (A5)', m.tickets.map((x) => [x.ticket_id, x.history_count]));
r = await admin.get(`/booking/trips?date=${date}`);
const row = r.j.find((x) => x.id === T.id);
ok(row.seat_booked === 1, 'seat_booked đếm ghế có ≥1 vé (1 ghế, 2 vé)', row.seat_booked);

// hủy ghế nhiều vé: phải chỉ rõ ticket_id
r = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [s1], reason: 'test' });
ok(r.s === 422, 'hủy ghế nhiều vé không có ticket_id → 422', r);
r = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [s1], reason: 'hủy vé A→B', ticket_id: t1 });
ok(r.s >= 200 && r.s < 300, 'hủy đúng vé A→B (ticket_id)', r);
m = await map();
ok(m.seats.find((s) => s.seat_code === s1).tickets.map((x) => x.ticket_id).join() === String(t2), 'sau hủy: ghế 1 chỉ còn vé B→C');
r = await book([s1], A, Bst); ok(r.s === 201, 'đặt lại A→B trên ghế 1 (dòng gốc đã trống) → được', r); const t3 = r.j?.ticket_id;
// chuyển vé B→C sang ghế 2 cùng phơi (ghế đích trống hẳn), chỉ định ticket_id
r = await admin.post(`/booking/trips/${T.id}/transfer`, { seat_codes: [s1], to_trip_id: T.id, to_seat_codes: [s2], ticket_id: t2 });
ok(r.s >= 200 && r.s < 300, 'transfer vé B→C sang ghế 2 theo ticket_id', r);
m = await map();
const on = (c) => m.seats.find((s) => s.seat_code === c).tickets.map((x) => x.ticket_id);
ok(on(s1).join() === String(t3) && on(s2).length === 1, 'sau chuyển: ghế 1 còn vé A→B, ghế 2 có vé mới', { s1: on(s1), s2: on(s2) });

// C11
const c0 = m.cancellations[0];
ok(c0 && 'guest_type' in c0 && 'pickup_address' in c0 && 'dropoff_address' in c0, 'C11: cancellations[] có guest_type, pickup_address, dropoff_address', c0);
r = await admin.get('/booking/history/cancellations');
ok(r.s === 200 && r.j.items.length > 0 && r.j.items.every((x) => 'cancelled_by_code' in x), 'C11: history/cancellations có cancelled_by_code', r.j?.items?.[0]);

// dọn
m = await map();
for (const t of m.tickets) await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: m.seats.filter((s) => s.tickets.some((x) => x.ticket_id === t.ticket_id)).map((s) => s.seat_code), reason: 'dọn', ticket_id: t.ticket_id });
m = await map();
ok(m.seats.every((s) => s.tickets.length === 0), 'dọn xong: không còn vé');
await admin.post(`/admin/trips/${T.id}/cancel`, { cancel_reason_id: 4, cancel_note: 'segment-sweep' });
console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
