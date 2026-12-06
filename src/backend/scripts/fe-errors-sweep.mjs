// Quét LỖI + tương thích frontend trang khách (POST /public/bookings, tra cứu, chuyến, ghế, trung chuyển, tuyển dụng):
// đầu vào sai / lạ / quá lớn, đua nhau cùng ghế, đặt lại, bán tại quầy vé web, hết hạn giữ chỗ, đóng bán, tắt đặt online, cookie giả.
// Quy tắc xuyên suốt: KHÔNG BAO GIỜ 5xx; lỗi 4xx luôn có dạng { error: { code, message } }.
// Chạy: API=http://localhost:8092/api TEST_DB=huenghia_c32_test node scripts/fe-errors-sweep.mjs  (API cần VNPAY_SANDBOX_HASH_SECRET=testsecret_c32_0123456789, VNPAY_SANDBOX_TMN_CODE=TESTTMN1, ONLINE_JOB_MS=2000)
import { createHmac } from 'node:crypto';
import { execSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8092/api';
const DB = process.env.TEST_DB ?? '';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
const SECRET = process.env.VNPAY_SANDBOX_HASH_SECRET ?? 'testsecret_c32_0123456789';
const TMN = process.env.VNPAY_SANDBOX_TMN_CODE ?? 'TESTTMN1';
if (!/test|clean|c32/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
const psql = (sql) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${DB} -v ON_ERROR_STOP=1 -tA -F"|"`, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const q1 = (sql) => psql(sql).split('\n')[0] ?? '';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 500) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15_000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(400); } return false; }
const code = (r) => r.j?.error?.code;
const shapeOk = (r) => r.s < 400 || (typeof r.j?.error?.code === 'string' && typeof r.j?.error?.message === 'string');
/** Một lời gọi "an toàn": không 5xx và lỗi đúng dạng. */
const safe = (r, m, extra) => ok(r.s < 500 && shapeOk(r), `${m} (không 5xx, lỗi đúng dạng)`, extra ?? { s: r.s, j: r.j });

let ipSeq = 0;
const sfx = Date.now().toString().slice(-5);
class Client {
  cookie = '';
  constructor(ip) { this.ip = ip ?? `10.${Number(sfx.slice(0, 3)) % 250}.${Number(sfx.slice(3)) % 250}.${++ipSeq}`; }
  async call(method, path, body, headers = {}, raw = false) {
    const res = await fetch(B + path, { method, redirect: 'manual', headers: { 'X-Forwarded-For': this.ip, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j, t, h: res.headers };
  }
  get = (p, h) => this.call('GET', p, undefined, h);
  post = (p, b, h) => this.call('POST', p, b ?? {}, h);
  del = (p, b) => this.call('DELETE', p, b ?? {});
}

// ---------- chữ ký IPN ----------
const enc = (v) => encodeURIComponent(v).replace(/%20/g, '+');
const signData = (p) => Object.keys(p).filter((k) => k !== 'vnp_SecureHash' && p[k] !== '' && p[k] != null).sort().map((k) => `${enc(k)}=${enc(String(p[k]))}`).join('&');
const hmac = (d) => createHmac('sha512', SECRET).update(Buffer.from(d, 'utf-8')).digest('hex');
const ipnQuery = (ref, amount) => {
  const p = { vnp_TmnCode: TMN, vnp_Amount: String(amount * 100), vnp_BankCode: 'NCB', vnp_CardType: 'ATM', vnp_OrderInfo: 'Thanh toan', vnp_PayDate: '20261203210000', vnp_ResponseCode: '00', vnp_TransactionNo: `E${sfx}${Math.floor(Math.random() * 9000 + 1000)}`, vnp_TransactionStatus: '00', vnp_TxnRef: ref };
  return `${signData(p)}&vnp_SecureHash=${hmac(signData(p))}`;
};

// ---------- dữ liệu thử ----------
const admin = new Client('10.250.250.251');
const anon = new Client('10.250.250.250');
psql(`UPDATE users SET must_change_password = false, failed_login_count = 0, failed_login_locked_at = NULL WHERE username = 'admin'; DELETE FROM user_sessions WHERE user_id = (SELECT user_id FROM users WHERE username = 'admin')`);
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập', r);
psql(`UPDATE app_settings SET value = '50' WHERE key = 'online_max_open_orders_per_ip'; UPDATE app_settings SET value = '500' WHERE key = 'online_max_orders_per_ip_per_hour'; UPDATE app_settings SET value = '60' WHERE key = 'online_booking_cutoff_minutes'; UPDATE app_settings SET value = 'true' WHERE key = 'online_payment_enabled'; UPDATE app_settings SET value = 'false' WHERE key = 'online_captcha_enabled'`);
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const tpl = q1(`SELECT direction_id || '|' || route_id FROM trips WHERE id = 4`).split('|');
const mkTrip = async (date, time, name) => {
  const t = await admin.post('/admin/trips', { direction_id: Number(tpl[0]), route_id: Number(tpl[1]), from_station_id: 3, to_station_id: 6, depart_time: time, depart_date: date, vehicle_type_id: 2, name, pickup_station_ids: [2] });
  ok(t.s === 201 || t.s === 200, `tạo phơi ${name}`, t);
  return t.j?.id ?? t.j?.trip_id;
};
let T = await mkTrip(day(3), '09:00', `FEE-${sfx}`);
let sp = 0;
const seatCodes = (await anon.get(`/public/trips/${T}/seats`)).j.map((s) => s.code);
let tripN = 0;
/** Phơi mới + đếm ghế lại từ đầu (mỗi phơi chỉ ~34 ghế). */
const rotate = async () => { T = await mkTrip(day(3), `${String(11 + tripN++).padStart(2, '0')}:30`, `ROT${tripN}-${sfx}`); sp = 0; };
ok(seatCodes.length >= 30, 'phơi thử có ghế', seatCodes.length);
const nextSeat = () => seatCodes[sp++];
const phone = (n) => `09${sfx}${String(n).padStart(3, '0')}`.slice(0, 10);
const guest = async () => { const g = new Client(); const x = await g.post('/public/session'); ok(x.s === 204, 'cấp phiên khách', x); return g; };
const body = (seat, o = {}) => ({ trip_id: T, seat_codes: [seat], pickup_station_id: 3, dropoff_station_id: 6, shuttle_pickup_station_id: null, shuttle_dropoff_station_id: null, passenger_name: 'Khách Thử', phone: phone(1), email: null, note: null, ...o });

// ===== A. GET công khai với tham số xấu: không bao giờ 5xx =====
const nasty = ['', 'abc', '0', '-1', '1.5', '1e3', '99999999999999999999', '9223372036854775807', '9223372036854775808', '1 OR 1=1', "1'--", '%00', '😀', 'x'.repeat(3000), '٣', ' 1', '1 '];
for (const v of nasty) {
  const e = encodeURIComponent(v);
  for (const p of [`/public/trips/${e}/seats`, `/public/trips/${e}/shuttle-stations`, `/public/payment-orders/${e}`, `/public/recruitment-posts/${e}`]) {
    const x = await anon.get(p); safe(x, `GET ${p.slice(0, 60)}`, { s: x.s, t: x.t?.slice(0, 120) });
  }
}
for (const qs of ['', '?date=2026-02-30', `?date=${day(3)}`, `?date=${day(3)}&pickup_station_id=abc&dropoff_station_id=6`, `?date=${day(3)}&pickup_station_id=3&dropoff_station_id=3`, `?date=${day(3)}&pickup_station_id=99999999999999999999&dropoff_station_id=6`,
  `?date=${day(3)}&pickup_station_id=3&dropoff_station_id=6&from_region_id=x&to_region_id=y`, `?date=${encodeURIComponent("2026-12-05' OR '1'='1")}&pickup_station_id=3&dropoff_station_id=6`, `?date=${day(3)}&pickup_station_id=-3&dropoff_station_id=6`, `?date=${day(3)}&pickup_station_id[]=3&dropoff_station_id=6`]) {
  const x = await anon.get(`/public/trips${qs}`); safe(x, `GET /public/trips${qs.slice(0, 70)}`, { s: x.s, t: x.t?.slice(0, 150) });
}
for (const qs of ['', '?from_region_id=x', '?from_region_id=2', '?from_region_id=2&to_region_id=2', '?from_region_id=99999999999999999999&to_region_id=1', '?from_region_id=-1&to_region_id=-2']) {
  const x = await anon.get(`/public/route-stations${qs}`); safe(x, `GET /public/route-stations${qs}`, { s: x.s, t: x.t?.slice(0, 150) });
}
for (const qs of ['', '?phone=0911222333', '?ticket_no=SGCD-1', '?ticket_no=SGCD-1&phone=abc', `?ticket_no=${'A'.repeat(10_000)}&phone=0911222333`, `?ticket_no=${encodeURIComponent("' OR 1=1 --")}&phone=0911222333`, '?order_code=%00&phone=0911222333', '?ticket_no[]=a&phone=1']) {
  const x = await new Client().get(`/public/tickets/lookup${qs}`); safe(x, `GET lookup${qs.slice(0, 50)}`, { s: x.s, t: x.t?.slice(0, 150) });
}
for (const qs of ['?category=zzz', '?category=', '?category[]=office', '?category=office&category=driver']) {
  const x = await anon.get(`/public/recruitment-posts${qs}`); safe(x, `GET recruitment-posts${qs}`, { s: x.s, t: x.t?.slice(0, 150) });
}
r = await anon.get('/public/khong-co-route'); ok(r.s === 404 && shapeOk(r), 'route lạ → 404 đúng dạng', { s: r.s, t: r.t?.slice(0, 100) });
r = await anon.get('/public/site'); ok(r.s === 200 && typeof r.j.max_seats === 'number' && r.j.hold_minutes === 15 && r.j.booking_cutoff_minutes === 60 && Array.isArray(r.j.offices), 'site đủ trường FE cần', r.j);

// ===== B. POST /public/bookings đầu vào sai =====
const g0 = await guest();
const bad = async (m, b, expect) => { const x = await g0.post('/public/bookings', b); ok(x.s === expect && shapeOk(x), `bookings ${m} → ${expect}`, { s: x.s, j: x.j }); return x; };
await bad('thiếu trip_id', (() => { const b = body(nextSeat()); delete b.trip_id; return b; })(), 422);
await bad('thiếu seat_codes', (() => { const b = body('A1'); delete b.seat_codes; return b; })(), 422);
await bad('seat_codes rỗng', body('A1', { seat_codes: [] }), 422);
await bad('seat_codes là chuỗi', body('A1', { seat_codes: 'A1' }), 422);
await bad('seat_codes chứa số', body('A1', { seat_codes: [1] }), 422);
await bad('seat_codes toàn khoảng trắng', body('A1', { seat_codes: ['  '] }), 422);
await bad('quá max_seats', body('A1', { seat_codes: seatCodes.slice(0, 12) }), 422);
await bad('trip_id là chuỗi', body('A1', { trip_id: 'abc' }), 422);
await bad('trip_id âm', body('A1', { trip_id: -5 }), 422);
await bad('trip_id số thực', body('A1', { trip_id: 1.5 }), 422);
await bad('trip_id quá lớn', body('A1', { trip_id: 99999999999999999999 }), 422);
await bad('pickup_station_id thiếu', (() => { const b = body('A1'); delete b.pickup_station_id; return b; })(), 422);
await bad('pickup = dropoff', body(nextSeat(), { pickup_station_id: 3, dropoff_station_id: 3 }), 422);
await bad('điểm đón không thuộc chuyến', body(nextSeat(), { pickup_station_id: 5 }), 422);
await bad('điểm đón sau điểm trả', body(nextSeat(), { pickup_station_id: 6, dropoff_station_id: 3 }), 422);
await bad('trạm không tồn tại', body(nextSeat(), { pickup_station_id: 987654 }), 422);
await bad('tên rỗng', body(nextSeat(), { passenger_name: '   ' }), 422);
await bad('tên thiếu', (() => { const b = body('A1'); delete b.passenger_name; return b; })(), 422);
await bad('tên quá dài', body(nextSeat(), { passenger_name: 'x'.repeat(201) }), 422);
await bad('tên là số', body(nextSeat(), { passenger_name: 123 }), 422);
await bad('SĐT chữ', body(nextSeat(), { phone: 'abc' }), 422);
await bad('SĐT quá ngắn', body(nextSeat(), { phone: '0911' }), 422);
await bad('SĐT quá dài', body(nextSeat(), { phone: '0'.repeat(30) }), 422);
await bad('SĐT null', body(nextSeat(), { phone: null }), 422);
await bad('email sai', body(nextSeat(), { email: 'khong-phai-email' }), 422);
await bad('ghi chú > 500', body(nextSeat(), { note: 'n'.repeat(501) }), 422);
await bad('shuttle là chuỗi', body(nextSeat(), { shuttle_pickup_station_id: 'abc' }), 422);
await bad('shuttle âm', body(nextSeat(), { shuttle_pickup_station_id: -2 }), 422);
await bad('shuttle trùng điểm chính', body(nextSeat(), { shuttle_pickup_station_id: 3 }), 422);
await bad('shuttle là trạm cuối', body(nextSeat(), { shuttle_dropoff_station_id: 6 }), 422);
await bad('shuttle không thuộc chuyến', body(nextSeat(), { shuttle_pickup_station_id: 5 }), 422);
await bad('ghế không tồn tại', body('ZZ99'), 422);
{ const x = await g0.post('/public/bookings', [1, 2, 3]); ok(x.s >= 400 && x.s < 500 && shapeOk(x), 'body là mảng → 4xx', { s: x.s, j: x.j }); }
{ const x = await g0.call('POST', '/public/bookings', '{not json', {}, true); ok(x.s === 400 && shapeOk(x), 'JSON hỏng → 400 đúng dạng', { s: x.s, t: x.t.slice(0, 120) }); }
{ const x = await g0.call('POST', '/public/bookings', '', {}, true); ok(x.s >= 400 && x.s < 500 && shapeOk(x), 'body rỗng → 4xx', { s: x.s, t: x.t.slice(0, 120) }); }
{ const x = await g0.call('POST', '/public/bookings', JSON.stringify(body('A1', { note: 'x'.repeat(2_000_000) })), {}, true); ok(x.s === 413 || (x.s >= 400 && x.s < 500), 'body 2MB → bị từ chối', { s: x.s }); }
{ const x = await g0.call('POST', '/public/bookings', 'a=1', { 'Content-Type': 'text/plain' }, true); ok(x.s >= 400 && x.s < 500 && shapeOk(x), 'Content-Type lạ → 4xx', { s: x.s, t: x.t.slice(0, 120) }); }
ok(q1(`SELECT count(*) FROM payment_orders WHERE contact_phone IN ('${phone(1)}')`) === '0', 'mọi yêu cầu sai không tạo đơn nào');

// SĐT định dạng khác nhau: được chuẩn hoá, tra cứu được
const g1 = await guest();
const s1 = nextSeat();
r = await g1.post('/public/bookings', body(s1, { phone: `+84 ${phone(7).slice(1, 4)} ${phone(7).slice(4, 7)} ${phone(7).slice(7)}`, passenger_name: '  Nguyễn Văn A 😀 <b>x</b>  ', email: 'a@b.vn', note: 'ghi chú' }));
ok(r.s === 201 && r.j.passenger_name.startsWith('Nguyễn Văn A') && r.j.phone.includes('****'), 'SĐT +84 có khoảng trắng được chấp nhận; tên unicode giữ nguyên', r);
const t1 = r.j?.ticket_no;
r = await new Client().get(`/public/tickets/lookup?ticket_no=${t1}&phone=${phone(7)}`);
ok(r.s === 200 && r.j.ticket_no === t1 && r.j.seat_codes[0] === s1, 'tra cứu bằng SĐT dạng 0xxxxxxxxx khớp đơn nhập +84', r);
r = await new Client().get(`/public/tickets/lookup?ticket_no=${t1.toLowerCase()}&phone=${phone(7)}`);
ok(r.s === 200, 'mã vé không phân biệt hoa thường', r);

await rotate();
// ===== C. Đua nhau =====
{
  const seat = nextSeat();
  const gs = await Promise.all([1, 2, 3, 4, 5].map(() => guest()));
  const rs = await Promise.all(gs.map((g, i) => g.post('/public/bookings', body(seat, { phone: phone(20 + i) }))));
  const wins = rs.filter((x) => x.s === 201), lost = rs.filter((x) => x.s === 409 && code(x) === 'SEAT_TAKEN');
  ok(wins.length === 1 && lost.length === 4 && rs.every((x) => x.s < 500), '5 khách cùng đặt 1 ghế: đúng 1 thắng, 4 SEAT_TAKEN', rs.map((x) => [x.s, code(x)]));
  ok(q1(`SELECT count(*) FROM trip_seats WHERE trip_id = ${T} AND seat_code = '${seat}' AND ticket_id IS NOT NULL`) === '1', 'DB: ghế chỉ gắn 1 vé');
  const seats5 = [nextSeat(), nextSeat(), nextSeat(), nextSeat(), nextSeat()];
  const gs2 = await Promise.all(seats5.map(() => guest()));
  const rs2 = await Promise.all(gs2.map((g, i) => g.post('/public/bookings', body(seats5[i], { phone: phone(30 + i) }))));
  ok(rs2.every((x) => x.s === 201), '5 khách đặt 5 ghế khác nhau cùng lúc: đều thành công', rs2.map((x) => [x.s, code(x)]));
}
{
  // một phiên bấm đúp (hai yêu cầu song song, cùng ghế)
  const g = await guest(); const seat = nextSeat();
  const rs = await Promise.all([g.post('/public/bookings', body(seat, { phone: phone(40) })), g.post('/public/bookings', body(seat, { phone: phone(40) }))]);
  ok(rs.every((x) => x.s < 500 && shapeOk(x)) && rs.filter((x) => x.s === 201).length === 1, 'bấm đúp cùng ghế: đúng 1 đơn, không 5xx', rs.map((x) => [x.s, code(x)]));
  ok(q1(`SELECT count(*) FROM tickets t JOIN trip_seats s ON s.ticket_id = t.id WHERE s.trip_id = ${T} AND s.seat_code = '${seat}' AND t.status = 'hold'`) === '1', 'DB: một vé hold trên ghế');
  // hai yêu cầu song song, hai ghế khác nhau cùng phiên: chỉ còn tối đa 1 đơn chờ
  const g2 = await guest(); const sa = nextSeat(), sb = nextSeat();
  const rs2 = await Promise.all([g2.post('/public/bookings', body(sa, { phone: phone(41) })), g2.post('/public/bookings', body(sb, { phone: phone(41) }))]);
  ok(rs2.every((x) => x.s < 500 && shapeOk(x)), 'hai ghế song song cùng phiên: không 5xx', rs2.map((x) => [x.s, code(x)]));
  const open = q1(`SELECT count(*) FROM payment_orders o WHERE o.status = 'awaiting_payment' AND o.contact_phone = '${phone(41)}'`);
  ok(Number(open) <= 1, 'mỗi phiên tối đa 1 đơn chờ', open);
}

// ===== D. Đặt lại: đơn cũ bị thay, ghế cũ nhả =====
{
  const g = await guest(); const sa = nextSeat(), sb = nextSeat();
  r = await g.post('/public/bookings', body(sa, { phone: phone(50) })); ok(r.s === 201, 'đặt lần 1', r);
  const o1 = r.j?.order_code;
  r = await g.post('/public/bookings', body(sb, { phone: phone(50) })); ok(r.s === 201 && r.j.seat_codes[0] === sb, 'đặt lần 2 thay đơn cũ (không kẹt ORDER_PENDING)', r);
  ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${o1}'`) === 'cancelled', 'đơn cũ → cancelled');
  r = await g.get(`/public/trips/${T}/seats`);
  ok(r.j.find((s) => s.code === sa).taken === false && r.j.find((s) => s.code === sb).taken === true, 'ghế đơn cũ đã nhả, ghế đơn mới đã giữ', r.j.filter((s) => [sa, sb].includes(s.code)));
  // đơn đã trả thì không bị thay
  const o2 = q1(`SELECT order_code FROM payment_orders WHERE contact_phone = '${phone(50)}' AND status = 'awaiting_payment'`);
  const amt = Number(q1(`SELECT total_amount_vnd FROM payment_orders WHERE order_code = '${o2}'`));
  r = await g.post(`/public/payment-orders/${o2}/pay`); ok(r.s === 200, 'bắt đầu thanh toán đơn thay thế', r);
  const ref = q1(`SELECT merchant_ref FROM payment_transactions t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${o2}' ORDER BY t.id DESC LIMIT 1`);
  r = await anon.get(`/payments/vnpay/ipn?${ipnQuery(ref, amt)}`); ok(r.s === 200 && r.j?.RspCode === '00', 'IPN đơn thay thế', r.j);
  r = await g.post('/public/bookings', body(nextSeat(), { phone: phone(50) }));
  ok(r.s === 201 && q1(`SELECT status FROM payment_orders WHERE order_code = '${o2}'`) === 'paid', 'đơn đã thanh toán KHÔNG bị hủy khi đặt thêm', { s: r.s, st: q1(`SELECT status FROM payment_orders WHERE order_code = '${o2}'`) });
}

await rotate();
// ===== E. Nhân viên bán tại quầy vé web đang chờ =====
{
  const g = await guest(); const seat = nextSeat();
  r = await g.post('/public/bookings', body(seat, { phone: phone(60) })); ok(r.s === 201, 'khách đặt vé web', r);
  const oc = r.j.order_code, tid = q1(`SELECT t.id FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${oc}'`);
  const amt = Number(q1(`SELECT total_amount_vnd FROM payment_orders WHERE order_code = '${oc}'`));
  r = await g.post(`/public/payment-orders/${oc}/pay`); ok(r.s === 200, 'khách mở cổng thanh toán (giao dịch đang mở)', r);
  const ref = q1(`SELECT merchant_ref FROM payment_transactions t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${oc}' ORDER BY t.id DESC LIMIT 1`);
  r = await admin.post(`/booking/trips/${T}/cancel-seats`, { seat_codes: [seat], reason: 'thử' });
  ok(r.s === 409 && code(r) === 'ONLINE_HOLD', 'nhân viên không hủy được vé web đang chờ (R14)', r);
  psql(`UPDATE trips SET vehicle_id = (SELECT id FROM vehicles WHERE vehicle_type_id = trips.vehicle_type_id LIMIT 1) WHERE id = ${T} AND vehicle_id IS NULL`);
  r = await admin.post(`/booking/tickets/${tid}/sell`, { payment_method: 'Tiền mặt' });
  ok(r.s === 200 && q1(`SELECT status FROM tickets WHERE id = ${tid}`) === 'sold', 'nhân viên bán (thu tiền tại quầy) được vé web đang chờ', r);
  ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${oc}'`) === 'paid', 'đơn → paid sau khi bán tại quầy');
  ok(q1(`SELECT string_agg(t.status, ',') FROM payment_transactions t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${oc}'`) === 'cancelled', 'giao dịch VNPAY đang mở bị hủy');
  r = await anon.get(`/payments/vnpay/ipn?${ipnQuery(ref, amt)}`);
  ok(r.s === 200 && ['00', '02'].includes(r.j?.RspCode), 'IPN về muộn sau bán tại quầy được xử lý (không lỗi)', r.j);
  ok(Number(q1(`SELECT count(*) FROM payment_refunds f JOIN payment_transactions t ON t.id = f.payment_txn_id JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${oc}'`)) >= 1, 'tiền VNPAY về sau bán tại quầy → có yêu cầu hoàn tiền');
  r = await anon.get(`/public/tickets/lookup?ticket_no=${q1(`SELECT ticket_no FROM tickets WHERE id = ${tid}`)}&phone=${phone(60)}`);
  ok(r.s === 200 && r.j.status === 'sold' && r.j.hold_until === null, 'tra cứu: vé đã bán, không còn hạn giữ', r.j);
  r = await admin.post(`/booking/tickets/${tid}/sell`, { payment_method: 'Tiền mặt' });
  ok(r.s === 409 && shapeOk(r), 'bán lần hai → 409', r);
}

await rotate();
// ===== F. Hết hạn giữ chỗ (job tự thu hồi) =====
{
  const g = await guest(); const seat = nextSeat();
  r = await g.post('/public/bookings', body(seat, { phone: phone(70) })); ok(r.s === 201, 'đặt để chờ hết hạn', r);
  const oc = r.j.order_code;
  psql(`UPDATE tickets SET hold_expires_at = now() - interval '1 minute' WHERE payment_order_id = (SELECT id FROM payment_orders WHERE order_code = '${oc}')`);
  ok(await until(() => q1(`SELECT status FROM payment_orders WHERE order_code = '${oc}'`) === 'expired', 20_000), 'job: đơn hết hạn → expired');
  r = await g.get(`/public/trips/${T}/seats`); ok(r.j.find((s) => s.code === seat).taken === false, 'ghế nhả sau hết hạn');
  r = await new Client().get(`/public/tickets/lookup?ticket_no=${q1(`SELECT t.ticket_no FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${oc}'`)}&phone=${phone(70)}`);
  ok(r.s === 200 && r.j.status === 'cancelled', 'tra cứu vé hết hạn: cancelled', r.j);
  r = await g.post('/public/bookings', body(seat, { phone: phone(70) })); ok(r.s === 201, 'đặt lại đúng ghế vừa hết hạn', r);
}

// ===== G. Đóng bán / chuyến không còn / tắt đặt online =====
{
  const gd = await guest();
  const soon = await mkTrip(day(0), new Date(Date.now() + 30 * 60_000 + 7 * 3_600_000).toISOString().slice(11, 16), `SOON-${sfx}`); // giờ chạy sau 30 phút theo giờ VN (UTC+7)
  r = await gd.post('/public/bookings', body('A1', { trip_id: soon, phone: phone(80) }));
  ok(r.s === 409 && ['ONLINE_CLOSED', 'TRIP_CLOSED'].includes(code(r)), 'chuyến sắp chạy (trong mốc đóng bán) → 409 đóng bán', r);
  const old = await mkTrip(day(3), '10:00', `CXL-${sfx}`);
  psql(`UPDATE trips SET status = 'cancelled', cancel_reason = 'thử', cancelled_at = now(), cancelled_by = (SELECT user_id FROM users WHERE username = 'admin') WHERE id = ${old}`);
  r = await gd.post('/public/bookings', body('A1', { trip_id: old, phone: phone(81) })); ok(r.s === 409 && code(r) === 'TRIP_CLOSED', 'chuyến đã hủy → 409 TRIP_CLOSED', r);
  r = await gd.get(`/public/trips/${old}/seats`); ok(r.s === 409 && code(r) === 'TRIP_CLOSED', 'xem ghế chuyến đã hủy → 409 TRIP_CLOSED', r);
  r = await gd.get(`/public/trips/${old}/shuttle-stations`); ok(r.s === 409 && code(r) === 'TRIP_CLOSED', 'trung chuyển chuyến đã hủy → 409', r);
  r = await anon.get(`/public/trips?from_region_id=2&to_region_id=5&date=${day(3)}&pickup_station_id=3&dropoff_station_id=6`);
  ok(r.s === 200 && Array.isArray(r.j) && r.j.length > 0 && !r.j.some((t) => t.id === old), 'chuyến đã hủy không có trong danh sách tìm (danh sách không rỗng)', { s: r.s, ids: Array.isArray(r.j) ? r.j.map((t) => t.id) : r.j });
  psql(`UPDATE app_settings SET value = 'false' WHERE key = 'online_payment_enabled'`);
  r = await gd.post('/public/bookings', body(nextSeat(), { phone: phone(82) })); ok(r.s === 503 && code(r) === 'UNAVAILABLE' && shapeOk(r), 'tắt đặt online → 503 UNAVAILABLE', r);
  r = await anon.get('/public/site'); ok(r.s === 200 && r.j.online_payment_enabled === false, 'site báo online_payment_enabled = false', r.j);
  psql(`UPDATE app_settings SET value = 'true' WHERE key = 'online_payment_enabled'`);
}

await rotate();
// ===== H. Cookie giả / hỏng / hết hạn =====
{
  const g = new Client(); g.cookie = 'hn_guest=khong-hop-le';
  r = await g.post('/public/bookings', body(nextSeat(), { phone: phone(90) }));
  ok(r.s < 500 && shapeOk(r), 'cookie hn_guest rác không gây 5xx', { s: r.s, j: r.j });
  const g2 = new Client(); g2.cookie = 'hn_guest=' + 'a'.repeat(5000);
  r = await g2.post('/public/bookings', body(nextSeat(), { phone: phone(91) }));
  ok(r.s < 500 && shapeOk(r), 'cookie rất dài không gây 5xx', { s: r.s });
  const g3 = new Client(); // không cookie, không gọi site trước
  r = await g3.post('/public/bookings', body(nextSeat(), { phone: phone(92) }));
  ok(r.s === 201 && g3.cookie.startsWith('hn_guest='), 'không có phiên: /public/bookings tự cấp phiên', { s: r.s, c: g3.cookie });
  r = await g3.get(`/public/payment-orders/${r.j?.order_code}`); ok(r.s === 200, 'chủ phiên đọc được đơn bằng cookie vừa cấp', r);
}

// ===== I. Giới hạn thử tra cứu =====
{
  const lk = new Client();
  let last;
  for (let i = 0; i < 25; i++) last = await lk.get(`/public/tickets/lookup?ticket_no=SGCD-99999&phone=0900000000`);
  ok(last.s === 429 && shapeOk(last), 'dò mã vé sai nhiều lần → 429 đúng dạng', { s: last.s, j: last.j });
  r = await new Client().get(`/public/tickets/lookup?ticket_no=SGCD-99999&phone=0900000000`);
  ok(r.s === 429, 'khóa theo mã vé: IP khác dò cùng mã cũng bị chặn', { s: r.s });
  r = await new Client().get(`/public/tickets/lookup?ticket_no=SGCD-88888&phone=0900000000`);
  ok(r.s === 404, 'IP khác, mã vé khác: tra cứu bình thường (404)', { s: r.s });
}

await rotate();
// ===== J. Đơn: đọc / hủy / thanh toán sai =====
{
  const g = await guest(), other = await guest();
  r = await g.post('/public/bookings', body(nextSeat(), { phone: phone(95) })); ok(r.s === 201, 'đặt vé', r);
  const oc = r.j.order_code;
  const amt = Number(q1(`SELECT total_amount_vnd FROM payment_orders WHERE order_code = '${oc}'`));
  r = await other.post(`/public/payment-orders/${oc}/cancel`); ok(r.s === 404, 'hủy đơn người khác → 404', r);
  r = await other.post(`/public/payment-orders/${oc}/pay`); ok(r.s === 404, 'trả đơn người khác → 404', r);
  r = await other.get(`/public/payment-orders/${oc}`); ok(r.s === 404, 'đọc đơn người khác không SĐT → 404', r);
  r = await g.post(`/public/payment-orders/${oc}/cancel`); ok(r.s === 200 && r.j.status === 'cancelled', 'chủ hủy đơn', r);
  r = await g.post(`/public/payment-orders/${oc}/cancel`); ok(r.s === 409 && code(r) === 'ORDER_CLOSED', 'hủy lần hai → 409 ORDER_CLOSED', r);
  r = await g.post(`/public/payment-orders/${oc}/pay`); ok(r.s === 409 && shapeOk(r), 'trả đơn đã hủy → 409', r);
  r = await anon.get(`/payments/vnpay/ipn?${ipnQuery(`${oc}T1`, amt).replace(/vnp_SecureHash=\w+/, 'vnp_SecureHash=deadbeef')}`); ok(r.s === 200 && r.j?.RspCode === '97', 'IPN chữ ký sai → 97', r.j);
  r = await anon.get('/payments/vnpay/ipn'); ok(r.s === 200 && r.j?.RspCode === '97', 'IPN không tham số → 97', r.j);
  r = await anon.get(`/payments/vnpay/ipn?${ipnQuery('KHONGCODON', 1000)}`); ok(r.s === 200 && r.j?.RspCode === '01', 'IPN đơn lạ → 01', r.j);
}

// ===== K. Admin cài đặt trang khách: đúng hợp đồng màn SiteSettingsPage của FE =====
{
  const keys = ['hotline', 'email', 'company_name', 'slogan', 'max_seats', 'online_payment_enabled', 'online_booking_cutoff_minutes', 'online_max_open_orders_per_ip', 'online_max_orders_per_ip_per_hour', 'online_captcha_enabled', 'online_hold_minutes', 'online_min_hold_minutes'];
  r = await anon.get('/admin/site-settings'); ok(r.s === 401 && shapeOk(r), 'cài đặt: chưa đăng nhập → 401', r);
  r = await admin.get('/admin/site-settings');
  ok(r.s === 200 && keys.every((k) => k in r.j), 'GET cài đặt đủ trường FE đọc', { missing: keys.filter((k) => !(k in (r.j ?? {}))) });
  ok(r.j?.online_hold_minutes === 15 && r.j?.online_min_hold_minutes === 5, 'hạn giữ 15 phút, tối thiểu 5 (chỉ đọc)', r.j);
  const cur = r.j;
  const fe = (o = {}) => ({ hotline: '1900 6067', email: 'a@b.vn', company_name: 'Nhà xe Huệ Nghĩa', slogan: 'x', max_seats: 10, online_payment_enabled: true, online_booking_cutoff_minutes: 120, online_max_open_orders_per_ip: 3, online_max_orders_per_ip_per_hour: 10, online_captcha_enabled: false, ...o });
  r = await admin.call('PUT', '/admin/site-settings', fe());
  ok(r.s === 200 && keys.every((k) => k in r.j) && r.j.online_booking_cutoff_minutes === 120 && r.j.online_captcha_enabled === false && r.j.online_hold_minutes === 15, 'PUT đúng body FE → 200, trả cài đặt sau lưu', r);
  r = await anon.get('/public/site'); ok(r.j.booking_cutoff_minutes === 120 && r.j.hotline === '1900 6067', 'trang khách thấy cài đặt vừa lưu', r.j);
  for (const [m, o] of [['max_seats = 0', { max_seats: 0 }], ['max_seats = 61', { max_seats: 61 }], ['max_seats chữ', { max_seats: 'x' }], ['cutoff âm', { online_booking_cutoff_minutes: -1 }], ['cutoff quá lớn', { online_booking_cutoff_minutes: 99999999 }], ['open_orders = 0', { online_max_open_orders_per_ip: 0 }], ['per_hour thực', { online_max_orders_per_ip_per_hour: 1.5 }], ['captcha là chuỗi', { online_captcha_enabled: 'yes' }], ['email sai', { email: 'khong-hop-le' }], ['hotline quá dài', { hotline: 'x'.repeat(500) }]]) {
    const x = await admin.call('PUT', '/admin/site-settings', fe(o)); ok(x.s === 422 && shapeOk(x), `PUT cài đặt sai (${m}) → 422`, { s: x.s, j: x.j });
  }
  r = await admin.call('PUT', '/admin/site-settings', fe({ hotline: '', email: '', slogan: '' })); ok(r.s === 200, 'PUT xóa trống hotline / email / slogan được', r);
  r = await admin.call('PUT', '/admin/site-settings', {}); ok(r.s === 200 || r.s === 422, 'PUT body rỗng: không 5xx', { s: r.s });
  // khôi phục để sweep khác không bị ảnh hưởng
  await admin.call('PUT', '/admin/site-settings', { hotline: cur.hotline ?? '', email: cur.email ?? '', company_name: cur.company_name ?? '', slogan: cur.slogan ?? '', max_seats: cur.max_seats, online_payment_enabled: cur.online_payment_enabled, online_booking_cutoff_minutes: cur.online_booking_cutoff_minutes, online_max_open_orders_per_ip: cur.online_max_open_orders_per_ip, online_max_orders_per_ip_per_hour: cur.online_max_orders_per_ip_per_hour, online_captcha_enabled: cur.online_captcha_enabled });
}

console.log(`\nfe-errors-sweep: ${pass} đạt, ${fail} lỗi`);
await admin.post('/auth/logout');
