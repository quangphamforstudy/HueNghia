// Quét LỖI + HIỆU NĂNG của TẤT CẢ endpoint backend. Tự đọc các controller trong src/modules/*.ts để liệt kê route (không cần khai báo tay), rồi với MỖI route:
//   1. chưa đăng nhập → 401;  2. tài khoản KHÔNG có quyền → 403 (route có @RequirePermission);  3. id đường dẫn rác → 4xx, không 500;
//   4. body xấu (JSON hỏng, rỗng, [], null, chuỗi, sai kiểu, quá dài, chuỗi SQL / XSS) → 4xx, không 500;  5. query xấu (ngày sai, page âm, chuỗi 10k ký tự, SQL) → không 500;
//   6. đo thời gian GET (p50 / p95 / max) và cảnh báo route chậm.
// CHỈ chạy trên backend + DB TEST (chặn cổng 8080). Cách chạy:  API=http://localhost:8091/api npm run test:all-endpoints
import { readFileSync, readdirSync } from 'node:fs';

const B = process.env.API ?? 'http://localhost:8091/api';
if (new URL(B).port === '8080' || /8080/.test(B)) { console.log('Từ chối chạy trên cổng 8080 (DB thật). Dùng backend + DB test.'); process.exit(1); }

let pass = 0, fail = 0;
const bugs = [];
const ok = (c, m, extra) => { c ? pass++ : (fail++, bugs.push(m), console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 300) : '')); };
const sfx = Date.now().toString().slice(-6);
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

// ---------- liệt kê route từ source ----------
const routes = [];
for (const f of readdirSync(new URL('../src/modules/', import.meta.url)).filter((x) => x.endsWith('.ts'))) {
  let prefix = '';
  for (const line of readFileSync(new URL(`../src/modules/${f}`, import.meta.url), 'utf8').split('\n')) {
    const c = /@Controller\(\s*'([^']*)'\s*\)/.exec(line);
    if (c) prefix = c[1];
    const m = /@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)')?\s*\)/.exec(line);
    if (!m) continue;
    const perms = /@RequirePermission\(([^)]*)\)/.exec(line)?.[1].match(/'([^']+)'/g)?.map((x) => x.slice(1, -1)) ?? [];
    const pub = /@Public\(\)/.test(line);
    routes.push({ file: f, method: m[1].toUpperCase(), path: `/${[prefix, m[2] ?? ''].filter(Boolean).join('/')}`, perms, pub });
  }
}
// bỏ các route làm hỏng phiên admin hoặc cần luồng riêng (đã có test riêng)
const SKIP = (r) => r.pub || /^\/auth\/(logout|change-password|login)$/.test(r.path);
const targets = routes.filter((r) => !SKIP(r));
console.log(`Tìm thấy ${routes.length} route, quét ${targets.length}.`);

// ---------- client ----------
const timings = new Map();
class Client {
  cookie = '';
  async raw(method, path, rawBody, headers = { 'Content-Type': 'application/json' }) {
    const t0 = performance.now();
    const res = await fetch(B + path, { method, headers: { ...headers, ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: rawBody });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const text = await res.text();
    const ms = performance.now() - t0;
    const k = `${method} ${path.split('?')[0]}`;
    timings.set(k, [...(timings.get(k) ?? []), ms]);
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j, text, ms };
  }
  call = (method, path, body) => this.raw(method, path, body === undefined || method === 'GET' ? undefined : JSON.stringify(body));
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b);
}

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// tài khoản thường KHÔNG có quyền nào
const etypes = (await admin.get('/admin/employee-types')).j;
const stations = (await admin.get('/admin/stations')).j;
const t0 = (await admin.post('/admin/employee-types', { name: `khong_quyen_all ${sfx}`, requires_license: false, is_active: true, note: null, permissions: [], grantable_permissions: [] })).j;
const e0 = (await admin.post('/admin/employees', { employee_type_id: t0.id, full_name: `Không quyền ${sfx}`, phone_number: '0909000000', email: null, address: null, license: null, license_expiry: null, hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [stations[0].id], primary_station_id: stations[0].id, region_keys: [], reason: null })).j;
await admin.post('/admin/users', { employee_id: e0.id, username: `kq${sfx}`, password: 'Pass12345' });
const plain = new Client();
await plain.post('/auth/login', { username: `kq${sfx}`, password: 'Pass12345' });
await plain.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
await plain.post('/auth/login', { username: `kq${sfx}`, password: 'Pass54321' });
const anon = new Client();

const GARBAGE_ID = ['0', 'abc', '-1', '99999999999999999999', '1.5', '%27OR%271%27=%271'];
const fill = (path, v) => path.replace(/:[A-Za-z_]+/g, v);
const BAD_BODIES = [
  ['JSON hỏng', '{bad json'], ['rỗng', ''], ['[]', '[]'], ['null', 'null'], ['chuỗi', '"abc"'], ['{}', '{}'],
  ['sai kiểu', JSON.stringify({ name: 123, id: 'x', amount: 'y', permissions: 'z', items: 5, date: [], phone: {}, seat_codes: 'A1', trip_id: 'abc', employee_id: true })],
  ['chuỗi quá dài', JSON.stringify({ name: 'x'.repeat(200_000), label: 'y'.repeat(200_000), note: 'z'.repeat(200_000) })],
  ['SQL / XSS', JSON.stringify({ name: "'); DROP TABLE users;--", note: '<script>alert(1)</script>', username: "admin'--", password: "' OR '1'='1", q: '%00' })],
  ['số cực đoan', JSON.stringify({ id: 2 ** 63, amount: -1e308, trip_id: -1, from_station_id: 1e30, page: -5 })],
  ['lồng sâu', '{"a":'.repeat(200) + '1' + '}'.repeat(200)],
];
const BAD_QUERIES = ['?date=2026-13-45', '?date=%27OR%201=1--', '?page=-1&page_size=999999999', `?q=${'a'.repeat(10_000)}`, '?q=%00', '?from=abc&to=xyz', '?limit=-1&offset=-1', '?id[]=1&id[]=2&id[x]=3', '?date=&q=&page='];

// ---------- 1 + 2: xác thực / phân quyền ----------
console.log('\n== 1-2. chưa đăng nhập → 401; không quyền → 403');
for (const rt of targets) {
  const url = fill(rt.path, '1');
  const a = await anon.call(rt.method, url, rt.method === 'GET' ? undefined : {});
  ok(a.s === 401, `${rt.method} ${rt.path} chưa đăng nhập → 401 (nhận ${a.s})`, a.j);
  if (rt.perms.length) {
    const p = await plain.call(rt.method, url, rt.method === 'GET' ? undefined : {});
    ok(p.s === 403, `${rt.method} ${rt.path} không có quyền ${rt.perms.join('|')} → 403 (nhận ${p.s})`, p.j);
  }
}

// ---------- 3: id đường dẫn rác ----------
console.log('\n== 3. id đường dẫn rác');
for (const rt of targets.filter((x) => /:/.test(x.path))) {
  for (const g of GARBAGE_ID) {
    const x = await admin.call(rt.method, fill(rt.path, g), rt.method === 'GET' ? undefined : {});
    ok(x.s < 500, `${rt.method} ${rt.path} với id "${g}" → ${x.s} (không được 5xx)`, x.text.slice(0, 120));
  }
}

// ---------- 4: body xấu ----------
console.log('\n== 4. body xấu (POST / PUT / PATCH)');
const withBody = targets.filter((x) => ['POST', 'PUT', 'PATCH'].includes(x.method));
for (const rt of withBody) {
  for (const [label, body] of BAD_BODIES) {
    const x = await admin.raw(rt.method, fill(rt.path, '999999999'), body);
    ok(x.s < 500, `${rt.method} ${rt.path} body "${label}" → ${x.s} (không được 5xx)`, x.text.slice(0, 160));
    if (!rt.path.includes(':') && rt.method === 'POST' && label === '{}') ok(x.s !== 201, `${rt.method} ${rt.path} body {} KHÔNG được tạo mới (nhận ${x.s})`);
  }
}
// sai Content-Type
for (const rt of withBody.slice(0, 15)) ok((await admin.raw(rt.method, fill(rt.path, '999999999'), '{"a":1}', { 'Content-Type': 'text/plain' })).s < 500, `${rt.method} ${rt.path} Content-Type text/plain không 5xx`);

// ---------- 5: query xấu ----------
console.log('\n== 5. query xấu (GET)');
for (const rt of targets.filter((x) => x.method === 'GET')) {
  for (const q of BAD_QUERIES) {
    const x = await admin.call('GET', fill(rt.path, '999999999') + q);
    ok(x.s < 500 || x.s === 501, `GET ${rt.path}${q.slice(0, 40)} → ${x.s} (không được 5xx; 501 = chức năng chưa làm, có chủ đích)`, x.text.slice(0, 160));
  }
}

// ---------- 6: thời gian GET ----------
console.log('\n== 6. thời gian các GET không tham số');
const plainGets = targets.filter((x) => x.method === 'GET' && !x.path.includes(':'));
for (const rt of plainGets) { for (let i = 0; i < 6; i++) await admin.get(rt.path); }
const lines = [];
for (const rt of plainGets) {
  const v = timings.get(`GET ${rt.path}`) ?? [];
  const warm = v.slice(-6);
  lines.push({ k: `GET ${rt.path}`, p50: pct(warm, 50), p95: pct(warm, 95), max: Math.max(...warm) });
}
for (const l of lines.sort((a, b) => b.p95 - a.p95)) console.log(`   ${l.k.padEnd(46)} p50 ${l.p50.toFixed(0).padStart(5)}ms  p95 ${l.p95.toFixed(0).padStart(5)}ms  max ${l.max.toFixed(0).padStart(5)}ms${l.p95 > 1000 ? '   ⚠ chậm' : ''}`);
ok(lines.every((l) => l.p95 < 3000), 'mọi GET không tham số có p95 < 3s', lines.filter((l) => l.p95 >= 3000));

// ---------- tổng kết ----------
console.log(`\nall-endpoints-sweep: ${routes.length} route, ${pass} kiểm tra đạt, ${fail} lỗi`);
if (bugs.length) console.log('Lỗi:\n - ' + bugs.slice(0, 60).join('\n - '));
process.exit(fail ? 1 : 0);
