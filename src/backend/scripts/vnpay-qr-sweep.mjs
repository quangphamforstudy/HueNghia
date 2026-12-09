// Quét thanh toán VNPAY-QR (MMS): tạo QR thật trên sandbox VNPAY, rồi VNPAY GIẢ (cổng mock) cho thông báo thanh toán, đối soát CheckTrans, hoàn tiền.
// CHỈ chạy trên DB test. API phải chạy với (khóa là khóa sandbox VNPAY cấp, NOTIFY_SECRET tự đặt):
//   ONLINE_PAYMENT_PROVIDER=VNPAY_QR VNPAYQR_SANDBOX_APP_ID=MERCHANT VNPAYQR_SANDBOX_CREATE_SECRET=... VNPAYQR_SANDBOX_CHECK_SECRET=... VNPAYQR_SANDBOX_REFUND_SECRET=... VNPAYQR_SANDBOX_NOTIFY_SECRET=...
//   PUBLIC_WEB_URL=http://web.test ONLINE_JOB_MS=3000 ZALO_ZNS_MODE=mock ZALO_MOCK_OTP=123456
// Script cần CÙNG các biến VNPAYQR_SANDBOX_*_SECRET trong môi trường:
//   API=http://localhost:8092/api TEST_DB=huenghia_sweep_test node scripts/vnpay-qr-sweep.mjs
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const B = process.env.API ?? 'http://localhost:8092/api';
const DB = process.env.TEST_DB ?? 'huenghia_sweep_test';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
const K = { create: process.env.VNPAYQR_SANDBOX_CREATE_SECRET, check: process.env.VNPAYQR_SANDBOX_CHECK_SECRET, refund: process.env.VNPAYQR_SANDBOX_REFUND_SECRET, notify: process.env.VNPAYQR_SANDBOX_NOTIFY_SECRET };
const MOCK_PORT = Number(process.env.MOCK_PORT ?? 9098);
const MERCHANT = '1600609444', TERMINAL = 'HNGTE111';
if (!/test|clean/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
if (!K.create || !K.check || !K.refund || !K.notify) { console.log('Thiếu VNPAYQR_SANDBOX_*_SECRET trong môi trường của script.'); process.exit(1); }
const psql = (sql) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${DB} -v ON_ERROR_STOP=1 -tA -F"|"`, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const q1 = (sql) => psql(sql).split('\n')[0] ?? '';
const md5 = (s) => createHash('md5').update(s, 'utf8').digest('hex').toUpperCase();

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 500) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 25_000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(500); } return false; }

let ipSeq = 0;
const sfx = Date.now().toString().slice(-5);
class Client {
  jar = {}; custPhone = null;
  constructor(ip) { this.ip = ip ?? `10.${Number(sfx.slice(0, 3)) % 250}.${Number(sfx.slice(3)) % 250}.${++ipSeq}`; }
  get cookie() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '); }
  async raw(method, path, body) {
    const res = await fetch(B + path, { method, redirect: 'manual', headers: { 'X-Forwarded-For': this.ip, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) { const kv = c.split(';')[0]; const i = kv.indexOf('='); this.jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  async ensureCustomer(phone) {
    if (this.custPhone === phone) return;
    let r = await this.raw('POST', '/customer/auth/login', { phone, password: 'Test12345' });
    if (r.s !== 200) {
      for (let i = 0; i < 3; i++) { r = await this.raw('POST', '/customer/auth/otp', { phone, purpose: 'register' }); if (r.s !== 429) break; await sleep(1300); }
      r = await this.raw('POST', '/customer/auth/register', { phone, otp: '123456', full_name: 'Khách QR', password: 'Test12345', consent: true });
    }
    if (r.s === 200 || r.s === 201) this.custPhone = phone;
  }
  async call(method, path, body) { if (method === 'POST' && path === '/public/payment-orders') await this.ensureCustomer(body.contact_phone); return this.raw(method, path, body); }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b ?? {});
}

// ---------- VNPAY giả: CheckTrans + Refund (CreateQR gọi thẳng sandbox thật ở bước 1) ----------
const mock = { paid: new Map(), refundCode: '00', refundCalls: [], checkCalls: 0 };
const server = createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    let body = {}; try { body = JSON.parse(b); } catch { /* bỏ */ }
    let out;
    if (req.url.includes('CheckTrans')) {
      mock.checkCalls++;
      const okSig = body.checkSum === md5([body.payDate, body.txnId, body.merchantCode, body.terminalID, K.check].join('|')).toLowerCase();
      const hit = mock.paid.get(body.txnId);
      if (!okSig) out = { code: '06', message: 'False checkSum' };
      else if (!hit) out = { code: '01', message: 'Transaction not found', checkSum: md5('01Transaction not found') };
      else {
        out = { code: '00', message: 'Giao dich thanh cong.', masterMerchantCode: 'A000000775', merchantCode: MERCHANT, terminalID: TERMINAL, billNumber: body.txnId, txnId: body.txnId, payDate: '09/12/2026 20:00:00', qrTrace: hit.trace, bankCode: 'VNPAYEWALLET', debitAmount: String(hit.amount), realAmount: String(hit.amount) };
        out.checkSum = md5([out.masterMerchantCode, out.merchantCode, out.terminalID, out.txnId, out.payDate, out.bankCode, out.qrTrace, out.debitAmount, out.realAmount, K.check].join('|'));
      }
    } else {
      mock.refundCalls.push(body);
      const want = md5([K.refund, body.merchantCode, body.qrTrace, body.payTxnId, body.refundTxnId, body.typeRefund, body.amount, body.payDate].join('')).toLowerCase();
      const okSig = body.checkSum === want;
      out = { code: okSig ? mock.refundCode : '01', message: okSig ? 'Refund Success.' : 'Checksum is wrong', qrTraceRefund: '000000521', refundDate: '20261209200500' };
      out.checkSum = md5(out.code + out.message + out.qrTraceRefund + out.refundDate);
    }
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out));
  });
});
await new Promise((r) => server.listen(MOCK_PORT, r));

// ---------- thông báo thanh toán ----------
const anon = new Client('10.250.250.250');
const notifyBody = (txnId, amount, o = {}) => {
  const b = { code: '00', message: 'Tru tien thanh cong', msgType: '1', txnId, qrTrace: `T${Date.now().toString().slice(-8)}${++ipSeq}`, bankCode: 'VIETCOMBANK', mobile: '0989511021', accountNo: '', amount: String(amount), payDate: '20261209200000', merchantCode: MERCHANT, terminalId: TERMINAL, ...o };
  b.checksum = md5([b.code, b.msgType, b.txnId, b.qrTrace, b.bankCode, b.mobile, b.accountNo, b.amount, b.payDate, b.merchantCode, K.notify].join('|'));
  return b;
};
const notify = (txnId, amount, o) => anon.post('/payments/vnpay-qr/notify', notifyBody(txnId, amount, o));

// ---------- dữ liệu thử ----------
const admin = new Client('10.250.250.251');
psql("UPDATE users SET must_change_password = false, failed_login_count = 0, failed_login_locked_at = NULL WHERE username = 'admin'; DELETE FROM user_sessions WHERE user_id = (SELECT user_id FROM users WHERE username = 'admin')");
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
ok(r.s === 200, 'admin đăng nhập', r);
psql(`INSERT INTO station_prices (from_station_id, to_station_id, vehicle_type_id, price) VALUES (3, 6, 2, 100000) ON CONFLICT DO NOTHING;
      UPDATE app_settings SET value = '10' WHERE key = 'online_max_open_orders_per_ip';
      UPDATE app_settings SET value = '50' WHERE key = 'online_max_orders_per_ip_per_hour';
      UPDATE app_settings SET value = '60' WHERE key = 'online_booking_cutoff_minutes';
      UPDATE app_settings SET value = 'true' WHERE key = 'online_payment_enabled';`);
const realBase = q1("SELECT api_base_url FROM payment_providers WHERE code = 'VNPAY_QR' AND environment = 'sandbox'").replace(/^http:\/\/localhost:\d+$/, 'https://doitac-tran.vnpaytest.vn');
ok(realBase.startsWith('https://doitac-tran.vnpaytest.vn'), 'dòng cổng VNPAY_QR sandbox có sẵn (migration)', realBase);
const useReal = () => psql(`UPDATE payment_providers SET api_base_url = '${realBase}' WHERE code = 'VNPAY_QR' AND environment = 'sandbox'`);
const useMock = () => psql(`UPDATE payment_providers SET api_base_url = 'http://localhost:${MOCK_PORT}' WHERE code = 'VNPAY_QR' AND environment = 'sandbox'`);
useReal();
const tpl = q1("SELECT direction_id || '|' || route_id FROM trips WHERE id = 4").split('|');
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const t = await admin.post('/admin/trips', { direction_id: Number(tpl[0]), route_id: Number(tpl[1]), from_station_id: 3, to_station_id: 6, depart_time: '10:00', depart_date: day(2), vehicle_type_id: 2, name: `QR-${sfx}`, pickup_station_ids: [2] });
ok(t.s === 201 || t.s === 200, 'tạo phơi', t);
const T = t.j?.id ?? t.j?.trip_id;
const phoneNo = (n) => `09${sfx}${String(n).padStart(3, '0')}`.slice(0, 10);
const key = () => `k${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const orderBody = (seats, n) => ({ trip_id: T, seat_codes: seats, pickup_station_id: 3, dropoff_station_id: 6, contact_name: `Khách ${n}`, contact_phone: phoneNo(n), contact_email: `k${n}@example.com`, idempotency_key: key() });
const g0 = new Client(); await g0.post('/public/session');
const seatRes = await g0.get(`/public/trips/${T}/seats?pickup_station_id=3&dropoff_station_id=6`);
const seatList = (seatRes.j ?? []).map((s) => s.code);
const [A1, A2, A3, A4] = seatList;
ok(seatList.length >= 4, 'phơi có ghế', seatRes);
async function mkOrder(seats, n) {
  const g = new Client(); await g.post('/public/session');
  const o = await g.post('/public/payment-orders', orderBody(seats, n));
  ok(o.s === 201, `tạo đơn ${n}`, o);
  return { g, code: o.j?.order_code, total: o.j?.total_amount_vnd };
}
const txnOf = (orderCode) => q1(`SELECT t.id || '|' || t.merchant_ref || '|' || t.status FROM payment_transactions t JOIN payment_orders o ON o.id = t.payment_order_id WHERE o.order_code = '${orderCode}' ORDER BY t.id DESC LIMIT 1`).split('|');
const orderStatus = (c) => q1(`SELECT status FROM payment_orders WHERE order_code = '${c}'`);

// ===== 1. tạo QR THẬT trên sandbox VNPAY =====
console.log('== Q1. tạo QR (sandbox VNPAY thật)');
const o1 = await mkOrder([A1], 1);
r = await o1.g.post(`/public/payment-orders/${o1.code}/pay`);
ok(r.s === 200 && r.j.provider === 'vnpay_qr' && r.j.checkout_url === null && /^000201/.test(r.j.qr_data ?? '') && r.j.expires_at, 'pay → qr_data (EMVCo, bắt đầu 000201), checkout_url null', r);
const qrData = r.j?.qr_data ?? '';
const [id1, ref1] = txnOf(o1.code);
ok(qrData.includes(ref1) && qrData.includes(TERMINAL) && qrData.includes(String(o1.total)), 'chuỗi QR chứa mã lần thử, terminal và số tiền', { ref1, total: o1.total });
const r2 = await o1.g.post(`/public/payment-orders/${o1.code}/pay`);
ok(r2.s === 200 && r2.j.qr_data === qrData, 'bấm pay lần nữa trả lại ĐÚNG QR đang mở (không tạo lần thử mới)', r2);
ok(q1(`SELECT count(*) FROM payment_transactions WHERE payment_order_id = (SELECT id FROM payment_orders WHERE order_code = '${o1.code}')`) === '1', 'chỉ 1 lần thử thanh toán');
ok(Number(q1("SELECT count(*) FROM payment_api_logs WHERE operation = 'build_checkout' AND result = 'ok' AND provider_id = (SELECT id FROM payment_providers WHERE code = 'VNPAY_QR' AND environment = 'sandbox')")) >= 1, 'nhật ký API ghi lần tạo QR');
ok(!q1("SELECT request_body::text FROM payment_api_logs WHERE operation = 'build_checkout' ORDER BY id DESC LIMIT 1").includes(K.create), 'nhật ký không lộ secretKey');
useMock();

// ===== 2. thông báo thanh toán =====
console.log('== Q2. thông báo thanh toán');
r = await anon.post('/payments/vnpay-qr/notify', { ...notifyBody(ref1, o1.total), checksum: 'SAI' });
ok(r.s === 200 && r.j.code === '06', 'sai checksum → 06', r);
r = await anon.post('/payments/vnpay-qr/notify', {});
ok(r.s === 200 && r.j.code === '06', 'body rỗng → 06 (không lỗi 500)', r);
r = await notify('KHONGCO123T1', 100000);
ok(r.j.code === '04', 'mã lần thử lạ → 04', r);
r = await notify(ref1, o1.total + 1000);
ok(r.j.code === '07' && String(r.j.data?.amount) === String(o1.total), 'sai số tiền → 07 kèm số tiền đúng', r);
ok(orderStatus(o1.code) === 'awaiting_payment', 'sai số tiền: đơn vẫn chờ thanh toán');
r = await notify(ref1, o1.total, { code: '51', message: 'khong du so du' });
ok(r.j.code === '04' && orderStatus(o1.code) === 'awaiting_payment', 'VNPAY báo trừ tiền lỗi → 04, đơn không đổi', r);
r = await notify(ref1, o1.total);
ok(r.s === 200 && r.j.code === '00' && r.j.data?.txnId === ref1, 'thông báo đúng → 00', r);
ok(orderStatus(o1.code) === 'paid', 'đơn chuyển paid');
ok(q1(`SELECT string_agg(status, ',') FROM tickets WHERE payment_order_id = (SELECT id FROM payment_orders WHERE order_code = '${o1.code}')`) === 'sold', 'vé chuyển sold');
ok(q1(`SELECT provider_trans_no IS NOT NULL AND pay_channel = 'VIETCOMBANK' AND disposition = 'applied_to_order' FROM payment_transactions WHERE id = ${id1}`) === 't', 'giao dịch lưu qrTrace, ngân hàng, disposition');
ok(q1(`SELECT confirmed_at = '2026-12-09 13:00:00+00' FROM payment_transactions WHERE id = ${id1}`) === 't', 'confirmed_at = payDate VNPAY báo (20:00 giờ VN)');
r = await notify(ref1, o1.total);
ok(r.j.code === '03', 'thông báo lặp → 03 đã thanh toán', r);
ok(q1(`SELECT count(*) FROM ticket_payments WHERE payment_txn_id = ${id1}`) === '1', 'không ghi thu tiền lần hai');
ok(Number(q1(`SELECT count(*) FROM payment_webhook_events WHERE payment_txn_id = ${id1}`)) >= 3, 'sự kiện thông báo được lưu');
const lastPayload = q1(`SELECT payload::text FROM payment_webhook_events WHERE payment_txn_id = ${id1} ORDER BY id DESC LIMIT 1`);
ok(!lastPayload.includes('0989511021') && !lastPayload.includes('checksum'), 'payload lưu không chứa SĐT / checksum', lastPayload);
r = await o1.g.get(`/public/payment-orders/${o1.code}`);
ok(r.s === 200 && r.j.status === 'paid', 'API đơn cho khách báo paid', r);

// ===== 3. QR hết hạn =====
console.log('== Q3. QR hết hạn');
const o2 = await mkOrder([A2], 2);
useReal();
r = await o2.g.post(`/public/payment-orders/${o2.code}/pay`);
useMock();
const [id2, ref2] = txnOf(o2.code);
ok(!!ref2 && r.s === 200, 'đơn 2 có QR', r);
psql(`UPDATE payment_transactions SET expires_at = now() - interval '5 minutes' WHERE id = ${id2}`);
r = await notify(ref2, o2.total);
ok(r.j.code === '09', 'thông báo sau hạn QR → 09 (để VNPAY hoàn tiền)', r);
ok(q1(`SELECT status FROM payment_transactions WHERE id = ${id2}`) !== 'succeeded' && orderStatus(o2.code) !== 'paid', 'hết hạn: không phát vé');
ok(q1(`SELECT count(*) FROM payment_refunds WHERE payment_txn_id = ${id2}`) === '0', 'hết hạn: ta KHÔNG tự hoàn (VNPAY hoàn khi ta trả mã khác 00)');

// ===== 4. đối soát CheckTrans =====
console.log('== Q4. đối soát CheckTrans (job nền)');
const o3 = await mkOrder([A3], 3);
useReal();
r = await o3.g.post(`/public/payment-orders/${o3.code}/pay`);
useMock();
ok(r.s === 200 && r.j.qr_data, 'đơn 3 có QR', r);
const [id3, ref3] = txnOf(o3.code);
const TRACE3 = `77${sfx}${Date.now().toString().slice(-5)}`; // qrTrace duy nhất mỗi lần chạy (DB có unique index payment_transactions_trans_no_uq)
mock.paid.set(ref3, { trace: TRACE3, amount: o3.total });
psql(`UPDATE payment_transactions SET created_at = now() - interval '3 minutes' WHERE id = ${id3}`);
ok(await until(() => orderStatus(o3.code) === 'paid'), 'job đối soát hỏi CheckTrans thấy đã trả → đơn paid');
ok(q1(`SELECT provider_trans_no || '|' || pay_channel FROM payment_transactions WHERE id = ${id3}`) === `${TRACE3}|VNPAYEWALLET`, 'lưu qrTrace + ngân hàng từ CheckTrans');
ok(mock.checkCalls >= 1, 'đã gọi CheckTrans với checksum đúng');

const o4 = await mkOrder([A4], 4);
useReal();
await o4.g.post(`/public/payment-orders/${o4.code}/pay`);
useMock();
const [id4] = txnOf(o4.code);
psql(`UPDATE payment_transactions SET created_at = now() - interval '3 minutes', expires_at = now() - interval '1 minute' WHERE id = ${id4}`);
ok(await until(() => q1(`SELECT status FROM payment_transactions WHERE id = ${id4}`) === 'expired'), 'CheckTrans báo không thấy + quá hạn → lần thử expired');

// ===== 5. hoàn tiền =====
console.log('== Q5. hoàn tiền MerchantRefund');
psql(`INSERT INTO payment_refunds (payment_txn_id, amount_vnd, origin, reason, merchant_refund_ref, requested_by) VALUES (${id3}, ${o3.total}, 'duplicate_payment', 'Thu trùng thử', 'RFQR${sfx}', (SELECT user_id FROM users WHERE username = 'admin'))`);
ok(await until(() => q1(`SELECT status FROM payment_refunds WHERE payment_txn_id = ${id3}`) === 'succeeded'), 'job hoàn tiền: MerchantRefund thành công → succeeded');
const rc = mock.refundCalls.at(-1) ?? {};
ok(rc.typeRefund === '1' && rc.qrTrace === TRACE3 && rc.payTxnId === ref3 && rc.amount === String(o3.total) && rc.merchantCode === MERCHANT && /^\d{14}$/.test(rc.payDate), 'body hoàn tiền: hoàn toàn phần, đúng qrTrace / payTxnId / số tiền / payDate', rc);
ok(q1(`SELECT provider_refund_ref FROM payment_refunds WHERE payment_txn_id = ${id3}`) === '000000521', 'lưu qrTraceRefund');
mock.refundCode = '12';
psql(`INSERT INTO payment_refunds (payment_txn_id, amount_vnd, origin, reason, merchant_refund_ref, requested_by) VALUES (${id1}, ${o1.total}, 'duplicate_payment', 'Thử bị từ chối', 'RFQX${sfx}', (SELECT user_id FROM users WHERE username = 'admin'))`);
ok(await until(() => q1(`SELECT status FROM payment_refunds WHERE payment_txn_id = ${id1}`) === 'failed'), 'VNPAY từ chối (12) → failed kèm lý do');
ok(q1(`SELECT failure_message FROM payment_refunds WHERE payment_txn_id = ${id1}`).includes('12'), 'lý do lỗi ghi mã 12');

// ===== 5b. terminal, qrTrace trùng, giới hạn thử sai =====
console.log('== Q5b. terminal / qrTrace trùng / giới hạn');
const o5 = await mkOrder([seatList[4]], 5);
useReal();
await o5.g.post(`/public/payment-orders/${o5.code}/pay`);
useMock();
const [id5, ref5] = txnOf(o5.code);
r = await notify(ref5, o5.total, { terminalId: 'KHAC001' });
ok(r.j.code === '04' && orderStatus(o5.code) === 'awaiting_payment', 'thông báo của terminal khác → 04, đơn không đổi', r);
const usedTrace = q1(`SELECT provider_trans_no FROM payment_transactions WHERE id = ${id1}`);
r = await notify(ref5, o5.total, { qrTrace: usedTrace });
ok(r.j.code === '04' && orderStatus(o5.code) === 'awaiting_payment', 'qrTrace đã gắn cho giao dịch khác → 04, đơn không đổi', r);
let dupErr = '';
try { psql(`UPDATE payment_transactions SET provider_trans_no = '${usedTrace}' WHERE id = ${id5}`); } catch (e) { dupErr = String(e.stderr ?? e); }
ok(dupErr.includes('payment_transactions_trans_no_uq'), 'DB chặn hai giao dịch cùng qrTrace (unique index)', dupErr.slice(0, 200));
const bad = new Client('10.250.250.249');
for (let i = 0; i < 5; i++) await bad.post('/payments/vnpay-qr/notify', { ...notifyBody(ref5, o5.total), checksum: 'SAI' });
r = await bad.post('/payments/vnpay-qr/notify', notifyBody(ref5, o5.total));
ok(r.s === 200 && r.j.code === '10', 'IP gửi sai chữ ký 5 lần → bị từ chối tạm (10), kể cả thông báo đúng', r);
r = await notify(ref5, o5.total);
ok(r.j.code === '00', 'IP khác (VNPAY thật) vẫn nhận bình thường → 00', r);

// ===== 6. cấu hình =====
console.log('== Q6. cấu hình');
ok(Number(q1("SELECT count(*) FROM payment_providers WHERE code = 'VNPAY_QR'")) === 2, 'có 2 dòng cổng VNPAY_QR (sandbox, production)');
ok(q1("SELECT is_active FROM payment_providers WHERE code = 'VNPAY_QR' AND environment = 'production'") === 'f', 'production tắt sẵn');

useReal();
server.close();
console.log(`\nvnpay-qr-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
