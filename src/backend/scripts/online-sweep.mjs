// Quét đặt vé + thanh toán ONLINE (BACKEND_TODO C32/C33, Plan/ERD_ThanhToanOnline): phiên khách, chọn tạm ghế theo chặng, tạo đơn (idempotency, giới hạn IP),
// bắt đầu thanh toán, IPN (chữ ký, số tiền, lặp, thu muộn, thu trùng), QueryDr, hoàn tiền, hết hạn, hủy, return URL, tra cứu, trang đơn của nhân viên.
// CHỈ chạy trên DB test nhân bản. API phải chạy với: VNPAY_SANDBOX_HASH_SECRET=testsecret_c32_0123456789 VNPAY_SANDBOX_TMN_CODE=TESTTMN1 PUBLIC_WEB_URL=http://web.test ONLINE_JOB_MS=3000
//   API=http://localhost:8092/api TEST_DB=huenghia_c32 npm run test:online
import { execSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';

const B = process.env.API ?? 'http://localhost:8092/api';
const DB = process.env.TEST_DB ?? 'huenghia_c32';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
const SECRET = process.env.VNPAY_SANDBOX_HASH_SECRET ?? 'testsecret_c32_0123456789';
const TMN = process.env.VNPAY_SANDBOX_TMN_CODE ?? 'TESTTMN1';
const MOCK_PORT = Number(process.env.MOCK_PORT ?? 9099);
if (!/test|clean|c32/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
const psql = (sql) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${DB} -v ON_ERROR_STOP=1 -tA -F"|"`, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const q1 = (sql) => psql(sql).split('\n')[0] ?? '';

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 500) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15_000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(500); } return false; }
const code = (r) => r.j?.error?.code;

let ipSeq = 0;
const sfx = Date.now().toString().slice(-5);
class Client {
  jar = {}; // C35: hai cookie (hn_guest phiên khách ẩn danh + hn_customer tài khoản khách)
  custPhone = null;
  constructor(ip) { this.ip = ip ?? `10.${Number(sfx.slice(0, 3)) % 250}.${Number(sfx.slice(3)) % 250}.${++ipSeq}`; }
  get cookie() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); }
  async raw(method, path, body, headers = {}) {
    const res = await fetch(B + path, { method, redirect: 'manual', headers: { 'X-Forwarded-For': this.ip, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) { const kv = c.split(';')[0]; const i = kv.indexOf('='); this.jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j, h: res.headers, set: res.headers.getSetCookie?.() ?? [] };
  }
  /** C35: đặt vé online bắt buộc đăng nhập → trước khi đặt, client tự đăng nhập / đăng ký tài khoản khách theo SĐT trong body (OTP cố định ZALO_MOCK_OTP=123456). */
  async ensureCustomer(phone) {
    if (!/^0\d{8,10}$/.test(phone ?? '') || this.custPhone === phone) return;
    let r = await this.raw('POST', '/customer/auth/login', { phone, password: 'Test12345' });
    if (r.s !== 200) {
      for (let i = 0; i < 3 && r.s !== 200; i++) {
        r = await this.raw('POST', '/customer/auth/otp', { phone, purpose: 'register' });
        if (r.s === 429) { await sleep(1300); continue; }
        break;
      }
      r = await this.raw('POST', '/customer/auth/register', { phone, otp: '123456', full_name: 'Khách Test', password: 'Test12345', consent: true });
    }
    if (r.s === 200 || r.s === 201) this.custPhone = phone; else console.log('Không đăng nhập được khách', phone, r.s, JSON.stringify(r.j));
  }
  async call(method, path, body, headers = {}) {
    if (method === 'POST' && (path === '/public/payment-orders' || path === '/public/bookings')) await this.ensureCustomer(body?.contact_phone ?? body?.phone);
    return this.raw(method, path, body, headers);
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b ?? {});
  put = (p, b) => this.call('PUT', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
  del = (p, b) => this.call('DELETE', p, b ?? {});
}
async function guest() { const g = new Client(); const r = await g.post('/public/session'); ok(r.s === 204, 'cấp phiên khách', r); g.set = r.set; return g; }

// ---------- VNPAY giả (QueryDr / Refund) ----------
const QUERY_RES = ['vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo', 'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo', 'vnp_PromotionCode', 'vnp_PromotionAmount'];
const REFUND_RES = ['vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo', 'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo'];
const hmac = (d) => createHmac('sha512', SECRET).update(Buffer.from(d, 'utf-8')).digest('hex');
const joinKeys = (p, keys) => keys.map((k) => p[k] ?? '').join('|');
const mock = { query: new Map(), refund: 'ok', calls: [] };
const server = createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    let body = {}; try { body = JSON.parse(b); } catch { /* bỏ */ }
    mock.calls.push(body);
    let out;
    if (body.vnp_Command === 'querydr') {
      const r = mock.query.get(body.vnp_TxnRef);
      out = r
        ? { vnp_ResponseId: 'x', vnp_Command: 'querydr', vnp_ResponseCode: '00', vnp_Message: 'OK', vnp_TmnCode: TMN, vnp_TxnRef: body.vnp_TxnRef, vnp_Amount: String(r.amount * 100), vnp_BankCode: 'NCB', vnp_PayDate: '20261203210000', vnp_TransactionNo: r.no, vnp_TransactionType: '01', vnp_TransactionStatus: r.status, vnp_OrderInfo: 'x' }
        : { vnp_ResponseId: 'x', vnp_Command: 'querydr', vnp_ResponseCode: '91', vnp_Message: 'not found', vnp_TmnCode: TMN, vnp_TxnRef: body.vnp_TxnRef };
      out.vnp_SecureHash = hmac(joinKeys(out, QUERY_RES));
    } else {
      out = { vnp_ResponseId: 'y', vnp_Command: 'refund', vnp_ResponseCode: mock.refund === 'ok' ? '00' : '94', vnp_Message: mock.refund === 'ok' ? 'OK' : 'denied', vnp_TmnCode: TMN, vnp_TxnRef: body.vnp_TxnRef, vnp_Amount: body.vnp_Amount, vnp_TransactionNo: 'RF1', vnp_TransactionType: '02' };
      out.vnp_SecureHash = hmac(joinKeys(out, REFUND_RES));
    }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out));
  });
});
await new Promise((r) => server.listen(MOCK_PORT, r));

// ---------- chữ ký IPN ----------
const enc = (v) => encodeURIComponent(v).replace(/%20/g, '+');
const signData = (p) => Object.keys(p).filter((k) => k !== 'vnp_SecureHash' && k !== 'vnp_SecureHashType' && p[k] !== '' && p[k] != null).sort().map((k) => `${enc(k)}=${enc(String(p[k]))}`).join('&');
const ipnQuery = (ref, amount, o = {}) => {
  const p = { vnp_TmnCode: TMN, vnp_Amount: String(amount * 100), vnp_BankCode: 'NCB', vnp_CardType: 'ATM', vnp_OrderInfo: 'Thanh toan', vnp_PayDate: '20261203210000', vnp_ResponseCode: '00', vnp_TransactionNo: String(Date.now()).slice(-8) + Math.floor(Math.random() * 90 + 10), vnp_TransactionStatus: '00', vnp_TxnRef: ref, ...o };
  return `${signData(p)}&vnp_SecureHash=${hmac(signData(p))}`;
};
const anon = new Client('10.250.250.250');
const ipn = (ref, amount, o) => anon.get(`/payments/vnpay/ipn?${ipnQuery(ref, amount, o)}`);

// ---------- dữ liệu thử ----------
const admin = new Client('10.250.250.251');
psql("UPDATE users SET must_change_password = false, failed_login_count = 0, failed_login_locked_at = NULL WHERE username = 'admin'; DELETE FROM user_sessions WHERE user_id = (SELECT user_id FROM users WHERE username = 'admin')");
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập', r);

psql(`UPDATE payment_providers SET api_base_url = 'http://localhost:${MOCK_PORT}' WHERE code = 'VNPAY' AND environment = 'sandbox';
      INSERT INTO station_prices (from_station_id, to_station_id, vehicle_type_id, price) VALUES (3, 2, 2, 100000) ON CONFLICT DO NOTHING;
      UPDATE app_settings SET value = '3' WHERE key = 'online_max_open_orders_per_ip';
      UPDATE app_settings SET value = '10' WHERE key = 'online_max_orders_per_ip_per_hour';
      UPDATE app_settings SET value = '60' WHERE key = 'online_booking_cutoff_minutes';
      UPDATE app_settings SET value = 'true' WHERE key = 'online_payment_enabled';`);
const tpl = q1(`SELECT direction_id || '|' || route_id || '|' || name FROM trips WHERE id = 4`).split('|');
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const mkTrip = async (date, time, name) => {
  const t = await admin.post('/admin/trips', { direction_id: Number(tpl[0]), route_id: Number(tpl[1]), from_station_id: 3, to_station_id: 6, depart_time: time, depart_date: date, vehicle_type_id: 2, name, pickup_station_ids: [2] });
  ok(t.s === 201 || t.s === 200, `tạo phơi ${name}`, t);
  return t.j?.id ?? t.j?.trip_id;
};
const T = await mkTrip(day(2), '10:00', `ONL-${sfx}`);
const seatsOf = async (g, id, from, to) => (await g.get(`/public/trips/${id}/seats?pickup_station_id=${from}&dropoff_station_id=${to}`));
const phoneNo = (n) => `09${sfx}${String(n).padStart(3, '0')}`.slice(0, 10);
const key = () => `k${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const orderBody = (trip, seats, from, to, n, o = {}) => ({ trip_id: trip, seat_codes: seats, pickup_station_id: from, dropoff_station_id: to, contact_name: `Khách ${n}`, contact_phone: phoneNo(n), contact_email: `k${n}@example.com`, idempotency_key: key(), ...o });

// 1. công khai cơ bản
const g0 = await guest();
ok(g0.set.some((c) => c.startsWith('hn_guest=') && /HttpOnly/i.test(c)), 'cookie hn_guest HttpOnly', g0.set);
r = await g0.get('/public/site');
ok(r.s === 200 && r.j.booking_cutoff_minutes === 60 && r.j.hold_minutes === 15 && r.j.online_payment_enabled === true && r.j.max_seats >= 1 && r.j.hold_hours === undefined, 'site: cutoff 60, hold 15, không còn hold_hours', r.j);
r = await seatsOf(g0, T, 3, 6);
ok(r.s === 200 && Array.isArray(r.j) && r.j.length >= 30 && r.j.every((s) => s.price === 250000 && s.taken === false && s.held === false), 'sơ đồ ghế công khai: giá 250000, trống', r.j?.slice?.(0, 2));
const codes = r.j.map((s) => s.code);
const [A1, A2, A3, , A5, A6, A7, A8] = codes;
r = await seatsOf(g0, T, 3, 2);
ok(r.s === 200 && r.j[0].price === 100000, 'giá chặng 3→2', r.j?.[0]);
r = await seatsOf(g0, T, 2, 3);
ok(r.s === 422, 'chặng sai chiều → 422', r);
r = await g0.get(`/public/trips/999999/seats`);
ok(r.s === 409 && code(r) === 'TRIP_CLOSED', 'chuyến lạ / đã đóng → 409 TRIP_CLOSED', r);

// 2. chọn tạm ghế
const g1 = await guest(), g2 = await guest();
r = await g1.post(`/public/trips/${T}/seat-picks`, { seat_codes: [A1, A2], pickup_station_id: 3, dropoff_station_id: 6 });
ok(r.s === 200 && r.j.seat_codes.length === 2 && r.j.expires_at, 'chọn tạm 2 ghế', r);
r = await seatsOf(g2, T, 3, 6);
ok(r.j.find((s) => s.code === A1).held === true && r.j.find((s) => s.code === A1).taken === false, 'khách khác thấy ghế held', r.j?.slice?.(0, 2));
r = await seatsOf(g1, T, 3, 6);
ok(r.j.find((s) => s.code === A1).held === false, 'người chọn không thấy held của chính mình');
r = await g2.post(`/public/trips/${T}/seat-picks`, { seat_codes: [A1], pickup_station_id: 3, dropoff_station_id: 6 });
ok(r.s === 409 && code(r) === 'SEAT_TAKEN', 'khách khác chọn ghế đang giữ → 409 SEAT_TAKEN', r);
r = await g2.post(`/public/trips/${T}/seat-picks`, { seat_codes: [A1], pickup_station_id: 3, dropoff_station_id: 2 });
ok(r.s === 409, 'chặng 3→2 chồng chặng 3→6 của khách kia → 409', r);
r = await g2.post(`/public/trips/${T}/seat-picks`, { seat_codes: [A1], pickup_station_id: 2, dropoff_station_id: 6 });
ok(r.s === 409, 'chặng 2→6 chồng chặng 3→6 → 409', r);
r = await admin.post(`/booking/trips/${T}/holds`, { seat_codes: [A1] });
ok(r.s === 409 && code(r) === 'SEAT_HELD', 'nhân viên giữ ghế khách đang chọn → 409 SEAT_HELD', r);
r = await g1.del(`/public/trips/${T}/seat-picks`, { seat_codes: [A2] });
ok(r.s === 200 && r.j.released === 1, 'nhả 1 ghế', r);
r = await g2.post(`/public/trips/${T}/seat-picks`, { seat_codes: [A2], pickup_station_id: 3, dropoff_station_id: 6 });
ok(r.s === 200, 'ghế vừa nhả chọn được', r);
r = await admin.get(`/booking/trips/${T}/seat-map`);
ok(r.s === 200 && r.j.holds?.some((h) => h.online === true && h.seat_code === A1 && h.mine === false && h.from_station_id === 3), 'sơ đồ ghế nhân viên: hold online có from/to, mine=false', r.j?.holds);
r = await new Client().post(`/public/trips/${T}/seat-picks`, { seat_codes: [A3], pickup_station_id: 3, dropoff_station_id: 6 });
ok(r.s === 401 && code(r) === 'NO_SESSION', 'chưa có phiên → 401 NO_SESSION', r);
r = await g1.post(`/public/trips/${T}/seat-picks`, { seat_codes: ['ZZ99'], pickup_station_id: 3, dropoff_station_id: 6 });
ok(r.s === 422, 'ghế không tồn tại → 422', r);
await g1.del(`/public/trips/${T}/seat-picks`, {});
await g2.del(`/public/trips/${T}/seat-picks`, {});

// 3. tạo đơn
const body1 = orderBody(T, [A1, A2], 3, 6, 1);
r = await g1.post('/public/payment-orders', body1);
ok(r.s === 201 && /^[A-Z2-9]{12}$/.test(r.j?.order_code ?? '') && r.j.total_amount_vnd === 500000 && r.j.status === 'awaiting_payment' && r.j.tickets.length === 2, 'tạo đơn 2 ghế = 500000', r);
const O1 = r.j?.order_code;
const hold = new Date(r.j?.hold_expires_at).getTime() - Date.now();
ok(hold > 14 * 60_000 && hold <= 15 * 60_000 + 2000, 'hạn giữ ~15 phút', hold);
r = await g1.post('/public/payment-orders', body1);
ok(r.s === 201 && r.j.order_code === O1, 'idempotency: cùng key trả đúng đơn cũ', r);
r = await g1.post('/public/payment-orders', orderBody(T, [A3], 3, 6, 1));
ok(r.s === 409 && code(r) === 'ORDER_PENDING' && r.j.error.order_code === O1, 'phiên đã có đơn chờ → 409 ORDER_PENDING kèm order_code', r);
r = await g2.post('/public/payment-orders', orderBody(T, [A1], 3, 6, 2));
ok(r.s === 409 && code(r) === 'SEAT_TAKEN', 'đặt ghế đã giữ cứng → 409 SEAT_TAKEN', r);
const rows = psql(`SELECT t.status, t.channel, t.group_ticket_id IS NOT NULL, t.payment_order_id IS NOT NULL, (SELECT count(*) FROM trip_seats s WHERE s.ticket_id = t.id), sb.username FROM tickets t JOIN users sb ON sb.user_id = t.sold_by JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}' ORDER BY t.id`).split('\n');
ok(rows.length === 2 && rows.every((l) => l === 'hold|online|t|t|1|system_online'), 'vé hold/online/nhóm/1 ghế/system_online', rows);
ok(q1(`SELECT count(*) FROM ticket_history h JOIN tickets t ON t.id = h.ticket_id JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}'`) === '2', 'lịch sử vé ghi lúc đặt');
// C35: hồ sơ khách có từ lúc đăng ký tài khoản; vé chỉ gắn ticket.customer_id khi đơn đã trả, còn đơn thì gắn chủ đơn ngay.
ok(q1(`SELECT count(*) FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}' AND t.customer_id IS NOT NULL`) === '0', 'vé chưa gắn khách khi chưa trả tiền');
ok(q1(`SELECT count(*) FROM payment_orders o JOIN customers c ON c.id = o.customer_id WHERE o.order_code = '${O1}' AND c.phone = '${phoneNo(1)}'`) === '1', 'đơn gắn chủ đơn = tài khoản khách đã đăng nhập');
ok(q1(`SELECT count(*) FROM seat_holds WHERE guest_session_id IS NOT NULL AND trip_id = ${T}`) === '0', 'lượt chọn tạm đã chuyển thành giữ chỗ');
r = await new Client().post('/public/payment-orders', body1);
ok(r.s === 401, 'tạo đơn không phiên → 401', r);
r = await g2.post('/public/payment-orders', orderBody(T, [A3], 3, 6, 2, { contact_phone: '123' }));
ok(r.s === 422, 'SĐT sai → 422', r);
r = await g2.post('/public/payment-orders', orderBody(T, [A3], 3, 6, 2, { contact_email: 'khong-hop-le' }));
ok(r.s === 422, 'email sai → 422', r);
r = await g2.post('/public/payment-orders', orderBody(T, [A3], 3, 6, 2, { contact_name: '   ' }));
ok(r.s === 422, 'tên trống → 422', r);
r = await g2.post('/public/payment-orders', orderBody(T, [A3], 3, 6, 2, { idempotency_key: 'a b' }));
ok(r.s === 422, 'idempotency_key sai định dạng → 422', r);
r = await g2.post('/public/payment-orders', orderBody(T, [A3], 3, 6, 2, { price: 1, total_amount_vnd: 1 }));
ok(r.s === 201 && r.j.total_amount_vnd === 250000, 'trường giá do client gửi bị bỏ, giá do server tính', r);

// 4. nhân viên không đụng vé online đang chờ (R14)
r = await admin.post(`/booking/trips/${T}/cancel-seats`, { seat_codes: [A1], reason: 'thử' });
ok(r.s === 409 && code(r) === 'ONLINE_HOLD', 'hủy tay vé online chờ thanh toán → 409 ONLINE_HOLD', r);
r = await admin.get(`/booking/trips/${T}/seat-map`);
const tk = r.j?.tickets?.find((t) => t.seat_codes?.includes(A1));
ok(tk && tk.channel === 'online' && tk.online_pending === true && tk.payment_order_id && tk.hold_expires_at, 'sơ đồ nhân viên: vé online chờ có cờ + hạn', tk);

// 5. nối tuyến theo chặng: cùng ghế A→B và B→C
const g3 = await guest(), g4 = await guest();
r = await g3.post('/public/payment-orders', orderBody(T, [A5], 3, 2, 3));
ok(r.s === 201 && r.j.total_amount_vnd === 100000, 'đặt ghế A5 chặng 3→2 = 100000', r);
const O3 = r.j?.order_code;
r = await g4.post('/public/payment-orders', orderBody(T, [A5], 2, 6, 4));
ok(r.s === 201 && r.j.total_amount_vnd === 250000, 'cùng ghế A5 chặng 2→6 không chồng → đặt được', r);
const O4 = r.j?.order_code;
ok(q1(`SELECT count(*) || '/' || count(*) FILTER (WHERE is_extra) FROM trip_seats WHERE trip_id = ${T} AND seat_code = '${A5}'`) === '2/1', 'ghế A5 có dòng phụ is_extra');
const g5 = await guest();
r = await g5.post('/public/payment-orders', orderBody(T, [A5], 3, 6, 5));
ok(r.s === 409 && code(r) === 'SEAT_TAKEN', 'chặng 3→6 chồng cả hai → 409', r);
r = await g3.post(`/public/payment-orders/${O3}/cancel`);
ok(r.s === 200 && r.j.status === 'cancelled', 'hủy đơn 3→2', r);
r = await g4.post(`/public/payment-orders/${O4}/cancel`);
ok(r.s === 200 && r.j.status === 'cancelled', 'hủy đơn 2→6', r);
ok(q1(`SELECT count(*) FROM trip_seats WHERE trip_id = ${T} AND seat_code = '${A5}'`) === '1', 'hủy xong dòng phụ bị bỏ, ghế về 1 dòng');
ok(q1(`SELECT count(*) FROM seat_cancellations c JOIN tickets t ON t.id = c.ticket_id JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code IN ('${O3}', '${O4}')`) === '2', 'ghi ghế hủy cho mỗi vé');
r = await g3.post(`/public/payment-orders/${O3}/cancel`);
ok(r.s === 409 && code(r) === 'ORDER_CLOSED', 'hủy lần hai → 409 ORDER_CLOSED', r);
r = await g4.post(`/public/payment-orders/${O3}/cancel`);
ok(r.s === 404, 'hủy đơn của người khác → 404', r);

// 6. thanh toán
r = await g2.post(`/public/payment-orders/${O1}/pay`);
ok(r.s === 404, 'trả đơn của người khác → 404', r);
r = await g1.post(`/public/payment-orders/${O1}/pay`);
ok(r.s === 200 && r.j.checkout_url?.includes('vnp_SecureHash=') && r.j.expires_at, 'bắt đầu thanh toán → checkout_url', r);
const pp = Object.fromEntries(new URL(r.j.checkout_url).searchParams);
ok(pp.vnp_Amount === '50000000' && pp.vnp_TxnRef === `${O1}T1` && pp.vnp_TmnCode === TMN && pp.vnp_SecureHash === hmac(signData(pp)), 'URL thanh toán: số tiền ×100, mã tham chiếu, chữ ký đúng', pp);
const r2 = await g1.post(`/public/payment-orders/${O1}/pay`);
ok(r2.s === 200 && r2.j.checkout_url === r.j.checkout_url, 'bấm lại dùng lại URL cũ');
ok(q1(`SELECT count(*) FROM payment_transactions t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}'`) === '1', 'chỉ 1 giao dịch mở');
ok(q1(`SELECT count(*) FROM payment_api_logs WHERE request_body::text LIKE '%SecureHash%'`) === '0', 'nhật ký API không chứa chữ ký');

// 7. tra đơn
r = await g1.get(`/public/payment-orders/${O1}`);
ok(r.s === 200 && r.j.status === 'awaiting_payment' && r.j.contact_phone.includes('****') && r.j.contact_email === undefined && r.j.tickets.length === 2 && r.j.trip.depart_date, 'đọc đơn theo phiên: SĐT che, không email', r.j);
const gx = await guest();
r = await gx.get(`/public/payment-orders/${O1}`);
ok(r.s === 404, 'không phiên / không SĐT → 404', r);
r = await gx.get(`/public/payment-orders/${O1}?phone=${phoneNo(1)}`);
ok(r.s === 200 && r.j.order_code === O1, 'đúng SĐT đọc được', r);
let last;
for (let i = 0; i < 6; i++) last = await gx.get(`/public/payment-orders/${O1}?phone=0900000000`);
ok(last.s === 429 && code(last) === 'TOO_MANY_ATTEMPTS', 'thử sai nhiều lần → 429', last);

// 8. IPN
r = await anon.get(`/payments/vnpay/ipn?${ipnQuery(`${O1}T1`, 500000)}&x=1`);
ok(r.j.RspCode === '97', 'IPN thêm tham số lạ làm sai chữ ký → 97', r.j);
r = await anon.get(`/payments/vnpay/ipn?vnp_TxnRef=${O1}T1&vnp_Amount=50000000&vnp_ResponseCode=00&vnp_SecureHash=abc`);
ok(r.s === 200 && r.j.RspCode === '97', 'IPN sai chữ ký → 97', r.j);
r = await ipn('NOEXIST', 500000);
ok(r.j.RspCode === '01', 'IPN không thấy đơn → 01', r.j);
r = await ipn(`${O1}T1`, 400000);
ok(r.j.RspCode === '04', 'IPN sai số tiền → 04', r.j);
ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${O1}'`) === 'awaiting_payment', 'sai số tiền không phát vé');
r = await ipn(`${O1}T1`, 500000, { vnp_ResponseCode: '24', vnp_TransactionStatus: '02' });
ok(r.j.RspCode === '00', 'IPN khách hủy ở cổng → 00', r.j);
ok(q1(`SELECT status FROM payment_transactions WHERE merchant_ref = '${O1}T1'`) === 'cancelled', 'giao dịch cancelled');
ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${O1}'`) === 'awaiting_payment', 'đơn vẫn chờ khi khách hủy ở cổng (thử lại được)');
r = await g1.post(`/public/payment-orders/${O1}/pay`);
ok(r.s === 200 && new URL(r.j.checkout_url).searchParams.get('vnp_TxnRef') === `${O1}T2`, 'thử lại tạo lần thanh toán mới T2', r);
r = await ipn(`${O1}T2`, 500000, { vnp_TransactionNo: `${sfx}766` });
ok(r.j.RspCode === '00', 'IPN thành công → 00', r.j);
ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${O1}'`) === 'paid', 'đơn paid');
ok(psql(`SELECT t.status FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}'`).split('\n').every((s) => s === 'sold'), 'vé sold');
ok(psql(`SELECT p.kind || '/' || p.method || '/' || p.amount || '/' || (p.payment_txn_id IS NOT NULL) || '/' || p.reference FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}'`).split('\n').every((s) => s === `payment/Chuyển khoản/250000/true/${sfx}766`), 'mỗi vé 1 khoản thu Chuyển khoản 250000 gắn giao dịch');
ok(q1(`SELECT count(*) FROM customers WHERE phone = '${phoneNo(1)}'`) === '1' && q1(`SELECT email FROM customers WHERE phone = '${phoneNo(1)}'`) === 'k1@example.com', 'đơn đã trả → tạo hồ sơ khách + email');
ok(q1(`SELECT count(*) FROM ticket_history h JOIN tickets t ON t.id = h.ticket_id JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}' AND h.event_type = 'sell'`) === '2', 'lịch sử vé ghi sell');
ok(q1(`SELECT count(*) FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}' AND t.selling_station_id = 3`) === '2', 'doanh thu về trạm đi (3)');
r = await ipn(`${O1}T2`, 500000, { vnp_TransactionNo: `${sfx}766` });
ok(r.j.RspCode === '02', 'IPN lặp → 02, không ghi tiền lần hai', r.j);
ok(q1(`SELECT count(*) FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}'`) === '2', 'vẫn 2 khoản thu');
ok(q1(`SELECT count(*) FROM payment_webhook_events WHERE signature_valid = false`) !== '0' && q1(`SELECT count(*) FROM payment_webhook_events WHERE payload::text LIKE '%SecureHash%'`) === '0', 'IPN sai chữ ký được ghi, payload không giữ chữ ký');
r = await g1.get(`/public/payment-orders/${O1}`);
ok(r.j.status === 'paid' && r.j.paid_at && r.j.hold_expires_at === null, 'đọc đơn đã trả', r.j);
r = await g1.post(`/public/payment-orders/${O1}/pay`);
ok(r.s === 409 && code(r) === 'ORDER_CLOSED', 'đơn đã trả không trả lại → 409', r);

// 9. tra cứu vé
const tno = q1(`SELECT t.ticket_no FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}' ORDER BY t.id LIMIT 1`);
r = await anon.get(`/public/tickets/lookup?ticket_no=${tno}&phone=${phoneNo(1)}`);
ok(r.s === 200 && r.j.order_code === O1, 'tra cứu theo mã vé + SĐT', r.j);
r = await anon.get(`/public/tickets/lookup?order_code=${O1}&phone=${phoneNo(1)}`);
ok(r.s === 200, 'tra cứu theo mã đơn + SĐT', r);
r = await anon.get(`/public/tickets/lookup?order_code=${O1}&phone=0911111111`);
ok(r.s === 404, 'sai SĐT → 404', r);
const l1 = await anon.get(`/public/tickets/lookup?ticket_no=SGCD-9999999&phone=${phoneNo(1)}`), l2 = await anon.get(`/public/tickets/lookup?order_code=ZZZZZZZZZZZZ&phone=${phoneNo(1)}`);
ok(l1.s === 404 && l2.s === 404 && l1.j.error.message === l2.j.error.message, 'mã không có và sai SĐT cùng thông báo');

// 10. hết hạn → nhả ghế; thu muộn → hoàn tiền
const g6 = await guest();
r = await g6.post('/public/payment-orders', orderBody(T, [A6], 3, 6, 6));
const O6 = r.j?.order_code;
r = await g6.post(`/public/payment-orders/${O6}/pay`);
ok(r.s === 200, 'đơn O6 bắt đầu thanh toán', r);
psql(`UPDATE tickets SET hold_expires_at = now() - interval '1 minute' WHERE payment_order_id = (SELECT id FROM payment_orders WHERE order_code = '${O6}')`);
ok(await until(() => q1(`SELECT status FROM payment_orders WHERE order_code = '${O6}'`) === 'expired', 20_000), 'job hết hạn: đơn → expired');
ok(psql(`SELECT t.status FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O6}'`).split('\n').every((s) => s === 'cancelled') && q1(`SELECT count(*) FROM trip_seats s JOIN tickets t ON t.id = s.ticket_id WHERE t.payment_order_id = (SELECT id FROM payment_orders WHERE order_code = '${O6}')`) === '0', 'vé cancelled, ghế được nhả');
ok(q1(`SELECT status FROM payment_transactions WHERE merchant_ref = '${O6}T1'`) === 'expired', 'giao dịch mở → expired');
r = await seatsOf(g0, T, 3, 6);
ok(r.j.find((s) => s.code === A6).taken === false, 'ghế A6 trống lại sau hết hạn');
mock.calls.length = 0;
r = await ipn(`${O6}T1`, 250000, { vnp_TransactionNo: `${sfx}322` });
ok(r.j.RspCode === '00', 'IPN thu muộn → 00', r.j);
ok(q1(`SELECT disposition FROM payment_transactions WHERE merchant_ref = '${O6}T1'`) === 'late_payment', 'giao dịch late_payment');
ok(await until(() => q1(`SELECT status FROM payment_orders WHERE order_code = '${O6}'`) === 'refunded', 20_000), 'hoàn tiền thành công → đơn refunded', q1(`SELECT status FROM payment_refunds ORDER BY id DESC LIMIT 1`));
ok(mock.calls.some((c) => c.vnp_Command === 'refund' && c.vnp_Amount === '25000000' && c.vnp_TransactionType === '02' && c.vnp_TransactionNo === `${sfx}322`), 'gọi hoàn tiền toàn bộ đúng số tiền / mã giao dịch', mock.calls);
ok(q1(`SELECT count(*) FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O6}' AND t.status = 'sold'`) === '0', 'thu muộn không phát vé');
r = await ipn(`${O6}T1`, 250000, { vnp_TransactionNo: `${sfx}322` });
ok(r.j.RspCode === '02', 'IPN thu muộn lặp → 02', r.j);
ok(q1(`SELECT count(*) FROM payment_refunds r JOIN payment_transactions t ON t.id = r.payment_txn_id WHERE t.merchant_ref = '${O6}T1'`) === '1', 'chỉ một lệnh hoàn');

// 11. thu trùng
psql(`INSERT INTO payment_transactions (payment_order_id, provider_id, merchant_ref, amount_vnd, status, expires_at) SELECT o.id, p.id, '${O1}T9', 500000, 'pending', now() + interval '5 minutes' FROM payment_orders o, payment_providers p WHERE o.order_code = '${O1}' AND p.code = 'VNPAY' AND p.environment = 'sandbox'`);
r = await ipn(`${O1}T9`, 500000, { vnp_TransactionNo: `${sfx}544` });
ok(r.j.RspCode === '00', 'IPN trùng cho đơn đã trả → 00', r.j);
ok(q1(`SELECT disposition FROM payment_transactions WHERE merchant_ref = '${O1}T9'`) === 'duplicate_payment', 'duplicate_payment');
ok(await until(() => q1(`SELECT r.status FROM payment_refunds r JOIN payment_transactions t ON t.id = r.payment_txn_id WHERE t.merchant_ref = '${O1}T9'`) === 'succeeded', 20_000), 'hoàn khoản trùng thành công');
ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${O1}'`) === 'paid', 'đơn gốc vẫn paid sau hoàn khoản trùng');
ok(q1(`SELECT count(*) FROM ticket_payments p JOIN tickets t ON t.id = p.ticket_id JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${O1}'`) === '2', 'khoản trùng không ghi vào vé');

// 12. hoàn tiền thất bại → failed, không mất dấu
mock.refund = 'deny';
const g7 = await guest();
r = await g7.post('/public/payment-orders', orderBody(T, [A7], 3, 6, 7));
const O7 = r.j?.order_code;
await g7.post(`/public/payment-orders/${O7}/pay`);
psql(`UPDATE tickets SET hold_expires_at = now() - interval '1 minute' WHERE payment_order_id = (SELECT id FROM payment_orders WHERE order_code = '${O7}')`);
ok(await until(() => q1(`SELECT status FROM payment_orders WHERE order_code = '${O7}'`) === 'expired', 20_000), 'O7 hết hạn');
await ipn(`${O7}T1`, 250000, { vnp_TransactionNo: `${sfx}344` });
ok(await until(() => q1(`SELECT r.status FROM payment_refunds r JOIN payment_transactions t ON t.id = r.payment_txn_id WHERE t.merchant_ref = '${O7}T1'`) === 'failed', 20_000), 'cổng từ chối hoàn → refund failed');
ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${O7}'`) === 'needs_refund', 'đơn needs_refund để nhân viên xử lý');
mock.refund = 'ok';

// 13. QueryDr đối soát (không nhận IPN)
const g8 = await guest();
r = await g8.post('/public/payment-orders', orderBody(T, [A8], 3, 6, 8));
const O8 = r.j?.order_code;
await g8.post(`/public/payment-orders/${O8}/pay`);
mock.query.set(`${O8}T1`, { status: '00', amount: 250000, no: `${sfx}100` });
psql(`UPDATE payment_transactions SET created_at = now() - interval '5 minutes' WHERE merchant_ref = '${O8}T1'`);
ok(await until(() => q1(`SELECT status FROM payment_orders WHERE order_code = '${O8}'`) === 'paid', 25_000), 'QueryDr báo thành công → đơn paid');
ok(q1(`SELECT count(*) FROM payment_api_logs WHERE operation = 'query_payment' AND result = 'ok'`) !== '0', 'có nhật ký QueryDr');

// 14. return URL
const g9 = await guest();
r = await g9.post('/public/payment-orders', orderBody(T, [codes[8]], 3, 6, 9));
const O9 = r.j?.order_code;
await g9.post(`/public/payment-orders/${O9}/pay`);
const rq = (ref, o = {}) => { const p = { vnp_TmnCode: TMN, vnp_Amount: '25000000', vnp_ResponseCode: '00', vnp_TransactionStatus: '00', vnp_TxnRef: ref, ...o }; return `${signData(p)}&vnp_SecureHash=${hmac(signData(p))}`; };
r = await anon.get(`/payments/vnpay/return?${rq(`${O9}T1`)}`);
ok(r.s === 302 && r.h.get('location') === `http://web.test/khach/thanh-toan/ket-qua?ma=${O9}`, 'return URL → 302 về trang kết quả kèm mã đơn', [r.s, r.h.get('location')]);
ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${O9}'`) === 'awaiting_payment', 'return URL không tự đánh dấu đã trả');
r = await anon.get(`/payments/vnpay/return?vnp_TxnRef=${O9}T1&vnp_SecureHash=bad`);
ok(r.s === 302 && r.h.get('location').endsWith('?loi=1'), 'return URL sai chữ ký → ?loi=1', r.h.get('location'));

// 15. giới hạn IP
const IP = `10.77.${Number(sfx.slice(-3)) % 250}.1`;
const gi = [];
for (let i = 0; i < 4; i++) { const c = new Client(IP); await c.post('/public/session'); gi.push(c); }
const lim = [];
for (let i = 0; i < 4; i++) lim.push(await gi[i].post('/public/payment-orders', orderBody(T, [codes[10 + i]], 3, 6, 20 + i)));
ok(lim.slice(0, 3).every((x) => x.s === 201) && lim[3].s === 429 && code(lim[3]) === 'RATE_LIMITED', '3 đơn mở / IP, đơn thứ 4 → 429 RATE_LIMITED', lim.map((x) => x.s));
for (const [i, x] of lim.entries()) if (x.s === 201) await gi[i].post(`/public/payment-orders/${x.j.order_code}/cancel`);
psql(`UPDATE app_settings SET value = '2' WHERE key = 'online_max_orders_per_ip_per_hour'`);
const gj = new Client(IP); await gj.post('/public/session');
r = await gj.post('/public/payment-orders', orderBody(T, [codes[15]], 3, 6, 30));
ok(r.s === 429 && code(r) === 'RATE_LIMITED', 'quá số đơn / giờ → 429', r);
psql(`UPDATE app_settings SET value = '10' WHERE key = 'online_max_orders_per_ip_per_hour'`);

// 16. đóng bán online (C33)
const vn = new Date(Date.now() + 7 * 3_600_000 + 30 * 60_000); // 30 phút nữa theo giờ VN
const T2 = await mkTrip(vn.toISOString().slice(0, 10), vn.toISOString().slice(11, 16), `ONL-NEAR-${sfx}`);
if (T2) {
  const gn = await guest();
  r = await gn.post(`/public/trips/${T2}/seat-picks`, { seat_codes: [A1], pickup_station_id: 3, dropoff_station_id: 6 });
  ok(r.s === 409 && code(r) === 'ONLINE_CLOSED', 'còn < 60 phút → chọn ghế 409 ONLINE_CLOSED', r);
  r = await gn.post('/public/payment-orders', orderBody(T2, [A1], 3, 6, 40));
  ok(r.s === 409 && code(r) === 'ONLINE_CLOSED', 'còn < 60 phút → tạo đơn 409 ONLINE_CLOSED', r);
  psql(`UPDATE app_settings SET value = '10' WHERE key = 'online_booking_cutoff_minutes'`);
  const gm = await guest();
  r = await gm.post('/public/payment-orders', orderBody(T2, [A1], 3, 6, 41));
  ok(r.s === 201, 'đổi mốc đóng bán còn 10 phút → đặt được', r);
  const hm = new Date(r.j?.hold_expires_at).getTime() - Date.now();
  ok(hm > 5 * 60_000 && hm < 21 * 60_000, 'hạn giữ = min(15 phút, giờ chạy − mốc đóng bán) ≈ 20 → 15 phút', hm);
  psql(`UPDATE app_settings SET value = '60' WHERE key = 'online_booking_cutoff_minutes'`);
}
psql(`UPDATE app_settings SET value = 'false' WHERE key = 'online_payment_enabled'`);
r = await g0.post(`/public/trips/${T}/seat-picks`, { seat_codes: [A3], pickup_station_id: 3, dropoff_station_id: 6 });
ok(r.s === 503, 'tắt bán online → 503', r);
psql(`UPDATE app_settings SET value = 'true' WHERE key = 'online_payment_enabled'`);

// 17. SSE công khai
const ctl = new AbortController();
const sse = await fetch(`${B}/public/trips/${T}/events`, { signal: ctl.signal, headers: { 'X-Forwarded-For': '10.99.99.99' } });
ok(sse.status === 200 && /text\/event-stream/.test(sse.headers.get('content-type') ?? ''), 'SSE công khai mở được không cần đăng nhập', sse.status);
const reader = sse.body.getReader();
const first = new TextDecoder().decode((await reader.read()).value ?? new Uint8Array());
ok(first.includes('event: ping'), 'SSE gửi ping ngay khi nối', first);
const more = [];
for (let i = 0; i < 5; i++) more.push(fetch(`${B}/public/trips/${T}/events`, { signal: ctl.signal, headers: { 'X-Forwarded-For': '10.99.99.99' } }));
const sts = (await Promise.all(more)).map((x) => x.status);
ok(sts.includes(429), 'quá 5 luồng SSE / IP → 429', sts);
ctl.abort();

// 18. trang đơn của nhân viên
r = await anon.get('/admin/online-orders');
ok(r.s === 401, 'đơn online không đăng nhập → 401', r);
r = await admin.get('/admin/online-orders?limit=5');
ok(r.s === 200 && Array.isArray(r.j) && r.j.length <= 5 && Number(r.h.get('x-total-count')) >= 8, 'admin xem danh sách đơn + X-Total-Count', [r.s, r.h.get('x-total-count')]);
r = await admin.get('/admin/online-orders?status=paid&q=' + O1);
ok(r.s === 200 && r.j.length === 1 && r.j[0].order_code === O1 && r.j[0].ticket_count === 2 && r.j[0].total_amount_vnd === 500000, 'lọc theo trạng thái + tìm theo mã đơn', r.j);
r = await admin.get(`/admin/online-orders?q=${phoneNo(6)}`);
ok(r.s === 200 && r.j.some((o) => o.order_code === O6), 'tìm theo SĐT', r.j);
r = await admin.get('/admin/online-orders?status=bogus');
ok(r.s === 422, 'trạng thái lạ → 422', r);
const oid = (await admin.get(`/admin/online-orders?q=${O1}`)).j[0].id;
r = await admin.get(`/admin/online-orders/${oid}`);
ok(r.s === 200 && r.j.transactions.length >= 3 && r.j.webhook_events.length >= 3 && r.j.tickets.length === 2 && r.j.transactions.some((t) => t.disposition === 'duplicate_payment' && t.refund?.status === 'succeeded') && r.j.api_logs.length >= 1, 'chi tiết đơn: giao dịch, hoàn tiền, IPN, nhật ký API', { t: r.j?.transactions?.length, w: r.j?.webhook_events?.length });
ok(!JSON.stringify(r.j).includes('SecureHash') && !JSON.stringify(r.j).includes(SECRET), 'chi tiết đơn không lộ chữ ký / khóa');
r = await admin.get('/admin/online-orders/999999');
ok(r.s === 404, 'đơn không có → 404', r);
r = await admin.get('/admin/online-orders/abc');
ok(r.s === 422, 'id sai → 422', r);

// 19. tài khoản hệ thống + cài đặt + danh mục
r = await admin.get('/admin/users');
ok(r.s === 200 && !r.j.some((u) => /^system_/.test(u.username)), 'danh sách tài khoản không có system_*', r.j?.map?.((u) => u.username));
r = await admin.get('/admin/site-settings');
const ss = r.j;
ok(r.s === 200 && ss.online_booking_cutoff_minutes === 60 && ss.online_hold_minutes === 15, 'site-settings đọc', ss);
r = await admin.put('/admin/site-settings', { ...ss, online_booking_cutoff_minutes: 45 });
ok(r.s === 200 && r.j.online_booking_cutoff_minutes === 45, 'site-settings ghi cutoff 45', r);
r = await admin.put('/admin/site-settings', { ...ss, online_hold_minutes: 30 });
ok(r.s === 422, 'online_hold_minutes cố định 15, sửa → 422', r);
r = await admin.put('/admin/site-settings', ss);
ok(r.s === 200 && r.j.online_booking_cutoff_minutes === 60, 'site-settings trả lại cutoff 60', r);
r = await admin.get('/admin/stations/staff-counts');
ok(r.s === 200 && Array.isArray(r.j), 'staff-counts theo trạm', r.j?.slice?.(0, 2));
r = await admin.get('/admin/employees?limit=2&unassigned=1');
ok(r.s === 200 && r.h.get('x-total-count') !== null, 'employees: lọc unassigned + X-Total-Count', r.h.get('x-total-count'));
const lay = q1(`SELECT default_layout_id FROM vehicle_types WHERE default_layout_id IS NOT NULL LIMIT 1`);
const vt = await admin.post('/admin/vehicle-types', { name: `Loại ${sfx}`, scope: 'line', is_passenger: true, is_cargo: false, seat_count: 20, default_layout_id: Number(lay), amenities: [' Wifi ', 'Nước uống', 'Wifi'] });
ok(vt.s === 201 && JSON.stringify(vt.j.amenities) === JSON.stringify(['Wifi', 'Nước uống']), 'loại xe: amenities được cắt + khử trùng', vt.j);
const tp = await admin.post('/admin/trips', { direction_id: Number(tpl[0]), route_id: Number(tpl[1]), from_station_id: 3, to_station_id: 6, depart_time: '11:00', depart_date: day(3), vehicle_type_id: 2, name: `DUR-${sfx}`, pickup_station_ids: [], duration_min: 330 });
ok((tp.s === 201 || tp.s === 200) && tp.j.duration_min === 330, 'phơi: duration_min lưu và trả về', tp.j);

// 98. Trung chuyển (C32 mở rộng: frontend chọn điểm trung chuyển đón / trả ở bước Hành khách)
{
  const SC = codes.slice(24, 30);
  const gs = await guest();
  // Trung chuyển = ĐIỂM DỪNG (stop_stations) của trạm đón / trả khách đã chọn (không phải trạm giữa lộ trình), giá = giá chặng đã chọn.
  r = await gs.get(`/public/trips/${T}/shuttle-stations`);
  ok(r.s === 200 && r.j.pickups.length === 1 && r.j.pickups[0].id === 1 && r.j.pickups[0].name === 'Ngã tư Thủ Đức' && r.j.pickups[0].address === 'Xa lộ Hà Nội, Thủ Đức' && r.j.pickups[0].price === 250000, 'shuttle-stations: điểm đón = điểm dừng của trạm đi (3)', r.j);
  ok(r.j.dropoffs.length === 1 && r.j.dropoffs[0].id === 2 && r.j.dropoffs[0].name === 'Chợ Long Xuyên' && r.j.dropoffs[0].address === 'Nguyễn Huệ, Long Xuyên' && r.j.dropoffs[0].price === 250000, 'shuttle-stations: điểm trả = điểm dừng của trạm đến (6)', r.j);
  r = await gs.get(`/public/trips/${T}/shuttle-stations?pickup_station_id=2&dropoff_station_id=6`);
  ok(r.s === 200 && r.j.pickups.length === 1 && r.j.pickups[0].id === 4 && r.j.pickups[0].price === 250000 && r.j.dropoffs.length === 1 && r.j.dropoffs[0].id === 2, 'shuttle-stations: theo trạm khách chọn (2→6) → điểm dừng của trạm 2 và trạm 6', r.j);
  r = await gs.get(`/public/trips/${T}/shuttle-stations?pickup_station_id=6&dropoff_station_id=3`);
  ok(r.s === 422, 'shuttle-stations: chặng sai chiều → 422', r);
  r = await gs.get('/public/trips/999999/shuttle-stations'); ok(r.s === 409 && code(r) === 'TRIP_CLOSED', 'shuttle-stations: chuyến lạ → 409 TRIP_CLOSED', r);

  // đặt có trung chuyển đón: vé vẫn đi chặng 3→6 đã chọn, chỉ ghi điểm dừng
  r = await gs.post('/public/payment-orders', orderBody(T, [SC[0]], 3, 6, 81, { shuttle_pickup_stop_id: 1 }));
  ok(r.s === 201 && r.j.total_amount_vnd === 250000, 'đơn có trung chuyển đón: tiền theo chặng 3→6 (không đổi giá)', r);
  const code1 = r.j?.order_code;
  r = await gs.get(`/public/payment-orders/${code1}`);
  ok(r.s === 200 && r.j.pickup_name === 'Bến xe Miền Đông' && r.j.shuttle_pickup_name === 'Ngã tư Thủ Đức' && r.j.shuttle_dropoff_name === null && r.j.dropoff_name && r.j.dropoff_name !== r.j.pickup_name, 'đọc đơn: pickup_name = trạm, shuttle_pickup_name = tên điểm dừng', r.j);
  ok(q1(`SELECT t.from_station_id || '|' || t.to_station_id || '|' || t.booked_station_id || '|' || t.pickup_stop_id || '|' || t.pickup_address FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${code1}'`) === '3|6|3|1|Ngã tư Thủ Đức', 'DB: vé giữ trạm đi / đến đã chọn (3→6), pickup_stop_id + pickup_address = điểm dừng (không phải địa chỉ trạm)');
  // trung chuyển trả: vé vẫn đi chặng 3→6
  const gs3 = await guest();
  r = await gs3.post('/public/payment-orders', orderBody(T, [SC[1]], 3, 6, 83, { shuttle_dropoff_stop_id: 2 }));
  ok(r.s === 201 && r.j.total_amount_vnd === 250000, 'đơn có trung chuyển trả: tiền theo chặng 3→6', r);
  const dropCode = r.j?.order_code;
  r = await gs3.get(`/public/payment-orders/${dropCode}`);
  ok(r.j?.shuttle_dropoff_name === 'Chợ Long Xuyên' && r.j.shuttle_pickup_name === null && r.j.dropoff_name !== 'Chợ Long Xuyên', 'đọc đơn: shuttle_dropoff_name = tên điểm dừng', r.j);
  ok(q1(`SELECT t.to_station_id || '|' || t.dropoff_stop_id || '|' || t.dropoff_address FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${dropCode}'`) === '6|2|Chợ Long Xuyên', 'DB: vé trả giữ trạm đến 6, dropoff_stop_id + dropoff_address = điểm dừng');
  // sai
  const gs4 = await guest();
  r = await gs4.post('/public/payment-orders', orderBody(T, [SC[2]], 3, 6, 84, { shuttle_pickup_stop_id: 2 })); ok(r.s === 422, 'điểm dừng của trạm khác (không thuộc trạm đón) → 422', r);
  r = await gs4.post('/public/payment-orders', orderBody(T, [SC[2]], 3, 6, 84, { shuttle_dropoff_stop_id: 1 })); ok(r.s === 422, 'điểm dừng của trạm đi làm điểm trả → 422', r);
  r = await gs4.post('/public/payment-orders', orderBody(T, [SC[2]], 3, 6, 84, { shuttle_pickup_stop_id: 99999 })); ok(r.s === 422, 'điểm dừng không tồn tại → 422', r);
  psql(`UPDATE stop_stations SET active = false WHERE id = 1`);
  r = await gs4.post('/public/payment-orders', orderBody(T, [SC[2]], 3, 6, 84, { shuttle_pickup_stop_id: 1 })); ok(r.s === 422, 'điểm dừng đã ngừng hoạt động → 422', r);
  r = await gs4.get(`/public/trips/${T}/shuttle-stations`); ok(r.s === 200 && r.j.pickups.length === 0, 'shuttle-stations: điểm dừng ngừng hoạt động không còn trong danh sách', r.j);
  psql(`UPDATE stop_stations SET active = true WHERE id = 1`);
  r = await gs4.post('/public/payment-orders', orderBody(T, [SC[2]], 3, 6, 84, { shuttle_pickup_stop_id: null, shuttle_dropoff_stop_id: null }));
  ok(r.s === 201, 'shuttle null = không dùng trung chuyển', r);
  // tra cứu theo mã vé + SĐT trả tên trung chuyển
  const tn = q1(`SELECT t.ticket_no FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${code1}'`);
  r = await anon.get(`/public/tickets/lookup?ticket_no=${tn}&phone=${phoneNo(81)}`);
  ok(r.s === 200 && r.j.shuttle_pickup_name === 'Ngã tư Thủ Đức' && r.j.pickup_name === 'Bến xe Miền Đông', 'lookup: vé trả shuttle_pickup_name + pickup_name chính', r.j);
  r = await admin.get('/admin/online-orders?limit=5');
  const one = r.j?.[0] ? (await admin.get(`/admin/online-orders/${q1(`SELECT id FROM payment_orders WHERE order_code = '${code1}'`)}`)).j : null;
  ok(one && one.shuttle_pickup_name === 'Ngã tư Thủ Đức' && one.pickup_name === 'Bến xe Miền Đông', 'admin: chi tiết đơn có tên trung chuyển', one && { p: one.pickup_name, s: one.shuttle_pickup_name });
  // điều xe trung chuyển: đơn chưa trả tiền chưa hiện ở tab Trung chuyển; trả xong mới hiện, kèm địa chỉ điểm trung chuyển
  const rowsOf = async () => { const x = await admin.get(`/transship/rows?date=${day(2)}`); return x.j?.rows ?? x.j ?? []; };
  const tn3 = q1(`SELECT t.ticket_no FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${code1}'`);
  ok(!(await rowsOf()).some((x) => x.ticket_no === tn3), 'tab Trung chuyển: đơn web chưa thanh toán chưa hiện');
  r = await gs.post(`/public/payment-orders/${code1}/pay`); ok(r.s === 200, 'trả đơn có trung chuyển', r);
  r = await ipn(`${code1}T1`, 250000); ok(r.s === 200 && r.j?.RspCode === '00', 'IPN đơn có trung chuyển đón', r.j);
  let row = (await rowsOf()).find((x) => x.ticket_no === tn3);
  ok(row && row.guest_type === 'Trung chuyển' && row.ticket_status === 'sold' && row.pickup_address === 'Ngã tư Thủ Đức' && row.pickup_stop_id === 1 && row.from_station_id === 3 && row.pickup?.status === 'waiting', 'tab Trung chuyển: đơn web đã trả hiện kèm điểm dừng đón (trạm đi vẫn là 3)', row);
  r = await gs3.post(`/public/payment-orders/${dropCode}/pay`); ok(r.s === 200, 'trả đơn có trung chuyển trả', r);
  r = await ipn(`${dropCode}T1`, 250000); ok(r.s === 200 && r.j?.RspCode === '00', 'IPN đơn có trung chuyển trả', r.j);
  const tn4 = q1(`SELECT t.ticket_no FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${dropCode}'`);
  row = (await rowsOf()).find((x) => x.ticket_no === tn4);
  ok(row && row.dropoff_address === 'Chợ Long Xuyên' && row.dropoff_stop_id === 2 && row.to_station_id === 6 && row.dropoff?.status === 'waiting', 'tab Trung chuyển: đơn web có trung chuyển trả hiện điểm dừng trả', row);
  // điều xe trung chuyển cho đơn web: cùng đường điều phối với vé quầy (gán tài xế + xe, đón xong, in vé, ghi chú, khóa SĐT, hủy)
  {
    const etypes = (await admin.get('/admin/employee-types')).j ?? [];
    const dt = etypes.find((t) => t.code === 'shuttle_driver');
    const dr = await admin.post('/admin/employees', { employee_type_id: dt?.id, full_name: `Tài xế web ${Date.now() % 100000}`, phone_number: '0909555666', email: null, address: null, license: 'D', license_expiry: '2030-01-01', hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [3], primary_station_id: 3, region_keys: [], reason: null });
    ok(dr.s === 201, 'tạo tài xế trung chuyển để điều xe đơn web', dr);
    const opt = (await admin.get('/transship/options')).j;
    const veh = opt?.vehicles?.[0];
    ok(dr.j?.id && veh, 'có tài xế và xe trung chuyển để điều', opt && { v: opt.vehicles?.length });
    const tid3 = q1(`SELECT t.id FROM tickets t WHERE t.ticket_no = '${tn3}'`);
    const tgt = (leg) => ({ ticket_id: Number(tid3), pickup_request_id: null, leg });
    // chặng đón đã done xếp theo ngày hoàn tất (TC-13), nên đọc ?date=all
    const allRows = async () => { const x = await admin.get('/transship/rows?date=all'); return x.j?.rows ?? x.j ?? []; };
    r = await admin.post('/transship/legs/update', { items: [tgt('pickup')], driver_id: dr.j?.id, vehicle_id: veh?.id, clear_driver: false });
    ok(r.s === 200 || r.s === 201, 'điều xe: gán tài xế + xe cho chặng đón đơn web', r);
    row = (await allRows()).find((x) => x.ticket_no === tn3);
    ok(row?.pickup?.driver_id === dr.j?.id && row.pickup.vehicle_id === veh?.id && row.pickup.status === 'done', 'chặng đón đơn web đã trả + có tài xế → Đã đón (như vé quầy)', row?.pickup);
    r = await admin.post('/transship/legs/print-tickets', { items: [tgt('pickup')] });
    ok(r.s === 200, 'in vé trung chuyển cho đơn web', r);
    r = await admin.patch('/transship/legs/driver-note', { ...tgt('pickup'), driver_note: 'Khách đứng trước cổng' });
    ok(r.s === 200, 'ghi chú tài xế cho đơn web', r);
    row = (await allRows()).find((x) => x.ticket_no === tn3);
    ok(row?.pickup?.ticket_printed_at && row.pickup.driver_note === 'Khách đứng trước cổng', 'dòng đơn web có giờ in vé và ghi chú tài xế', row?.pickup);
    // vé web đã có tài xế: khóa SĐT chính như vé quầy (TC-21 c)
    const tk = (await admin.get(`/booking/trips/${T}/seat-map`)).j?.tickets?.find((x) => String(x.ticket_id) === String(tid3));
    if (tk) {
      const ed = await admin.patch(`/booking/tickets/${tid3}`, { customer_name: tk.customer_name, phone: phoneNo(77), phone_extra: tk.phone_extra, guest_type: tk.guest_type, from_station_id: tk.from_station_id, to_station_id: tk.to_station_id, first_stop: tk.first_stop, last_stop: tk.last_stop, pickup_address: tk.pickup_address, dropoff_address: tk.dropoff_address, has_luggage: false, luggage_note: null, note: tk.note, agent_id: tk.agent_id, unit_price: tk.unit_price, is_double_seat: false, zero_price_reason: null, deposit_amount: tk.deposit_amount, deposit_method: tk.deposit_method ?? 'Tiền mặt', price_scope: 'one' });
      ok(ed.s >= 400 && ed.s < 500, 'vé web đã điều xe: đổi SĐT chính bị chặn (4xx)', ed);
    }
    // quầy hủy vé web đã trả: chặng đón đã Đã đón giữ nguyên làm lịch sử, dòng hiện nhãn đã hủy
    r = await admin.post(`/booking/trips/${T}/cancel-seats`, { seat_codes: [q1(`SELECT seat_code FROM trip_seats WHERE ticket_id = ${tid3} LIMIT 1`)], ticket_id: Number(tid3), reason: 'khách báo hủy' });
    ok(r.s === 200 || r.s === 201, 'quầy hủy vé web đã trả', r);
    row = (await allRows()).find((x) => x.ticket_no === tn3);
    ok(!row || row.ticket_status === 'cancelled', 'vé web đã hủy: dòng điều xe hiện nhãn đã hủy hoặc ẩn', row && row.ticket_status);
  }
  // POST /public/bookings: hợp đồng đặt vé hiện có của frontend (storefrontApi.createBooking)
  {
    const gb = await guest();
    const bb = (seat, o = {}) => ({ trip_id: T, seat_codes: [seat], pickup_station_id: 3, dropoff_station_id: 6, shuttle_pickup_stop_id: null, shuttle_dropoff_stop_id: null, passenger_name: 'Khách Web', phone: phoneNo(91), email: null, note: null, ...o });
    r = await gb.post('/public/bookings', bb(SC[3]));
    ok(r.s === 201 && r.j.status === 'hold' && r.j.ticket_no && r.j.seat_codes[0] === SC[3] && r.j.total === 250000 && r.j.hold_until && r.j.passenger_name === 'Khách Web' && r.j.phone.includes('****') && r.j.pickup_name === 'Bến xe Miền Đông' && r.j.shuttle_pickup_name === null && r.j.order_code, 'POST /public/bookings → BookedTicket giữ chỗ', r);
    const bk = r.j?.ticket_no;
    r = await anon.get(`/public/tickets/lookup?ticket_no=${bk}&phone=${phoneNo(91)}`);
    ok(r.s === 200 && r.j.ticket_no === bk, 'tra cứu được vé vừa đặt bằng /public/bookings', r);
    const gb2 = await guest();
    r = await gb2.post('/public/bookings', bb(SC[3], { phone: phoneNo(92) }));
    ok(r.s === 409 && code(r) === 'SEAT_TAKEN', '/public/bookings: ghế vừa bị người khác lấy → 409 SEAT_TAKEN', r);
    // cùng phiên đặt lại: đơn chờ cũ bị thay, ghế cũ nhả (FE không có nút hủy)
    const oldOrder = (await gb.get(`/public/tickets/lookup?ticket_no=${bk}&phone=${phoneNo(91)}`)).j?.order_code ?? null;
    r = await gb.post('/public/bookings', bb(SC[4]));
    ok(r.s === 201 && r.j.seat_codes[0] === SC[4] && r.j.order_code, '/public/bookings: cùng phiên đặt lại → 201, thay đơn chờ cũ', r);
    ok(q1(`SELECT status FROM tickets WHERE ticket_no = '${bk}'`) === 'cancelled', 'đơn chờ cũ bị thay: vé cũ → cancelled', oldOrder);
    r = await gb2.post('/public/bookings', bb(SC[3], { phone: phoneNo(92), shuttle_pickup_station_id: 1, shuttle_dropoff_station_id: null })); // tên cũ của trường vẫn nhận, hiểu là id điểm dừng
    ok(r.s === 201 && r.j.total === 250000 && r.j.shuttle_pickup_name === 'Ngã tư Thủ Đức' && r.j.seat_codes.length === 1, '/public/bookings: có trung chuyển đón (ghế vừa nhả)', r);
    // nhân viên bán tại quầy vé web đang chờ: đơn → paid, giao dịch mở bị hủy, IPN muộn → hoàn tiền; sửa/hủy vẫn bị chặn
    {
      const hid = q1(`SELECT t.id FROM tickets t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${r.j.order_code}'`);
      await gb2.post(`/public/payment-orders/${r.j.order_code}/pay`);
      const sale = await admin.post(`/booking/trips/${T}/cancel-seats`, { seat_codes: [SC[3]], reason: 'thử' });
      ok(sale.s === 409 && code(sale) === 'ONLINE_HOLD', 'quầy không hủy được vé web đang chờ (ONLINE_HOLD)', sale);
      psql(`UPDATE trips SET vehicle_id = (SELECT id FROM vehicles WHERE vehicle_type_id = trips.vehicle_type_id LIMIT 1) WHERE id = ${T} AND vehicle_id IS NULL`);
      const sell = await admin.post(`/booking/tickets/${hid}/sell`, { payment_method: 'Tiền mặt' });
      ok(sell.s === 200 && q1(`SELECT status FROM tickets WHERE id = ${hid}`) === 'sold', 'quầy bán (thu tiền) được vé web đang chờ', sell);
      ok(q1(`SELECT status FROM payment_orders WHERE order_code = '${r.j.order_code}'`) === 'paid', 'đơn web → paid sau bán tại quầy');
      ok(q1(`SELECT string_agg(t.status, ',') FROM payment_transactions t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${r.j.order_code}'`) === 'cancelled', 'giao dịch cổng đang mở bị hủy sau bán tại quầy');
    }
    r = await gb2.post('/public/bookings', bb(SC[5], { phone: 'abc' }));
    ok(r.s === 422, '/public/bookings: SĐT sai → 422', r);
    r = await gb2.post('/public/bookings', bb(SC[5], { trip_id: 999999 }));
    ok(r.s === 409 && code(r) === 'TRIP_CLOSED', '/public/bookings: chuyến lạ → 409 TRIP_CLOSED', r);
  }
}

server.close();
// 99. Captcha Turnstile thật (chạy với CAPTCHA_TEST=pass|fail và API khởi động kèm TURNSTILE_SECRET_KEY là khóa thử của Cloudflare: 1x…AA luôn đạt, 2x…AA luôn rớt)
if (process.env.CAPTCHA_TEST) {
  psql(`UPDATE app_settings SET value = 'true' WHERE key = 'online_captcha_enabled'`);
  const gc = await guest();
  psql(`UPDATE guest_sessions SET captcha_required = TRUE WHERE id = (SELECT max(id) FROM guest_sessions)`);
  r = await gc.post('/public/payment-orders', orderBody(T, [A7], 3, 6, 91));
  ok(r.s === 422 && code(r) === 'CAPTCHA_REQUIRED', 'phiên nghi ngờ thiếu token → 422 CAPTCHA_REQUIRED', r);
  r = await gc.post('/public/payment-orders', orderBody(T, [A7], 3, 6, 91, { captcha_token: 'XXXX.DUMMY.TOKEN.XXXX' }));
  if (process.env.CAPTCHA_TEST === 'pass') ok(r.s === 201, 'Turnstile xác nhận đạt → tạo đơn', r);
  else ok(r.s === 422 && code(r) === 'CAPTCHA_REQUIRED', 'Turnstile xác nhận rớt → 422', r);
}

await admin.post('/auth/logout'); // trả phiên admin để sweep khác đăng nhập được (một phiên một tài khoản)
console.log(`\nonline-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
