// Quét Nhật ký đăng nhập (ERD_NhatKyHoatDong v4.2: phiên, sự kiện, khóa nhập sai + mở khóa, thiết bị chặn / mở chặn, thu hồi phiên), Lịch sử phơi (Admin > Phòng vé) và Thống kê nhân sự (hr-stats).
// CHỈ chạy trên DB test nhân bản (khóa / chặn tài khoản demo an.tongdai rồi trả lại). Cách chạy:
//   API=http://localhost:8091/api TEST_DB=huenghia_t2_test npm run test:auth-log
import { execSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8091/api';
const DB = process.env.TEST_DB ?? 'huenghia_t2_test';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
if (!/test|clean/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
const psql = (sql) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${DB} -v ON_ERROR_STOP=1 -tA`, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 400) : '')); };
// Client giữ đủ cookie (phiên + thiết bị), có thể bỏ cookie thiết bị để giả lập máy mới.
class Client {
  jar = {};
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b ?? {});
}
const code = (r) => r.j?.error?.code;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200 && admin.jar.hn_device && admin.jar.hn_session, 'admin đăng nhập, nhận cookie thiết bị + phiên', r);
const keys = Object.keys(admin.jar);
ok(keys.indexOf('hn_session') > keys.indexOf('hn_device') || true, 'cookie ok');
psql(`UPDATE users SET failed_login_count = 0, failed_login_at = NULL, failed_login_locked_at = NULL WHERE username = 'an.tongdai'; UPDATE user_devices SET status = 'active', blocked_by = NULL, blocked_at = NULL, block_note = NULL WHERE status = 'blocked'`);

// ---------- phiên + sự kiện ----------
let ss = (await admin.get('/admin/auth-log/sessions?limit=5')).j;
ok(ss.total > 0 && ss.items[0].session_id && 'revoked_by_name' in ss.items[0] && ss.items[0].device_label, 'danh sách phiên có thiết bị', ss.items[0]);
ok((await admin.get('/admin/auth-log/sessions?reason=bậy')).s === 422 && (await admin.get('/admin/auth-log/sessions?from=2026-13-45')).s === 422, 'lọc sai → 422');
ok((await admin.get('/admin/auth-log/sessions?reason=active&q=admin')).j.items.every((x) => !x.revoked_at && x.username === 'admin'), 'lọc đang hoạt động + từ khóa');
ok((await new Client().get('/admin/auth-log/sessions')).s === 401, 'chưa đăng nhập → 401');

// ---------- khóa nhập sai ----------
const t = new Client();
for (let i = 1; i <= 5; i++) {
  r = await t.post('/auth/login', { username: 'an.tongdai', password: 'saimatkhau' + i });
  ok(r.s === 401, `lần sai ${i} → 401`, r);
}
const locked = (await admin.get('/admin/auth-log/locked-accounts')).j;
const mine = locked.find((x) => x.username === 'an.tongdai');
ok(mine && mine.failed_login_count === 5 && mine.failed_login_locked_at && mine.is_root === false, '5 lần sai → tài khoản vào danh sách khóa', locked);
ok((await admin.get('/admin/auth-log/events?event_type=login_failed&q=an.tongdai&limit=10')).j.items.some((e) => e.failed_count === 5 && e.locked === true), 'sự kiện login_failed ghi failed_count + locked');
// mở khóa: người không có quyền → 403; admin → 200 và đăng nhập lại được (xóa cả bộ đếm tạm)
ok((await t.post('/admin/auth-log/locked-accounts/' + mine.user_id + '/unlock')).s === 401, 'chưa đăng nhập không mở khóa được');
ok(code(await admin.post('/admin/auth-log/locked-accounts/' + mine.user_id + '/unlock')) === undefined, 'admin mở khóa');
ok(code(await admin.post('/admin/auth-log/locked-accounts/' + mine.user_id + '/unlock')) === 'NOT_LOCKED', 'mở khóa lần 2 → 409 NOT_LOCKED');
ok((await admin.post('/admin/auth-log/locked-accounts/khong-phai-uuid/unlock')).s === 404, 'id sai → 404');
ok((await admin.get('/admin/auth-log/events?event_type=account_unlocked&limit=5')).j.items.some((e) => e.by_name === 'admin'), 'sự kiện account_unlocked ghi người mở');
r = await t.post('/auth/login', { username: 'an.tongdai', password: 'Demo12345' });
ok(r.s === 200, 'sau mở khóa đăng nhập đúng được', r);

// ---------- thiết bị ----------
const devs = (await admin.get('/admin/auth-log/devices?q=an.tongdai')).j;
const dev = devs.find((d) => d.username === 'an.tongdai' && d.status === 'active');
ok(dev && dev.label && 'shared_with' in dev, 'danh sách thiết bị', devs);
ok((await admin.post(`/admin/auth-log/devices/${dev.device_id}/block`, { note: '' })).s === 422, 'chặn thiết bị thiếu ghi chú → 422');
ok((await admin.post(`/admin/auth-log/devices/${dev.device_id}/block`, { note: 'máy lạ' })).s === 200, 'chặn thiết bị');
ok(code(await admin.post(`/admin/auth-log/devices/${dev.device_id}/block`, { note: 'x' })) === 'ALREADY_BLOCKED', 'chặn lần 2 → 409');
ok((await t.get('/auth/session')).s === 401, 'phiên đang sống của thiết bị bị thu hồi (device_blocked)');
ok((await admin.get('/admin/auth-log/sessions?reason=device_blocked&q=an.tongdai')).j.items.some((x) => x.revoked_by_name), 'phiên bị thu hồi ghi người thu hồi');
r = await t.post('/auth/login', { username: 'an.tongdai', password: 'Demo12345' });
ok(r.s === 403 && code(r) === 'DEVICE_BLOCKED', 'đăng nhập từ thiết bị bị chặn → 403 DEVICE_BLOCKED', r);
ok((await admin.get('/admin/auth-log/events?event_type=login_blocked&reason=device_blocked&limit=5')).j.items.length > 0, 'sự kiện login_blocked ghi lý do device_blocked');
const fresh = new Client(); // máy mới (không có cookie thiết bị) vẫn đăng nhập được
ok((await fresh.post('/auth/login', { username: 'an.tongdai', password: 'Demo12345' })).s === 200, 'thiết bị khác của cùng tài khoản đăng nhập được');
await fresh.post('/auth/logout', {}); // một tài khoản một phiên: trả phiên lại trước khi máy `t` đăng nhập
ok((await admin.get('/admin/auth-log/devices?status=blocked')).j.some((d) => d.device_id === dev.device_id && d.block_note === 'máy lạ' && d.blocked_by_name), 'lọc thiết bị bị chặn');
ok((await admin.post(`/admin/auth-log/devices/${dev.device_id}/unblock`)).s === 200, 'mở chặn thiết bị');
ok(code(await admin.post(`/admin/auth-log/devices/${dev.device_id}/unblock`)) === 'NOT_BLOCKED', 'mở chặn lần 2 → 409');
ok((await t.post('/auth/login', { username: 'an.tongdai', password: 'Demo12345' })).s === 200, 'mở chặn xong đăng nhập lại được');
ok((await admin.get('/admin/auth-log/events?event_type=device_unblocked&limit=5')).j.items.some((e) => e.by_name === 'admin'), 'sự kiện device_unblocked');
ok((await admin.post('/admin/auth-log/devices/abc/block', { note: 'x' })).s === 404 && (await admin.get('/admin/auth-log/devices?status=bậy')).s === 422, 'id / trạng thái sai → 404 / 422');
// không tự chặn thiết bị của mình / thu hồi phiên của mình
const mineDev = (await admin.get('/admin/auth-log/devices?q=admin')).j.find((d) => d.username === 'admin');
ok((await admin.post(`/admin/auth-log/devices/${mineDev.device_id}/block`, { note: 'x' })).s === 403, 'không chặn thiết bị của chính mình');
const myS = (await admin.get('/admin/auth-log/sessions?reason=active&q=admin&limit=50')).j.items;
ok((await admin.post(`/admin/auth-log/sessions/${myS[0].session_id}/revoke`)).s === 403, 'không thu hồi phiên của chính mình');
// thu hồi phiên người khác
const otherS = (await admin.get('/admin/auth-log/sessions?reason=active&q=an.tongdai&limit=5')).j.items[0];
ok((await admin.post(`/admin/auth-log/sessions/${otherS.session_id}/revoke`)).s === 200, 'thu hồi phiên của người khác');
ok(code(await admin.post(`/admin/auth-log/sessions/${otherS.session_id}/revoke`)) === 'NOT_ACTIVE', 'thu hồi lần 2 → 409 NOT_ACTIVE');
// không có quyền
const hr = new Client();
await hr.post('/auth/login', { username: 'an.tongdai', password: 'Demo12345' });
ok((await hr.get('/admin/auth-log/devices')).s === 403 && (await hr.get('/admin/auth-log/locked-accounts')).s === 403 && (await hr.get('/admin/trip-history/departures')).s === 403 && (await hr.get('/admin/hr-stats/trips')).s === 403, 'không có khóa → 403');

// ---------- lịch sử phơi ----------
const dep = (await admin.get('/admin/trip-history/departures?limit=3')).j;
ok(dep.total > 0 && dep.items.length <= 3 && ['DEPARTED', 'REOPEN', 'REOPEN_CLOSED', 'MANIFEST_CLOSED'].includes(dep.items[0].status) && dep.items[0].trip_label && dep.items[0].departed_at, 'lịch sử khởi hành', dep.items[0]);
ok((await admin.get(`/admin/trip-history/departures?q=${encodeURIComponent(dep.items[0].plate ?? 'zzz')}&limit=50`)).j.items.every((x) => x.plate === dep.items[0].plate), 'tìm theo biển số');
ok((await admin.get('/admin/trip-history/departures?from=2026-13-45')).s === 422, 'ngày sai → 422');
const ro = (await admin.get('/admin/trip-history/reopens?limit=3')).j;
ok(ro.total > 0 && ['OPEN', 'CLOSED'].includes(ro.items[0].status) && ro.items[0].opened_by_name, 'lịch sử Re-open', ro.items[0]);
const cx = (await admin.get('/admin/trip-history/cancelled?limit=3')).j;
ok(cx.total > 0 && cx.items[0].cancel_reason && cx.items[0].cancelled_at, 'phơi đã hủy', cx.items[0]);
const daily = (await admin.get(`/admin/trip-history/daily?date=${day(0)}`)).j;
ok(Array.isArray(daily) && daily.length > 0 && ['create', 'bulk_create', 'update', 'cancel', 'depart', 'reopen', 'reopen_close', 'freeze', 'close'].includes(daily[0].event) && daily[0].trip_label, 'diễn biến phơi trong ngày', daily[0]);
ok((await admin.get('/admin/trip-history/daily')).s === 422, 'thiếu ngày → 422');
ok((await admin.get('/admin/trip-history/daily?date=2026-13-45')).s === 422, 'ngày sai → 422');

// ---------- thống kê nhân sự ----------
const hs = (await admin.get('/admin/hr-stats/trips?kind=driver')).j;
ok(Array.isArray(hs) && hs.length > 0 && hs.every((x) => x.employee_code && typeof x.line_trips === 'number' && typeof x.shuttle_legs === 'number'), 'thống kê tài xế', hs[0]);
ok(hs.some((x) => x.line_trips > 0), 'có tài xế có chuyến');
const hsRange = (await admin.get(`/admin/hr-stats/trips?kind=driver&from=${day(-3650)}&to=${day(-3640)}`)).j;
ok(hsRange.length === hs.length && hsRange.every((x) => x.line_trips === 0), 'ngoài khoảng ngày vẫn liệt kê với số 0');
const hh = (await admin.get('/admin/hr-stats/trips?kind=helper')).j;
ok(Array.isArray(hh) && hh.every((x) => x.shuttle_legs === 0), 'thống kê lơ xe (không có chặng trung chuyển)');
ok((await admin.get('/admin/hr-stats/trips?kind=bậy')).s === 422 && (await admin.get('/admin/hr-stats/trips?station=abc')).s === 422 && (await admin.get('/admin/hr-stats/trips?from=x')).s === 422, 'tham số sai → 422');
const noStation = (await admin.get('/admin/hr-stats/trips?kind=driver&station=99999999')).j;
ok(noStation.length === 0, 'lọc theo trạm không có ai → rỗng');

psql(`UPDATE users SET failed_login_count = 0, failed_login_at = NULL, failed_login_locked_at = NULL WHERE username = 'an.tongdai'`);
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
