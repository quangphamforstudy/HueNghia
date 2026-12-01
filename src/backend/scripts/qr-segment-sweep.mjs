// Quét QR của vé NỐI TUYẾN (dòng ghế phụ is_extra): qr_text từng vé trên cùng một ghế, quét lên xe theo từng vé, QR đổi khi sửa vé.
// Cần backend đang chạy + DB đã seed. Dùng: API=http://localhost:8092/api node scripts/qr-segment-sweep.mjs. Mỗi lần chạy tạo 1 phơi ở ngày xa, hủy hết vé rồi hủy phơi.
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
const parse = (text) => {
  const [pre, json, mac] = String(text ?? '').split('|');
  try { return pre === 'HN1' && /^[0-9a-f]{16}$/.test(mac) ? JSON.parse(json) : null; } catch { return null; }
};
let m = await map();
const [s1] = m.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra').map((s) => s.seat_code);
r = await book([s1], A, Bst); ok(r.s === 201, 'đặt A→B ghế 1 (dòng gốc)', r); const t1 = r.j?.ticket_id; const no1 = r.j?.ticket_no;
r = await book([s1], Bst, C); ok(r.s === 201, 'đặt B→C trên cùng ghế 1 (dòng phụ nối tuyến)', r); const t2 = r.j?.ticket_id; const no2 = r.j?.ticket_no;
m = await map();
const seat = m.seats.find((s) => s.seat_code === s1);
const q1 = seat.tickets.find((x) => x.ticket_id === t1)?.qr_text, q2 = seat.tickets.find((x) => x.ticket_id === t2)?.qr_text;
ok(!!q1 && !!q2 && q1 !== q2, 'mỗi vé trên ghế nối tuyến có QR riêng, khác nhau', { q1, q2 });
const p1 = parse(q1), p2 = parse(q2);
ok(p1?.t === no1 && p1?.s === s1 && p1?.f === A.name && p1?.l === Bst.name, 'QR vé A→B: đúng mã vé, ghế, trạm đi / đến', p1);
ok(p2?.t === no2 && p2?.s === s1 && p2?.f === Bst.name && p2?.l === C.name, 'QR vé B→C (dòng phụ): đúng mã vé, ghế, trạm đi / đến', p2);
ok(seat.qr_text === q1, 'seats[].qr_text = QR của vé đầu tiên (tương thích)');

// quét theo TỪNG vé: quét B→C không làm vé A→B "đã lên xe"
r = await admin.post('/booking/boarding/scan', { qr_text: q2 });
ok(r.s === 200 || r.s === 201, 'quét QR vé B→C (admin gốc)', r);
m = await map();
const tk = (id) => m.seats.find((s) => s.seat_code === s1).tickets.find((x) => x.ticket_id === id);
ok(!!tk(t2).boarded_at && !tk(t1).boarded_at, 'chỉ vé B→C đã lên xe, vé A→B chưa', { b: tk(t2).boarded_at, a: tk(t1).boarded_at });
r = await admin.post('/booking/boarding/scan', { qr_text: q2 }); ok(r.s === 409 && code(r) === 'ALREADY_BOARDED', 'quét lại vé B→C → 409 ALREADY_BOARDED', r);
r = await admin.post('/booking/boarding/scan', { qr_text: q1 }); ok(r.s === 200 || r.s === 201, 'quét vé A→B (dòng gốc)', r);
m = await map();
ok(!!tk(t1).boarded_at && !!tk(t2).boarded_at, 'cả hai vé đã lên xe, mỗi vé một trạng thái riêng');
r = await admin.post('/booking/boarding/undo', { qr_text: q2 }); ok(r.s === 200 || r.s === 201, 'hoàn tác vé B→C', r);
m = await map();
ok(!tk(t2).boarded_at && !!tk(t1).boarded_at, 'hoàn tác chỉ vé B→C, vé A→B vẫn đã lên xe');

// sửa vé dòng phụ → QR đổi
const before = tk(t2).qr_text;
r = await admin.patch(`/booking/tickets/${t2}`, { ...form(Bst, C), customer_name: `Đổi tên ${sfx}`, unit_price: 123000, is_double_seat: false, zero_price_reason: null, deposit_amount: 0, deposit_method: 'Tiền mặt' });
ok(r.s === 200 || r.s === 204, 'sửa vé B→C (dòng phụ)', r);
m = await map();
const after = tk(t2).qr_text;
ok(after !== before && parse(after)?.n === `Đổi tên ${sfx}` && parse(after)?.u === 123000, 'sửa vé dòng phụ → QR đổi đúng nội dung', parse(after));

// dọn: hủy hai vé rồi phơi
for (const id of [t1, t2]) await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [s1], reason: 'dọn', ticket_id: id });
r = await admin.post(`/admin/trips/${T.id}/cancel`, { cancel_reason_id: 4, cancel_note: 'qr-segment-sweep' });
console.log(`qr-segment-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
