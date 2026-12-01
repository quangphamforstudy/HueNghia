// Quét QR tờ vé (B31) + quét lên xe (B36) trên backend thật. Cần backend đang chạy (build `npx nest build`; dùng cùng QR_SECRET với backend) + DB đã seed.
// Dùng: API=http://localhost:8094/api node scripts/qr-sweep.mjs. Mỗi lần chạy tạo 1 phơi ở ngày xa + vài nhân viên test, hủy hết vé rồi hủy phơi.
import { buildQr, parseQr } from '../dist/common/ticket-qr.js';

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

// ---- dữ liệu: phơi 2 trạm + tài xế (có khóa scan_boarding), nhân viên khác (có khóa nhưng không thuộc phơi), nhân viên không khóa ----
const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir.id && x.active);
const A = stations.find((s) => s.active && s.region_id === dir.from_region_id), C = stations.find((s) => s.active && s.region_id === dir.to_region_id);
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const vehicle = (await admin.get('/admin/vehicles')).j.find((v) => v.is_active && v.vehicle_type_id === type.id);
const mkActor = async (tag, permissions, license) => {
  const t = await admin.post('/admin/employee-types', { name: `QR ${tag} ${sfx}`, requires_license: !!license, is_active: true, note: null, permissions, grantable_permissions: [] });
  const e = await admin.post('/admin/employees', { employee_type_id: t.j.id, full_name: `QR ${tag} ${sfx}`, phone_number: '0900000000', email: null, address: null, license: license ?? null, license_expiry: license ? '2030-01-01' : null, hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [A.id], primary_station_id: A.id, region_keys: [], reason: null });
  const username = `qr${tag}${sfx}`;
  await admin.post('/admin/users', { employee_id: e.j.id, username, password: 'Matkhau12' });
  const c = new Client();
  await c.post('/auth/login', { username, password: 'Matkhau12' });
  await c.post('/auth/change-password', { current_password: 'Matkhau12', new_password: 'Matkhau34' });
  return { c, emp: e.j, ok: t.s === 201 && e.s === 201 };
};
const driver = await mkActor('drv', ['scan_boarding'], 'B2-123456');
const other = await mkActor('oth', ['scan_boarding', 'undo_boarding']);
const nokey = await mkActor('nok', []);
ok(driver.ok && other.ok && nokey.ok, 'tạo 3 tài khoản test');

const date = new Date(Date.now() + (60 + Math.floor(Math.random() * 300)) * 86_400_000).toISOString().slice(0, 10);
r = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: A.id, to_station_id: C.id, depart_time: '05:45', vehicle_type_id: type.id, name: `Phơi QR ${sfx}`, note: null, pickup_station_ids: [], depart_date: date, vehicle_id: vehicle?.id ?? null, driver_id: driver.emp.id, helper_id: null });
ok(r.s === 201, 'tạo phơi có tài xế', r);
const T = r.j;
const map = async () => (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
const form = (o = {}) => ({ trip_id: T.id, customer_name: `Khách QR ${sfx}`, phone: '0912345678', phone_extra: [], guest_type: 'Khách trạm', from_station_id: A.id, to_station_id: C.id, first_stop: A.name, last_stop: C.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 150000, is_double_seat: false, zero_price_reason: null, deposit: null, rebook: false, ...o });

let m = await map();
ok(m.seats.every((s) => s.qr_text === null && s.boarded_at === null), 'ghế trống: qr_text = null, boarded_at = null');
const [s1, s2, s3] = m.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra').map((s) => s.seat_code);

// ---- đặt vé → QR ----
r = await admin.post('/booking/tickets', { ...form({ guest_type: 'Trung chuyển', pickup_address: '12 Lê Lợi', dropoff_address: '5 Hai Bà Trưng', has_luggage: true, luggage_note: '2 vali' }), seat_codes: [s1, s2] });
ok(r.s === 201, 'đặt vé 2 ghế', r);
const t1 = r.j.ticket_id, no1 = r.j.ticket_no;
m = await map();
const qOf = (mm, c) => mm.seats.find((s) => s.seat_code === c);
const p1 = parseQr(qOf(m, s1).qr_text ?? '');
ok(p1 && p1.ticketNo === no1 && p1.seat === s1 && p1.name === `Khách QR ${sfx}` && p1.phone === '091****678' && p1.route && p1.date === date && p1.time === '05:45' && p1.firstStop === A.name && p1.lastStop === C.name && p1.guestType === 'Trung chuyển' && p1.pickupAddress === '12 Lê Lợi' && p1.dropoffAddress === '5 Hai Bà Trưng' && p1.luggage === '2 vali' && p1.unitPrice === 150000, 'QR ghế 1 parse ngược đúng mọi thông tin trên vé', p1);
const p2 = parseQr(qOf(m, s2).qr_text ?? '');
ok(p2?.seat === s2 && qOf(m, s2).qr_text !== qOf(m, s1).qr_text, 'mỗi ghế một QR riêng (ghế 2)');
ok(qOf(m, s1).tickets[0].qr_text === qOf(m, s1).qr_text, 'seats[].tickets[].qr_text khớp seats[].qr_text');
ok(p1 && buildQr({ ticketNo: no1, seat: s1, name: `Khách QR ${sfx}`, phone: '0912345678', route: p1.route, date, time: '05:45', plate: vehicle?.plate ?? null, firstStop: A.name, lastStop: C.name, guestType: 'Trung chuyển', pickupAddress: '12 Lê Lợi', dropoffAddress: '5 Hai Bà Trưng', luggage: '2 vali', unitPrice: 150000 }) === qOf(m, s1).qr_text, 'QR ổn định: dựng lại cùng dữ liệu ra đúng chữ cũ');

// ---- sửa vé → QR đổi ----
r = await admin.patch(`/booking/tickets/${t1}`, { ...form({ customer_name: `Đổi tên ${sfx}`, guest_type: 'Trung chuyển', pickup_address: '12 Lê Lợi', dropoff_address: '5 Hai Bà Trưng', has_luggage: true, luggage_note: '2 vali' }), deposit_amount: 0, deposit_method: 'Tiền mặt' });
ok(r.s === 200, 'sửa tên khách', r);
m = await map();
ok(parseQr(qOf(m, s1).qr_text)?.name === `Đổi tên ${sfx}`, 'sau sửa vé: QR chứa tên mới');

// ---- bán vé hold (tách vé) → QR đúng ----
r = await admin.post(`/booking/tickets/${t1}/sell`, { seat_codes: [s1], payment_method: 'Tiền mặt' });
ok(r.s === 200 && r.j.ticket_id !== t1, 'bán 1 ghế → tách vé mới', r);
const noSold = r.j.ticket_no;
m = await map();
ok(parseQr(qOf(m, s1).qr_text)?.ticketNo === noSold && parseQr(qOf(m, s2).qr_text)?.ticketNo === no1, 'sau tách vé: ghế 1 mang mã vé mới, ghế 2 giữ mã vé gốc');

// ---- chuyển ghế → QR theo ghế mới ----
r = await admin.post(`/booking/trips/${T.id}/transfer`, { seat_codes: [s2], to_trip_id: T.id, to_seat_codes: [s3] });
ok(r.s === 200, 'chuyển ghế 2 → ghế 3', r);
m = await map();
const moved = m.tickets.find((x) => x.seat_codes.includes(s3));
ok(qOf(m, s2).qr_text === null && parseQr(qOf(m, s3).qr_text)?.seat === s3 && parseQr(qOf(m, s3).qr_text)?.ticketNo === moved.ticket_no, 'sau chuyển: ghế cũ không còn QR, ghế mới có QR đúng ghế + vé mới');

// ---- quét lên xe ----
const qr1 = qOf(m, s1).qr_text;
r = await nokey.c.post('/booking/boarding/scan', { qr_text: qr1 });
ok(r.s === 403, 'không có khóa scan_boarding → 403', r);
r = await other.c.post('/booking/boarding/scan', { qr_text: qr1 });
ok(r.s === 403, 'có khóa nhưng không phải tài xế / phụ xe của phơi → 403', r);
r = await driver.c.post('/booking/boarding/scan', { qr_text: 'HN1|{"t":"x"}|0000000000000000' });
ok(r.s === 422 && code(r) === 'INVALID_QR', 'QR giả → 422 INVALID_QR', r);
r = await driver.c.post('/booking/boarding/scan', { qr_text: qr1 });
ok(r.s === 200 && r.j.seat_code === s1 && r.j.boarded_at, 'tài xế của phơi quét → 200', r);
ok(typeof r.j.trip_name === 'string' && r.j.trip_name && /^\d{4}-\d{2}-\d{2}$/.test(r.j.depart_date), 'C27: phản hồi quét có trip_name / depart_date', r.j);
ok(/^\d{2}:\d{2}$/.test(r.j.depart_time) && r.j.customer_name, 'C27: phản hồi quét có depart_time (HH:mm) + customer_name', r.j);
r = await driver.c.post('/booking/boarding/scan', { qr_text: qr1 });
ok(r.s === 409 && code(r) === 'ALREADY_BOARDED', 'quét lại → 409 ALREADY_BOARDED', r);
m = await map();
ok(qOf(m, s1).boarded_at && qOf(m, s1).boarded_by_name && qOf(m, s1).tickets[0].boarded_at && qOf(m, s3).boarded_at === null, 'seat-map: ghế 1 có boarded_at + boarded_by_name (cả seats[] và tickets[]), ghế 3 chưa');
r = await driver.c.post('/booking/boarding/undo', { qr_text: qr1 });
ok(r.s === 403, 'tài xế chỉ có scan_boarding → hoàn tác 403', r);
r = await other.c.post('/booking/boarding/undo', { qr_text: qr1 });
ok(r.s === 200 && r.j.boarded_at === null && r.j.trip_name && r.j.customer_name !== undefined, 'có undo_boarding → hoàn tác 200 (kèm trip_name, customer_name)', r);
r = await other.c.post('/booking/boarding/undo', { qr_text: qr1 });
ok(r.s === 409 && code(r) === 'NOT_BOARDED', 'hoàn tác khi chưa lên xe → 409 NOT_BOARDED', r);
r = await admin.post('/booking/boarding/scan', { qr_text: qr1 });
ok(r.s === 200, 'admin gốc quét được (không cần là tài xế)', r);

// ---- hủy ghế → QR cũ hết hiệu lực, dấu lên xe bị xóa ----
r = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [s1], reason: 'test QR', refund: null });
ok(r.s >= 200 && r.s < 300, 'hủy ghế 1', r);
m = await map();
ok(qOf(m, s1).qr_text === null && qOf(m, s1).boarded_at === null, 'sau hủy: ghế trống, không còn QR, boarded_at đã xóa (trigger)');
r = await driver.c.post('/booking/boarding/scan', { qr_text: qr1 });
ok(r.s === 409 && code(r) === 'SEAT_NOT_HELD', 'quét QR của vé đã hủy → 409 SEAT_NOT_HELD', r);

// ---- dọn: hủy vé còn lại rồi hủy phơi ----
m = await map();
const left = m.seats.filter((s) => s.tickets.length).map((s) => s.seat_code);
if (left.length) await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: left, reason: 'dọn' });
r = await admin.post('/admin/trips/cancel-many', { ids: [T.id], cancel_reason_id: 4, cancel_note: 'qr-sweep' });
ok(r.s === 200, 'hủy phơi test', r);

console.log(`\nqr-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
