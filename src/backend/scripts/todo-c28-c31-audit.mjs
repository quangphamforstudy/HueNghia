// Đối chiếu BACKEND_TODO C28, C30, C31 (C29 / C32 do online-sweep) với API thật.
// API=http://localhost:8092/api TEST_DB=huenghia_c32 node scripts/todo-c28-c31-audit.mjs
import { execSync } from 'node:child_process';
const B = process.env.API ?? 'http://localhost:8092/api';
const DB = process.env.TEST_DB ?? '';
if (!/test|clean|c32/.test(DB)) { console.log('Từ chối: TEST_DB phải là DB test.'); process.exit(1); }
const sql = (q) => execSync(`docker exec -i huenghia-db-1 psql -U huenghia -d ${DB} -tA -F"|"`, { input: q, encoding: 'utf8' }).trim();
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 400) : '')); };
class C {
  cookie = '';
  async call(method, path, body) {
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j, h: res.headers };
  }
  get = (p) => this.call('GET', p); post = (p, b) => this.call('POST', p, b ?? {}); patch = (p, b) => this.call('PATCH', p, b); del = (p) => this.call('DELETE', p);
}
const admin = new C();
sql(`DELETE FROM user_sessions WHERE user_id = (SELECT user_id FROM users WHERE username = 'admin')`);
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
ok(r.s === 200, 'admin đăng nhập', r);
const anon = new C();
const sfx = Date.now().toString().slice(-6);

// ---- C28.1: in lại vé ghi ticket_history 'reprint'
const [tid, trip, seat] = sql(`SELECT t.id, t.trip_id, s.seat_code FROM tickets t JOIN trips tr ON tr.id = t.trip_id JOIN trip_seats s ON s.ticket_id = t.id WHERE t.status = 'sold' AND (SELECT count(*) FROM ticket_reprints x WHERE x.ticket_id = t.id) < 2 ORDER BY t.id DESC LIMIT 1`).split('|');
if (tid) {
  r = await admin.post(`/booking/trips/${trip}/reprints`, { seat_codes: [seat], reason: `audit ${sfx}` });
  ok(r.s === 204, 'C28: in lại vé 204', r);
  r = await admin.get(`/booking/tickets/${tid}/timeline`);
  const ev = (r.j?.events ?? r.j ?? []).find?.((e) => e.event_type === 'reprint' && e.reason === `audit ${sfx}`);
  ok(!!ev && Array.isArray(ev.seat_codes) && ev.seat_codes.includes(seat) && ev.acted_by_name, 'C28: timeline có dòng reprint (reason, seat_codes, acted_by)', r.j);
} else console.log('(bỏ qua C28.1: không có vé sold trong DB)');
// ---- C28.2
r = await admin.get('/admin/hr-stats/shift-closings?limit=5');
const rows = r.j?.rows ?? r.j;
ok(r.s === 200 && Array.isArray(rows) && rows.length > 0 && rows.every((x) => 'period_from' in x), 'C28: hr-stats/shift-closings trả period_from', rows?.[0]);
ok(rows?.some((x) => typeof x.period_from === 'string' && !Number.isNaN(Date.parse(x.period_from))), 'C28: period_from là ISO 8601', rows?.[0]);

// ---- C30: tuyển dụng
const id = `rc_a${sfx}`;
const body = (o = {}) => ({ id, title: 'Tuyển lơ xe', category: 'driver', excerpt: 'mô tả', content: '<p>Nội dung <b>x</b></p>', image: '', date: '2026-12-03', status: 'active', featured: false, ...o });
r = await anon.get('/admin/recruitment-posts'); ok(r.s === 401, 'C30: admin API cần đăng nhập', r);
r = await admin.post('/admin/recruitment-posts', body({ content: '<p onclick="x()">a</p><script>alert(1)</script><iframe src="x"></iframe><a href="javascript:alert(1)">l</a><ul><li>ok</li></ul>' }));
ok(r.s === 201 && r.j.id === id, 'C30: tạo bài', r);
ok(!/script|iframe|onclick|javascript:/i.test(r.j?.content ?? 'script'), 'C30: lọc HTML khi lưu', r.j?.content);
ok(/<ul>\s*<li>ok<\/li>/.test(r.j?.content ?? ''), 'C30: giữ thẻ cho phép', r.j?.content);
r = await admin.post('/admin/recruitment-posts', body()); ok(r.s === 409, 'C30: trùng id → 409', r);
r = await admin.post('/admin/recruitment-posts', body({ id: `rc_b${sfx}`, title: 'x'.repeat(201) })); ok(r.s === 422, 'C30: tiêu đề > 200 → 422', r);
r = await admin.post('/admin/recruitment-posts', body({ id: `rc_b${sfx}`, excerpt: 'x'.repeat(301) })); ok(r.s === 422, 'C30: mô tả > 300 → 422', r);
r = await admin.post('/admin/recruitment-posts', body({ id: `rc_b${sfx}`, image: 'data:text/html;base64,AAAA' })); ok(r.s === 422, 'C30: ảnh không phải image/* → 422', r);
r = await admin.post('/admin/recruitment-posts', body({ id: `rc_b${sfx}`, image: 'data:image/png;base64,iVBORw0KGgo=' })); ok(r.s === 201, 'C30: ảnh png hợp lệ', r);
r = await admin.get('/admin/recruitment-posts'); ok(r.s === 200 && r.j.find((p) => p.id === id) && r.j.every((p) => ['id', 'title', 'category', 'excerpt', 'content', 'image', 'date', 'status', 'featured'].every((k) => k in p)), 'C30: danh sách admin đủ trường', r.j?.[0]);
r = await anon.get('/public/recruitment-posts?category=driver');
ok(r.s === 200 && r.j.some((p) => p.id === id) && r.j.every((p) => p.category === 'driver' && !p.content), 'C30: public lọc khối, không kèm content', r.j?.[0]);
r = await anon.get(`/public/recruitment-posts/${id}`); ok(r.s === 200 && r.j.content, 'C30: public chi tiết có content', r);
r = await admin.patch(`/admin/recruitment-posts/${id}`, { status: 'hidden' }); ok(r.s === 200 && r.j.status === 'hidden', 'C30: ẩn bài', r);
r = await anon.get(`/public/recruitment-posts/${id}`); ok(r.s === 404 && r.j?.error?.code === 'NOT_FOUND', 'C30: bài ẩn → 404 NOT_FOUND', r);
r = await anon.get('/public/recruitment-posts'); ok(!r.j.some((p) => p.id === id), 'C30: bài ẩn không có trong danh sách công khai');
r = await admin.patch(`/admin/recruitment-posts/${id}`, { featured: true }); ok(r.s === 200 && r.j.featured === true, 'C30: đánh dấu nổi bật', r);
r = await admin.patch(`/admin/recruitment-posts/${id}`, { title: 'Tuyển lơ xe 2', excerpt: 'm2', content: '<p>2</p>', image: '', category: 'office', date: '2026-12-02', status: 'active', featured: false }); ok(r.s === 200 && r.j.category === 'office', 'C30: sửa đủ trường', r);
r = await admin.patch('/admin/recruitment-posts/rc_khongco', { status: 'hidden' }); ok(r.s === 404, 'C30: sửa bài không có → 404', r);
r = await admin.post('/admin/recruitment-posts/delete-many', { ids: [id, `rc_b${sfx}`, 'rc_khongco'] });
ok(r.s === 200 && r.j.results.length === 3 && r.j.results.filter((x) => x.ok).length === 2 && r.j.results.find((x) => x.id === 'rc_khongco').ok === false, 'C30: delete-many trả results theo từng id', r);
const logs = sql(`SELECT event_type FROM activity_logs WHERE entity = 'recruitment_post' AND entity_id = '${id}' ORDER BY id`);
ok(/create/.test(logs) && /update/.test(logs) && /delete/.test(logs), 'C30: activity_logs create / update / delete', logs);

// ---- C31
r = await admin.get('/admin/employees?limit=1');
ok(r.s === 200 && r.j.length === 1 && Number(r.h.get('x-total-count')) > 1, 'C31: limit + X-Total-Count', [r.j?.length, r.h.get('x-total-count')]);
const e0 = (await admin.get('/admin/employees?limit=200')).j;
const tyId = e0[0].employee_type_id, st = e0.find((e) => e.status_code)?.status_code;
r = await admin.get(`/admin/employees?employee_type_id=${tyId}&limit=200`); ok(r.j.length > 0 && r.j.every((e) => e.employee_type_id === tyId), 'C31: lọc employee_type_id', r.j?.length);
r = await admin.get(`/admin/employees?status_code=${st}&limit=200`); ok(r.j.length > 0 && r.j.every((e) => e.status_code === st), 'C31: lọc status_code', r.j?.length);
r = await admin.get('/admin/employees?unassigned=1&limit=200'); ok(r.s === 200 && r.j.every((e) => !(e.station_ids?.length) && !(e.region_keys?.length)), 'C31: unassigned=1', r.j?.length);
const withSt = e0.find((e) => e.station_ids?.length), withRg = e0.find((e) => e.region_keys?.length);
if (withSt) { r = await admin.get(`/admin/employees?station_id=${withSt.station_ids[0]}&limit=200`); ok(r.j.some((e) => e.id === withSt.id), 'C31: lọc station_id', r.j?.length); }
if (withRg) { r = await admin.get(`/admin/employees?region_key=${withRg.region_keys[0]}&limit=200`); ok(r.j.some((e) => e.id === withRg.id), 'C31: lọc region_key', r.j?.length); }
r = await admin.get('/admin/employees?without_account=1&limit=200'); ok(r.s === 200 && Array.isArray(r.j), 'C31: without_account=1', r);
const noAccIds = new Set(r.j.map((e) => e.id));
const withAcc = sql(`SELECT employee_id FROM users WHERE employee_id IS NOT NULL LIMIT 1`);
ok(!withAcc || !noAccIds.has(Number(withAcc)), 'C31: without_account loại nhân viên đã có tài khoản', withAcc);
r = await admin.get(`/admin/employees?ids=${e0[0].id},${e0[1].id}`); ok(r.s === 200 && r.j.length === 2, 'C31: ids=1,2,3', r.j?.length);
r = await admin.get('/admin/users'); const u = (r.j?.rows ?? r.j)?.[0];
ok(r.s === 200 && u && ['employee_code', 'employee_full_name', 'employee_type_id', 'employee_status_code'].every((k) => k in u), 'C31: users kèm employee_*', u);
r = await admin.get('/admin/stations/staff-counts'); ok(r.s === 200 && Array.isArray(r.j) && r.j.every((x) => 'station_id' in x && 'working_count' in x), 'C31: stations/staff-counts', r.j?.[0]);
console.log(`audit: ${pass} đạt, ${fail} lỗi`);
await admin.post('/auth/logout');
