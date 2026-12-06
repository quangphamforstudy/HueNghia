// Quét tài khoản khách (BACKEND_TODO C35), tin Zalo ZNS (C36) và điểm dừng cho khách (C34): OTP, đăng ký, đăng nhập, quên mật khẩu, đặt vé bắt buộc đăng nhập,
// chủ đơn, tin vé Zalo (hàng đợi, gửi lại, lỗi), quản trị (khóa / mở / buộc đặt lại / đổi SĐT).
// CHỈ chạy trên DB test nhân bản. API phải chạy với: ZALO_ZNS_MODE=mock ZALO_MOCK_OTP=123456 CUSTOMER_OTP_RESEND_SEC=1 ZALO_JOB_MS=1000 ZALO_MOCK_FAIL_PHONES=0900000404
//   VNPAY_SANDBOX_HASH_SECRET=testsecret_c32_0123456789 VNPAY_SANDBOX_TMN_CODE=TESTTMN1 PUBLIC_WEB_URL=http://web.test
//   API=http://localhost:8092/api TEST_DB=huenghia_clean_test npm run test:customer
import { execSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

const B = process.env.API ?? 'http://localhost:8092/api';
const DB = process.env.TEST_DB ?? 'huenghia_c32';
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

const sfx = Date.now().toString().slice(-5);
let ipSeq = 0;
class Client {
  jar = {};
  constructor(ip) { this.ip = ip ?? `10.${Number(sfx.slice(0, 3)) % 250}.${Number(sfx.slice(3)) % 250}.${++ipSeq}`; }
  get cookie() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); }
  async call(method, path, body) {
    const res = await fetch(B + path, { method, redirect: 'manual', headers: { 'X-Forwarded-For': this.ip, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) { const kv = c.split(';')[0]; const i = kv.indexOf('='); this.jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j, h: res.headers, set };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b ?? {});
  put = (p, b) => this.call('PUT', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
}
const phoneNo = (n) => `09${sfx}${String(n).padStart(3, '0')}`.slice(0, 10);
const PW = 'Test12345';
const OTP = '123456';
/** Đăng ký nhanh một khách (OTP cố định). Trả client đã đăng nhập. */
async function newCustomer(n, name = `Khách ${n}`) {
  const c = new Client();
  let r = await c.post('/customer/auth/otp', { phone: phoneNo(n), purpose: 'register' });
  ok(r.s === 200, `otp register ${n}`, r);
  r = await c.post('/customer/auth/register', { phone: phoneNo(n), otp: OTP, full_name: name, password: PW, consent: true });
  ok(r.s === 201, `đăng ký khách ${n}`, r);
  return c;
}

// ---------- chữ ký IPN ----------
const hmac = (d) => createHmac('sha512', SECRET).update(Buffer.from(d, 'utf-8')).digest('hex');
const enc = (v) => encodeURIComponent(v).replace(/%20/g, '+');
const signData = (p) => Object.keys(p).filter((k) => k !== 'vnp_SecureHash' && p[k] !== '' && p[k] != null).sort().map((k) => `${enc(k)}=${enc(String(p[k]))}`).join('&');
const ipnQuery = (ref, amount) => {
  const p = { vnp_TmnCode: TMN, vnp_Amount: String(amount * 100), vnp_BankCode: 'NCB', vnp_CardType: 'ATM', vnp_OrderInfo: 'Thanh toan', vnp_PayDate: '20261204210000', vnp_ResponseCode: '00', vnp_TransactionNo: String(Date.now()).slice(-8) + Math.floor(Math.random() * 90 + 10), vnp_TransactionStatus: '00', vnp_TxnRef: ref };
  return `${signData(p)}&vnp_SecureHash=${hmac(signData(p))}`;
};
const anon = new Client('10.250.250.250');

// ---------- dữ liệu thử ----------
const admin = new Client('10.250.250.251');
psql("UPDATE users SET must_change_password = false, failed_login_count = 0, failed_login_locked_at = NULL WHERE username = 'admin'; DELETE FROM user_sessions WHERE user_id = (SELECT user_id FROM users WHERE username = 'admin')");
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập', r);
psql(`INSERT INTO station_prices (from_station_id, to_station_id, vehicle_type_id, price) VALUES (3, 2, 2, 100000) ON CONFLICT DO NOTHING;
      UPDATE app_settings SET value = '50' WHERE key = 'online_max_open_orders_per_ip';
      UPDATE app_settings SET value = '200' WHERE key = 'online_max_orders_per_ip_per_hour';
      UPDATE app_settings SET value = '60' WHERE key = 'online_booking_cutoff_minutes';
      UPDATE app_settings SET value = 'true' WHERE key = 'online_payment_enabled'`);
const tpl = q1(`SELECT direction_id || '|' || route_id FROM trips WHERE id = 4`).split('|');
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t0 = await admin.post('/admin/trips', { direction_id: Number(tpl[0]), route_id: Number(tpl[1]), from_station_id: 3, to_station_id: 6, depart_time: '11:00', depart_date: day(3), vehicle_type_id: 2, name: `CUS-${sfx}`, pickup_station_ids: [2] });
ok(t0.s === 201 || t0.s === 200, 'tạo phơi thử', t0);
const T = t0.j?.id ?? t0.j?.trip_id;
const seats = (await anon.get(`/public/trips/${T}/seats?pickup_station_id=3&dropoff_station_id=6`)).j.map((s) => s.code);
let sI = 0;
const nextSeat = () => seats[sI++];
const book = (c, n, o = {}) => c.post('/public/bookings', { trip_id: T, seat_codes: [nextSeat()], pickup_station_id: 3, dropoff_station_id: 6, passenger_name: `Khách ${n}`, ...o });

// ===== C34: điểm dừng công khai =====
r = await anon.get('/public/stop-stations?station_id=3');
ok(r.s === 200 && Array.isArray(r.j) && r.j.every((x) => typeof x.id === 'number' && x.name && typeof x.address === 'string' && x.hotline === undefined), 'stop-stations: [{id,name,address}] không lộ hotline', r.j);
r = await anon.get('/public/stop-stations?station_id=abc');
ok(r.s === 422, 'stop-stations: station_id sai → 422', r);
const stop3 = (await anon.get('/public/stop-stations?station_id=3')).j[0];

// ===== OTP =====
const c1 = new Client();
r = await c1.post('/customer/auth/otp', { phone: '123', purpose: 'register' });
ok(r.s === 422, 'otp: SĐT sai → 422', r);
r = await c1.post('/customer/auth/otp', { phone: phoneNo(1), purpose: 'khac' });
ok(r.s === 422, 'otp: purpose sai → 422', r);
r = await c1.post('/customer/auth/otp', { phone: phoneNo(1), purpose: 'register' });
ok(r.s === 200 && r.j.resend_after_sec === 1 && r.j.expires_in_sec === 300, 'otp register → { resend_after_sec, expires_in_sec }', r);
ok(q1(`SELECT count(*) FROM customer_otps WHERE phone = '${phoneNo(1)}' AND code_hash = '${OTP}'`) === '0' && q1(`SELECT length(code_hash) FROM customer_otps WHERE phone = '${phoneNo(1)}'`) === '64', 'OTP chỉ lưu băm sha256, không lưu mã thô');
r = await c1.post('/customer/auth/otp', { phone: phoneNo(1), purpose: 'register' });
ok(r.s === 429 && code(r) === 'RATE_LIMITED' && r.j.error.retry_after_sec >= 1, 'otp gửi lại quá nhanh → 429 RATE_LIMITED + retry_after_sec', r);
r = await c1.post('/customer/auth/otp', { phone: '0900000404', purpose: 'register' });
ok(r.s === 422 && code(r) === 'ZALO_UNAVAILABLE', 'otp: số không có Zalo → 422 ZALO_UNAVAILABLE', r);
ok(q1("SELECT count(*) FROM zalo_messages WHERE kind = 'otp' AND phone = '0900000404' AND status = 'failed' AND error_code = '-118'") !== '0', 'nhật ký zalo_messages ghi tin OTP lỗi (không lưu nội dung)');

// ===== Đăng ký =====
r = await c1.post('/customer/auth/register', { phone: phoneNo(1), otp: '000000', full_name: 'A', password: PW, consent: true });
ok(r.s === 400 && code(r) === 'OTP_INVALID' && r.j.error.attempts_left === 4, 'đăng ký: OTP sai → 400 OTP_INVALID, còn 4 lần', r);
r = await c1.post('/customer/auth/register', { phone: phoneNo(1), otp: OTP, full_name: 'A', password: 'abcdefgh', consent: true });
ok(r.s === 422 && code(r) === 'WEAK_PASSWORD', 'đăng ký: mật khẩu không có số → 422 WEAK_PASSWORD', r);
r = await c1.post('/customer/auth/register', { phone: phoneNo(1), otp: OTP, full_name: 'A', password: PW, consent: false });
ok(r.s === 422 && code(r) === 'CONSENT_REQUIRED', 'đăng ký: chưa đồng ý → 422 CONSENT_REQUIRED', r);
r = await c1.post('/customer/auth/register', { phone: phoneNo(1), otp: OTP, full_name: '  ', password: PW, consent: true });
ok(r.s === 422, 'đăng ký: tên trống → 422', r);
r = await c1.post('/customer/auth/register', { phone: phoneNo(1), otp: OTP, full_name: 'Khách Một', password: PW, consent: true });
ok(r.s === 201 && r.j.phone === phoneNo(1) && r.j.full_name === 'Khách Một' && /^KH\d+/.test(r.j.customer_code) && r.j.phone_verified_at && typeof r.j.customer_id === 'number', 'đăng ký đúng → 201 + hồ sơ', r);
ok(r.set.some((c) => c.startsWith('hn_customer=') && /HttpOnly/i.test(c)), 'cookie hn_customer HttpOnly (khác hn_session / hn_guest)', r.set);
r = await c1.get('/customer/me');
ok(r.s === 200 && r.j.phone === phoneNo(1) && r.j.email === null, 'GET /customer/me', r);
ok(q1(`SELECT count(*) FROM customer_accounts a JOIN customers c ON c.id = a.customer_id WHERE c.phone = '${phoneNo(1)}' AND a.consent_at IS NOT NULL AND a.password_hash LIKE '$argon2%'`) === '1', 'tài khoản gắn customers, mật khẩu băm argon2, có consent_at');
r = await new Client().post('/customer/auth/register', { phone: phoneNo(1), otp: OTP, full_name: 'A', password: PW, consent: true });
ok(r.s === 409 && code(r) === 'PHONE_REGISTERED', 'đăng ký lại cùng SĐT → 409 PHONE_REGISTERED', r);
r = await new Client().post('/customer/auth/otp', { phone: phoneNo(1), purpose: 'register' });
ok(r.s === 409 && code(r) === 'PHONE_REGISTERED', 'otp register cho SĐT đã đăng ký → 409', r);
// khách đã có hồ sơ từ vé quầy: đăng ký dùng lại bản ghi customers
psql(`INSERT INTO customers (customer_code, phone, full_name) VALUES ('KH' || lpad(nextval('customer_code_seq')::text, 4, '0'), '${phoneNo(2)}', 'Khách Quầy')`);
const old = q1(`SELECT id FROM customers WHERE phone = '${phoneNo(2)}'`);
const c2 = await newCustomer(2);
ok(q1(`SELECT customer_id FROM customer_accounts WHERE customer_id = ${old}`) === old && q1(`SELECT count(*) FROM customers WHERE phone = '${phoneNo(2)}'`) === '1', 'đăng ký dùng lại customers của vé quầy (không tạo trùng)');

// OTP hết hạn, sai nhiều lần
const c3 = new Client();
await c3.post('/customer/auth/otp', { phone: phoneNo(3), purpose: 'register' });
psql(`UPDATE customer_otps SET expires_at = now() - interval '1 minute' WHERE phone = '${phoneNo(3)}'`);
r = await c3.post('/customer/auth/register', { phone: phoneNo(3), otp: OTP, full_name: 'C3', password: PW, consent: true });
ok(r.s === 410 && code(r) === 'OTP_EXPIRED', 'OTP hết hạn → 410 OTP_EXPIRED', r);
await sleep(1200);
await c3.post('/customer/auth/otp', { phone: phoneNo(3), purpose: 'register' });
let last;
for (let i = 0; i < 5; i++) last = await c3.post('/customer/auth/register', { phone: phoneNo(3), otp: '111111', full_name: 'C3', password: PW, consent: true });
ok(last.s === 400 && last.j.error.attempts_left === 0, 'sai 5 lần → hết lượt', last);
r = await c3.post('/customer/auth/register', { phone: phoneNo(3), otp: OTP, full_name: 'C3', password: PW, consent: true });
ok(r.s === 400 && code(r) === 'OTP_INVALID', 'mã đã bị hủy: nhập đúng cũng không được', r);

// ===== Đăng nhập =====
const lg = new Client();
r = await lg.post('/customer/auth/login', { phone: phoneNo(1), password: 'SaiMatKhau1' });
const wrongPw = r;
r = await lg.post('/customer/auth/login', { phone: '0911111111', password: 'SaiMatKhau1' });
ok(wrongPw.s === 401 && code(wrongPw) === 'INVALID_CREDENTIALS' && r.s === 401 && r.j.error.message === wrongPw.j.error.message, 'sai mật khẩu và sai SĐT → cùng 401 INVALID_CREDENTIALS', [wrongPw.j, r.j]);
r = await lg.post('/customer/auth/login', { phone: phoneNo(1), password: PW });
ok(r.s === 200 && r.j.phone === phoneNo(1) && lg.jar.hn_customer, 'đăng nhập đúng → 200 + cookie', r);
const rl = new Client();
let rr;
for (let i = 0; i < 6; i++) rr = await rl.post('/customer/auth/login', { phone: phoneNo(1), password: 'Sai' + i + 'abcdefg' });
ok(rr.s === 429 && code(rr) === 'RATE_LIMITED', 'sai nhiều lần → 429 RATE_LIMITED', rr);
r = await lg.post('/customer/auth/logout');
ok(r.s === 204, 'logout → 204', r);
r = await lg.get('/customer/me');
ok(r.s === 401, 'sau logout /customer/me → 401', r);

// cập nhật hồ sơ
r = await c1.patch('/customer/me', { full_name: 'Khách Một Đổi', email: 'mot@example.com' });
ok(r.s === 200 && r.j.full_name === 'Khách Một Đổi' && r.j.email === 'mot@example.com', 'PATCH /customer/me', r);
r = await c1.patch('/customer/me', { email: 'khong-hop-le' });
ok(r.s === 422, 'PATCH /customer/me: email sai → 422', r);
r = await new Client().get('/customer/me');
ok(r.s === 401, '/customer/me chưa đăng nhập → 401', r);

// ===== Quên mật khẩu =====
const rs = new Client();
r = await rs.post('/customer/auth/otp', { phone: '0922222222', purpose: 'reset' });
ok(r.s === 200 && r.j.resend_after_sec === 1, 'otp reset cho SĐT KHÔNG có tài khoản → vẫn 200 như nhau', r);
ok(q1("SELECT count(*) FROM customer_otps WHERE phone = '0922222222'") === '0', '…và không phát sinh OTP nào');
await sleep(1200);
r = await rs.post('/customer/auth/otp', { phone: phoneNo(1), purpose: 'reset' });
ok(r.s === 200, 'otp reset cho SĐT có tài khoản', r);
r = await rs.post('/customer/auth/reset-password', { phone: phoneNo(1), otp: '000000', password: 'MatKhauMoi9' });
ok(r.s === 400 && code(r) === 'OTP_INVALID', 'reset: OTP sai → 400', r);
r = await rs.post('/customer/auth/reset-password', { phone: phoneNo(1), otp: OTP, password: 'yeu' });
ok(r.s === 422 && code(r) === 'WEAK_PASSWORD', 'reset: mật khẩu yếu → 422', r);
r = await rs.post('/customer/auth/reset-password', { phone: phoneNo(1), otp: OTP, password: 'MatKhauMoi9' });
ok(r.s === 200 && r.j.phone === phoneNo(1) && rs.jar.hn_customer, 'reset đúng → 200 + đăng nhập luôn', r);
r = await c1.get('/customer/me');
ok(r.s === 401, 'reset thu hồi mọi phiên cũ', r);
r = await new Client().post('/customer/auth/login', { phone: phoneNo(1), password: PW });
ok(r.s === 401, 'mật khẩu cũ hết dùng được', r);
r = await new Client().post('/customer/auth/login', { phone: phoneNo(1), password: 'MatKhauMoi9' });
ok(r.s === 200, 'mật khẩu mới đăng nhập được', r);

// ===== Đặt vé bắt buộc đăng nhập + chủ đơn =====
const c4 = await newCustomer(4), c5 = await newCustomer(5);
r = await new Client().post('/public/bookings', { trip_id: T, seat_codes: [seats[seats.length - 1]], pickup_station_id: 3, dropoff_station_id: 6, passenger_name: 'Ẩn danh', phone: phoneNo(4) });
ok(r.s === 401 && code(r) === 'LOGIN_REQUIRED', 'POST /public/bookings chưa đăng nhập → 401 LOGIN_REQUIRED', r);
r = await book(c4, 4, { phone: phoneNo(5) });
ok(r.s === 422 && code(r) === 'PHONE_MISMATCH', 'phone trong body khác SĐT tài khoản → 422 PHONE_MISMATCH', r);
r = await book(c4, 4);
ok(r.s === 201 && r.j.status === 'hold' && r.j.order_code && r.j.phone.includes('****'), 'đặt vé không gửi phone → dùng SĐT tài khoản', r);
const O4 = r.j.order_code;
ok(q1(`SELECT count(*) FROM payment_orders o JOIN customers c ON c.id = o.customer_id WHERE o.order_code = '${O4}' AND c.phone = '${phoneNo(4)}' AND o.contact_phone = '${phoneNo(4)}'`) === '1', 'đơn gắn customer_id + contact_phone = SĐT tài khoản');
r = await c4.get(`/public/payment-orders/${O4}`);
ok(r.s === 200 && r.j.order_code === O4 && r.j.zalo_status === 'none', 'chủ đơn đọc được, zalo_status none khi chưa trả', r);
r = await c5.get(`/public/payment-orders/${O4}`);
ok(r.s === 404, 'khách khác đọc đơn không kèm SĐT → 404', r);
r = await c5.get(`/public/payment-orders/${O4}?phone=${phoneNo(4)}`);
ok(r.s === 200, 'khách khác đọc đơn kèm đúng SĐT → 200 (đường tra cứu)', r);
r = await c5.post(`/public/payment-orders/${O4}/pay`);
ok(r.s === 404, 'khách khác bắt đầu thanh toán đơn của người khác → 404', r);
r = await c5.post(`/public/payment-orders/${O4}/cancel`);
ok(r.s === 404, 'khách khác hủy đơn của người khác → 404', r);
r = await new Client().post(`/public/payment-orders/${O4}/pay`);
ok(r.s === 401, 'pay không đăng nhập, không phiên → 401', r);
r = await c4.post(`/public/payment-orders/${O4}/pay`);
ok(r.s === 200 && r.j.checkout_url, 'chủ đơn pay → checkout_url', r);
r = await c4.post(`/customer/orders/${O4}/resend-zalo`);
ok(r.s === 409 && code(r) === 'ORDER_NOT_PAID', 'gửi lại Zalo cho đơn chưa trả → 409 ORDER_NOT_PAID', r);

// ===== C34: điểm dừng qua tên mới =====
if (stop3) {
  r = await book(c5, 5, { pickup_stop_id: stop3.id });
  ok(r.s === 201 && r.j.shuttle_pickup_name === stop3.name, 'bookings nhận pickup_stop_id (C34) → tên điểm dừng', r);
  r = await book(c5, 5, { pickup_stop_id: 999999 });
  ok(r.s === 422, 'pickup_stop_id không tồn tại → 422', r);
}

// ===== Thanh toán → tin vé Zalo (C36) =====
const total = Number(q1(`SELECT total_amount_vnd FROM payment_orders WHERE order_code = '${O4}'`));
const ref = q1(`SELECT merchant_ref FROM payment_transactions t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O4}'`);
r = await anon.get(`/payments/vnpay/ipn?${ipnQuery(ref, total)}`);
ok(r.s === 200 && r.j.RspCode === '00', 'IPN thành công', r);
ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${O4}'`) === 'paid', 'đơn paid');
ok(q1(`SELECT count(*) FROM zalo_messages z JOIN payment_orders o ON o.id = z.payment_order_id WHERE o.order_code = '${O4}' AND z.kind = 'ticket' AND NOT z.resend`) === '1', 'đơn paid → xếp ĐÚNG 1 tin vé Zalo');
ok(await until(() => q1(`SELECT z.status FROM zalo_messages z JOIN payment_orders o ON o.id = z.payment_order_id WHERE o.order_code = '${O4}' ORDER BY z.id LIMIT 1`) === 'sent'), 'job nền gửi tin vé → sent');
r = await c4.get('/customer/orders?limit=10');
ok(r.s === 200 && r.h.get('x-total-count') === '1' && r.j.length === 1, 'GET /customer/orders (kèm X-Total-Count)', r);
const mine = r.j[0];
ok(mine.order_code === O4 && mine.status === 'paid' && mine.total_amount_vnd === total && mine.trip.route_label && /^\d{4}-\d\d-\d\d$/.test(mine.trip.depart_date) && /^\d\d:\d\d$/.test(mine.trip.depart_time)
  && mine.ticket_nos.length === 1 && mine.seat_codes.length === 1 && mine.zalo_status === 'sent' && mine.created_at, 'đơn trong "Vé của tôi" đủ trường + zalo_status sent', mine);
r = await c4.get(`/public/payment-orders/${O4}`);
ok(r.j.zalo_status === 'sent', 'GET payment-orders/:code trả zalo_status', r.j);
r = await c5.get('/customer/orders');
ok(r.s === 200 && r.j.every((o) => o.order_code !== O4), 'khách khác không thấy đơn của chủ', r.j?.map?.((o) => o.order_code));
r = await new Client().get('/customer/orders');
ok(r.s === 401, '/customer/orders chưa đăng nhập → 401', r);
r = await c5.post(`/customer/orders/${O4}/resend-zalo`);
ok(r.s === 404, 'gửi lại Zalo đơn của người khác → 404', r);
for (let i = 0; i < 3; i++) { r = await c4.post(`/customer/orders/${O4}/resend-zalo`); ok(r.s === 200 && ['pending', 'sent'].includes(r.j.zalo_status), `gửi lại Zalo lần ${i + 1}`, r); }
r = await c4.post(`/customer/orders/${O4}/resend-zalo`);
ok(r.s === 429 && code(r) === 'RATE_LIMITED', 'gửi lại lần 4 trong giờ → 429', r);
// tin lỗi: số không có Zalo → failed, đơn vẫn paid
const oid = q1(`SELECT id FROM payment_orders WHERE order_code = '${O4}'`);
psql(`INSERT INTO zalo_messages (kind, phone, payment_order_id, status, resend) VALUES ('ticket', '0900000404', ${oid}, 'pending', TRUE)`);
ok(await until(() => q1(`SELECT status || '|' || error_code FROM zalo_messages WHERE phone = '0900000404' AND payment_order_id = ${oid} AND kind = 'ticket'`) === 'failed|-118'), 'tin gửi lỗi (số không có Zalo) → failed, không thử lại');
ok(q1(`SELECT status FROM payment_orders WHERE id = ${oid}`) === 'paid', 'tin Zalo lỗi KHÔNG làm đơn thất bại');
r = await c4.get(`/public/payment-orders/${O4}`);
ok(r.j.zalo_status === 'failed', 'zalo_status của đơn = tin mới nhất (failed)', r.j.zalo_status);

// ===== Admin: danh sách khách + tài khoản =====
r = await admin.get(`/admin/customers?q=${phoneNo(4)}&limit=5`);
const it = r.j.items?.[0];
ok(r.s === 200 && it && it.account.status === 'active' && it.account.phone_verified_at && it.account.registered_at, 'admin/customers: account{status active,...}', r.j);
ok(it && it.account.locked_reason === null && it.account.locked_at === null, 'account chưa khóa: locked_* null', it?.account);
const cid4 = it.customer_id;
r = await admin.get(`/admin/customers/${cid4}`);
ok(r.s === 200 && r.j.account.status === 'active', 'GET /admin/customers/:id có account', r.j.account);
const nonAcc = (await admin.get('/admin/customers?limit=200')).j.items.find((x) => x.account.status === 'none');
ok(!nonAcc || nonAcc.account.registered_at === null, 'khách chưa có tài khoản: account.status none');
r = await admin.get('/admin/customers?account=has&limit=200');
ok(r.s === 200 && r.j.items.length > 0 && r.j.items.every((x) => x.account.status !== 'none') && r.j.total === r.j.items.length, 'lọc account=has (total đếm theo bộ lọc)', { total: r.j.total, n: r.j.items.length });
r = await admin.get('/admin/customers?account=locked');
ok(r.s === 200 && r.j.items.every((x) => x.account.status === 'locked'), 'lọc account=locked', r.j.total);
r = await admin.get('/admin/customers?account=bậy');
ok(r.s === 422, 'account sai → 422', r);

// ===== Admin: khóa / mở / buộc đặt lại / đổi SĐT =====
r = await admin.post(`/admin/customers/${cid4}/account/lock`, { reason: '  ' });
ok(r.s === 400 && code(r) === 'REASON_REQUIRED', 'khóa không lý do → 400', r);
r = await admin.post(`/admin/customers/999999/account/lock`, { reason: 'x' });
ok(r.s === 404, 'khóa khách không có tài khoản → 404', r);
r = await admin.post(`/admin/customers/${cid4}/account/lock`, { reason: 'Nghi ngờ giữ ghế ảo' });
ok(r.s === 204, 'khóa tài khoản → 204', r);
r = await c4.get('/customer/me');
ok(r.s === 401, 'khóa thu hồi mọi phiên của khách', r);
r = await new Client().post('/customer/auth/login', { phone: phoneNo(4), password: PW });
ok(r.s === 403 && code(r) === 'ACCOUNT_LOCKED' && r.j.error.reason === 'Nghi ngờ giữ ghế ảo' && r.j.error.message.includes('Nghi ngờ giữ ghế ảo'), 'đăng nhập tài khoản khóa → 403 ACCOUNT_LOCKED kèm lý do', r);
r = await new Client().post('/customer/auth/login', { phone: phoneNo(4), password: 'SaiSai123' });
ok(r.s === 401, 'sai mật khẩu vào tài khoản khóa vẫn 401 (không lộ trạng thái khóa)', r);
r = await admin.post(`/admin/customers/${cid4}/account/lock`, { reason: 'lại' });
ok(r.s === 409 && code(r) === 'ALREADY_LOCKED', 'khóa lần hai → 409', r);
r = await admin.get('/admin/customers?account=locked');
ok(r.j.items.some((x) => x.customer_id === cid4 && x.account.status === 'locked' && x.account.locked_reason === 'Nghi ngờ giữ ghế ảo' && x.account.locked_at), 'lọc locked thấy khách + lý do', r.j.items.map((x) => x.customer_id));
r = await book(c4, 4);
ok(r.s === 401, 'khách bị khóa không đặt vé được (phiên đã thu hồi)', r);
r = await admin.post(`/admin/customers/${cid4}/account/unlock`);
ok(r.s === 204, 'mở khóa → 204', r);
r = await admin.post(`/admin/customers/${cid4}/account/unlock`);
ok(r.s === 409 && code(r) === 'NOT_LOCKED', 'mở khóa lần hai → 409', r);
const c4b = new Client();
r = await c4b.post('/customer/auth/login', { phone: phoneNo(4), password: PW });
ok(r.s === 200, 'mở khóa: đăng nhập lại được', r);
r = await admin.post(`/admin/customers/${cid4}/account/force-reset`);
ok(r.s === 204, 'buộc đặt lại mật khẩu → 204', r);
r = await c4b.get('/customer/me');
ok(r.s === 401, 'force-reset thu hồi phiên', r);
r = await new Client().post('/customer/auth/login', { phone: phoneNo(4), password: PW });
ok(r.s === 401, 'force-reset: mật khẩu cũ hết dùng được', r);
const c4c = new Client();
await c4c.post('/customer/auth/otp', { phone: phoneNo(4), purpose: 'reset' });
r = await c4c.post('/customer/auth/reset-password', { phone: phoneNo(4), otp: OTP, password: 'DatLai12345' });
ok(r.s === 200, 'sau force-reset: khách dùng Quên mật khẩu (OTP) để đặt lại', r);
// đổi SĐT
r = await admin.put(`/admin/customers/${cid4}/phone`, { phone: phoneNo(5), reason: 'Mất số' });
ok(r.s === 409 && code(r) === 'PHONE_IN_USE', 'đổi SĐT trùng khách khác → 409 PHONE_IN_USE', r);
r = await admin.put(`/admin/customers/${cid4}/phone`, { phone: phoneNo(4), reason: '  ' });
ok(r.s === 400 && code(r) === 'REASON_REQUIRED', 'đổi SĐT không lý do → 400', r);
r = await admin.put(`/admin/customers/${cid4}/phone`, { phone: 'abc', reason: 'x' });
ok(r.s === 422, 'đổi SĐT sai dạng → 422', r);
const newPhone = `09${sfx}9`.padEnd(10, '7');
r = await admin.put(`/admin/customers/${cid4}/phone`, { phone: newPhone, reason: 'Khách mất số' });
ok(r.s === 204, 'đổi SĐT → 204', r);
r = await c4c.get('/customer/me');
ok(r.s === 401, 'đổi SĐT thu hồi phiên', r);
r = await new Client().post('/customer/auth/login', { phone: newPhone, password: 'DatLai12345' });
ok(r.s === 200 && r.j.phone === newPhone, 'đăng nhập bằng SĐT mới (mật khẩu giữ nguyên)', r);
ok(Number(q1("SELECT count(*) FROM activity_logs WHERE entity IN ('customer_account', 'customer') AND occurred_at > now() - interval '10 minutes'")) >= 5, 'mọi thao tác quản trị ghi nhật ký hoạt động');

// ===== Admin: đơn online có tin Zalo =====
r = await admin.get(`/admin/online-orders/${oid}`);
ok(r.s === 200 && r.j.zalo_status && Array.isArray(r.j.zalo_messages) && r.j.zalo_messages.length >= 2 && r.j.zalo_messages.every((z) => z.status && z.id && !('phone' in z)) && r.j.customer_id === Number(cid4), 'admin/online-orders/:id: zalo_status + zalo_messages[] (không OTP)', r.j.zalo_messages);
psql(`DELETE FROM zalo_messages WHERE payment_order_id = ${oid} AND resend`);
r = await admin.post(`/admin/online-orders/${oid}/resend-zalo`);
ok(r.s === 200 && ['pending', 'sent'].includes(r.j.zalo_status), 'admin gửi lại tin vé', r);
r = await admin.post('/admin/online-orders/999999/resend-zalo');
ok(r.s === 404, 'admin gửi lại đơn không có → 404', r);
r = await new Client().post(`/admin/online-orders/${oid}/resend-zalo`);
ok(r.s === 401, 'admin resend khi chưa đăng nhập → 401', r);
ok(q1("SELECT count(*) FROM permissions WHERE key = 'manage_customer_accounts'") === '1', 'khóa quyền manage_customer_accounts đã có trong danh mục');

console.log(`\ncustomer-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
