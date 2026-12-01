// Quét "một tài khoản chỉ một thiết bị có phiên sống" (ERD_NhatKyHoatDong v4.2 bước 4-6). Chỉ chạy trên DB test.
//   API=http://localhost:8091/api TEST_DB=huenghia_t2_test node scripts/single-session-sweep.mjs
import { execSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8091/api';
const DB = process.env.TEST_DB ?? 'huenghia_t2_test';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
if (!/test|clean/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
const psql = (sql) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${DB} -v ON_ERROR_STOP=1 -tA`, { input: sql, encoding: 'utf8' }).trim();

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 300) : '')); };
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
const U = 'an.tongdai', P = process.env.USER_PASSWORD ?? 'Pass54321';
const uid = `(SELECT user_id FROM users WHERE username = '${U}')`;
const reset = () => psql(`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'admin_revoke' WHERE revoked_at IS NULL AND user_id = ${uid}; UPDATE users SET failed_login_count = 0, failed_login_at = NULL, failed_login_locked_at = NULL WHERE username = '${U}'`);
reset();

const A = new Client(), Bc = new Client();
let r = await A.post('/auth/login', { username: U, password: P });
ok(r.s === 200, 'thiết bị A đăng nhập lần đầu', r);
r = await Bc.post('/auth/login', { username: U, password: P });
ok(r.s === 409 && code(r) === 'SESSION_ACTIVE_OTHER_DEVICE', 'thiết bị B bị từ chối khi A còn phiên', r);
ok(!Bc.jar.hn_session, 'B không nhận cookie phiên');
ok((await A.get('/auth/session')).s === 200, 'phiên A vẫn sống sau khi B bị chặn');
ok(+psql(`SELECT count(*) FROM activity_logs WHERE event_type = 'login_blocked' AND detail->>'reason' = 'session_active_other_device'`) >= 1, 'ghi nhật ký login_blocked');

// Cùng thiết bị: mất cookie phiên, đăng nhập lại → relogin, phiên cũ bị đóng.
const A2 = new Client(); A2.jar.hn_device = A.jar.hn_device;
r = await A2.post('/auth/login', { username: U, password: P });
ok(r.s === 200, 'cùng thiết bị đăng nhập lại được', r);
ok(+psql(`SELECT count(*) FROM user_sessions WHERE revoke_reason = 'relogin' AND user_id = ${uid} AND revoked_at > now() - interval '1 minute'`) >= 1, 'phiên cũ đóng bằng relogin');
ok((await A.get('/auth/session')).s === 401, 'token phiên cũ không còn dùng được');

// Đăng xuất → thiết bị khác vào được.
await A2.post('/auth/logout');
r = await Bc.post('/auth/login', { username: U, password: P });
ok(r.s === 200, 'sau khi A đăng xuất, B đăng nhập được', r);

// Phiên bỏ quên (idle > 30 phút) không chặn thiết bị khác.
psql(`UPDATE user_sessions SET last_seen_at = now() - interval '2 hours' WHERE revoked_at IS NULL AND user_id = ${uid}`);
ok((await Bc.get('/auth/session')).s === 401, 'phiên idle quá hạn → 401');
r = await A.post('/auth/login', { username: U, password: P });
ok(r.s === 200, 'phiên idle không chặn thiết bị khác', r);
ok(+psql(`SELECT count(*) FROM user_sessions WHERE revoke_reason = 'idle_timeout' AND user_id = ${uid}`) >= 1, 'phiên idle đóng bằng idle_timeout');

// Ngưỡng không thao tác = 30 phút: 29 phút còn dùng được (và được làm mới), 31 phút bị đăng xuất.
r = await A.post('/auth/login', { username: U, password: P });
psql(`UPDATE user_sessions SET last_seen_at = now() - interval '29 minutes' WHERE revoked_at IS NULL AND user_id = ${uid}`);
ok((await A.get('/auth/session')).s === 200, 'không thao tác 29 phút → vẫn đăng nhập');
psql(`UPDATE user_sessions SET last_seen_at = now() - interval '31 minutes' WHERE revoked_at IS NULL AND user_id = ${uid}`);
ok((await A.get('/auth/session')).s === 401, 'không thao tác 31 phút → 401 (bị đăng xuất)');

// Đăng nhập đồng thời từ 2 thiết bị mới: đúng 1 thành công.
reset();
const rs = await Promise.all([new Client().post('/auth/login', { username: U, password: P }), new Client().post('/auth/login', { username: U, password: P })]);
ok(rs.filter((x) => x.s === 200).length === 1 && rs.filter((x) => x.s === 409).length === 1, 'đồng thời: đúng 1 thành công, 1 bị chặn', rs.map((x) => x.s));

reset();
console.log(`single-session: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
