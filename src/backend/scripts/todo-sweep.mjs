// Quét các mục BACKEND_TODO: A1 (lọc / phân trang phơi), A2 (Server-Timing), A3 (hàng loạt), A4 (GET theo id), C1 (STALE), C2 (grantable_permissions), C4 (khóa phơi mẫu), C5 (health).
// Chạy: API=http://localhost:8093/api node scripts/todo-sweep.mjs  (cần DB đã seed, admin / Admin12345). Xe test tạo ra được xoá ngay trong lúc chạy.
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 500) : '')); };
let cookie = '';
const call = async (method, path, body, auth = true) => {
  const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth && cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không JSON */ }
  return { s: res.status, j, h: res.headers };
};
const sfx = Date.now().toString().slice(-6);
const STALE = '2020-01-01T00:00:00.000Z';

// C5 + A2 (không cần đăng nhập)
let r = await call('GET', '/health', undefined, false);
ok(r.s === 200 && r.j?.db === 'ok' && r.j?.status === 'ok', 'C5 /health 200 không cần đăng nhập', r.j);
ok(/^app;dur=\d/.test(r.h.get('server-timing') ?? ''), 'A2 header Server-Timing', r.h.get('server-timing'));

r = await call('POST', '/auth/login', { username: 'admin', password: 'Admin12345' });
ok(r.s === 200, 'admin đăng nhập', r);
r = await call('GET', '/auth/session');
ok(r.s === 200 && Array.isArray(r.j?.grantable_permissions) && r.j.grantable_permissions.length > 10, 'C2 session admin gốc có grantable_permissions (toàn danh mục)', r.j?.grantable_permissions?.length);

// A4 + C1
const route = (await call('GET', '/admin/routes')).j[0];
r = await call('GET', `/admin/routes/${route.id}`);
ok(r.s === 200 && r.j.id === route.id && r.j.updated_at, 'A4 GET /admin/routes/:id', r);
ok((await call('GET', '/admin/routes/99999999')).s === 404, 'A4 tuyến không có → 404');
const types = (await call('GET', '/admin/employee-types')).j;
r = await call('GET', `/admin/employee-types/${types[0].id}`);
ok(r.s === 200 && r.j.id === types[0].id && r.j.updated_at, 'A4 GET /admin/employee-types/:id', r);
const emps = (await call('GET', '/admin/employees')).j;
r = await call('GET', `/admin/employees/${emps[0].id}`);
ok(r.s === 200 && r.j.id === emps[0].id && r.j.updated_at, 'A4 GET /admin/employees/:id', r);

const cur = (await call('GET', `/admin/routes/${route.id}`)).j;
r = await call('PATCH', `/admin/routes/${route.id}`, { label: cur.label, expected_updated_at: STALE });
ok(r.s === 409 && r.j?.error?.code === 'STALE', 'C1 tuyến: expected_updated_at lệch → 409 STALE', r);
r = await call('PATCH', `/admin/routes/${route.id}`, { label: cur.label, expected_updated_at: cur.updated_at });
ok(r.s === 200, 'C1 tuyến: expected_updated_at đúng → 200', r);
r = await call('PATCH', `/admin/routes/${route.id}`, { label: cur.label });
ok(r.s === 200, 'C1 tuyến: không gửi expected_updated_at → vẫn 200 (tương thích ngược)', r);
r = await call('PATCH', `/admin/employees/${emps[0].id}`, { note: emps[0].note, expected_updated_at: STALE });
ok(r.s === 409 && r.j?.error?.code === 'STALE', 'C1 nhân viên: lệch → 409 STALE', r);
r = await call('PATCH', `/admin/employee-types/${types[0].id}`, { note: types[0].note, expected_updated_at: STALE });
ok(r.s === 409 && r.j?.error?.code === 'STALE', 'C1 loại nhân viên: lệch → 409 STALE', r);
// C1 mở rộng (2026-11-23): tỉnh, trạm, điểm dừng, hướng, khung giá — lệch → 409 STALE; đúng → 200; không gửi → vẫn 200.
for (const [label, path, field] of [['tỉnh', 'regions', 'name'], ['trạm', 'stations', 'name'], ['điểm dừng', 'stop-stations', 'name'], ['hướng', 'directions', 'label']]) {
  const list = (await call('GET', '/admin/' + path)).j;
  const it = list.find((x) => !x.is_system) ?? list[0];
  if (!it) { ok(false, `C1 ${label}: không có dữ liệu mẫu`); continue; }
  r = await call('PATCH', `/admin/${path}/${it.id}`, { [field]: it[field], expected_updated_at: STALE });
  ok(r.s === 409 && r.j?.error?.code === 'STALE', `C1 ${label}: expected_updated_at lệch → 409 STALE`, r);
  r = await call('PATCH', `/admin/${path}/${it.id}`, { [field]: it[field], expected_updated_at: it.updated_at });
  ok(r.s === 200, `C1 ${label}: expected_updated_at đúng → 200`, r);
  r = await call('PATCH', `/admin/${path}/${it.id}`, { [field]: it[field] });
  ok(r.s === 200, `C1 ${label}: không gửi expected_updated_at → vẫn 200`, r);
}
{
  const fr = (await call('GET', '/admin/price-frames')).j.find((f) => f.vehicles.length && f.vehicles.every((v) => v.price != null));
  if (!fr) ok(false, 'C1 khung giá: không có khung giá mẫu');
  else {
    const body = { from_station_ids: fr.from_station_ids, to_station_ids: fr.to_station_ids, vehicles: fr.vehicles.map((v) => ({ vehicle_type: v.vehicle_type, price: v.price, double_seat_price: v.double_seat_price })) };
    r = await call('PATCH', `/admin/price-frames/${fr.route_id}/${fr.frame_id}`, { ...body, expected_updated_at: STALE });
    ok(r.s === 409 && r.j?.error?.code === 'STALE', 'C1 khung giá: lệch → 409 STALE', r);
    r = await call('PATCH', `/admin/price-frames/${fr.route_id}/${fr.frame_id}`, { ...body, expected_updated_at: fr.updated_at });
    ok(r.s === 200, 'C1 khung giá: đúng → 200', r);
    ok(r.s === 200 && r.j.updated_at !== fr.updated_at, 'C1 khung giá: sau khi sửa updated_at đổi (lần sửa cũ bị chặn)', r.j?.updated_at);
    r = await call('PATCH', `/admin/price-frames/${fr.route_id}/${fr.frame_id}`, { ...body, expected_updated_at: fr.updated_at });
    ok(r.s === 409, 'C1 khung giá: gửi lại updated_at cũ → 409 (hai người sửa cùng lúc)', r);
  }
}

// A1: lọc / phân trang
const all = await call('GET', '/admin/trips');
ok(all.s === 200 && Array.isArray(all.j), 'A1 không limit → mảng như cũ', all.s);
const page = await call('GET', '/admin/trips?limit=2&offset=0');
ok(page.s === 200 && Array.isArray(page.j?.items) && page.j.items.length <= 2 && page.j.total === all.j.length, 'A1 có limit → { items, total } đúng tổng', { n: page.j?.items?.length, total: page.j?.total, all: all.j.length });
if (all.j.length > 2) {
  const p2 = await call('GET', '/admin/trips?limit=2&offset=2');
  ok(p2.j.items.length >= 1 && !p2.j.items.some((x) => page.j.items.some((y) => y.id === x.id)), 'A1 trang 2 không trùng trang 1');
}
const sample = all.j.find((t) => t.status === 'open') ?? all.j[0];
if (sample) {
  const d = await call('GET', `/admin/trips?date=${sample.depart_date}&limit=100`);
  ok(d.j.items.length > 0 && d.j.items.every((t) => t.depart_date === sample.depart_date), 'A1 date lọc đúng ngày', d.j.items?.map((t) => t.depart_date));
  const dir = await call('GET', `/admin/trips?direction_id=${sample.direction_id}&route_id=${sample.route_id}&limit=100`);
  ok(dir.j.items.length > 0 && dir.j.items.every((t) => t.direction_id === sample.direction_id), 'A1 direction_id / route_id lọc đúng');
  const code = await call('GET', `/admin/trips?q=${sample.code}&limit=100`);
  ok(code.j.items.some((t) => t.id === sample.id), 'A1 q theo mã phơi', code.j);
  const nm = await call('GET', `/admin/trips?q=${encodeURIComponent(sample.name.slice(0, 6))}&limit=100`);
  ok(nm.j.items.some((t) => t.id === sample.id), 'A1 q theo tên phơi');
  const tm = await call('GET', `/admin/trips?q=${sample.depart_time.slice(0, 5)}&limit=100`);
  ok(tm.j.items.some((t) => t.id === sample.id), 'A1 q theo giờ chạy');
  ok((await call('GET', '/admin/trips?q=zzzz-khong-co&limit=10')).j.total === 0, 'A1 q không khớp → 0');
}
for (const st of ['unassigned', 'selling', 'departed', 'reopened', 'cancelled']) {
  const x = await call('GET', `/admin/trips?status=${st}&limit=200`);
  const want = all.j.filter((t) => (t.status === 'open' ? (t.vehicle_id == null ? 'unassigned' : 'selling') : t.status) === st);
  // C19: phơi mở có xe nhưng quá giờ chạy tách sang notDeparted ⇒ "selling" của frontend cũ = selling + notDeparted.
  const got = st === 'selling' ? x.j?.total + (await call('GET', '/admin/trips?status=notDeparted&limit=200')).j?.total : x.j?.total;
  ok(x.s === 200 && got === want.length, `A1 status=${st} khớp cách frontend suy (${want.length})`, { got });
}
ok((await call('GET', '/admin/trips?status=bay')).s === 422, 'A1 status sai → 422');
// A6: có limit → sắp như trang Phơi xe (ngày chạy mới nhất trước; còn bán theo giờ, rồi đã chạy / hủy / quá giờ 2 tiếng; cùng giờ id nhỏ trước); các trang ghép lại = một thứ tự duy nhất
{
  const now = Date.now();
  const sinks = (t) => t.status === 'departed' || t.status === 'cancelled' || (t.status === 'open' && now - new Date(`${t.depart_date}T${t.depart_time.slice(0, 5)}:00+07:00`).getTime() > 2 * 3600_000);
  const want = [...all.j].sort((a, b) => b.depart_date.localeCompare(a.depart_date) || Number(sinks(a)) - Number(sinks(b)) || a.depart_time.slice(0, 5).localeCompare(b.depart_time.slice(0, 5)) || a.id - b.id).map((t) => t.id);
  const got = [];
  for (let off = 0; off < want.length; off += 7) got.push(...(await call('GET', `/admin/trips?limit=7&offset=${off}`)).j.items.map((t) => t.id));
  ok(got.join() === want.join(), 'A6 ghép các trang limit=7 = thứ tự ngày chạy → còn bán → đã chạy / hủy / quá giờ', { got: got.slice(0, 12), want: want.slice(0, 12) });
}

// A3: hàng loạt — mục lỗi không làm hỏng lô
r = await call('POST', '/admin/trips/cancel-many', { ids: [99999991, 99999992], cancel_reason_id: 4, cancel_note: 'sweep' });
ok(r.s === 200 && r.j.results.length === 2 && r.j.results.every((x) => !x.ok && x.error?.code), 'A3 cancel-many: lỗi từng mục, lô vẫn 200', r);
ok((await call('POST', '/admin/trips/cancel-many', { ids: [], cancel_reason_id: 4 })).s === 422, 'A3 cancel-many ids rỗng → 422');
r = await call('POST', '/admin/users/status-many', { ids: ['00000000-0000-4000-8000-000000000001'], is_active: false, reason: 'sweep' });
ok(r.s === 200 && r.j.results[0].ok === false, 'A3 users/status-many mục không tồn tại → ok:false', r);
const vt = (await call('GET', '/admin/vehicle-types')).j.find((t) => t.scope === 'line' && t.is_active && !t.deleted_at);
const mk = async (n) => (await call('POST', '/admin/vehicles', { plate: `99Z-${sfx}${n}`, vehicle_type_id: vt.id, is_active: true })).j;
const v1 = await mk(1), v2 = await mk(2);
if (v1?.id && v2?.id) {
  r = await call('POST', '/admin/vehicles/delete-many', { ids: [v1.id, 99999993, v2.id] });
  ok(r.s === 200 && r.j.results.map((x) => x.ok).join() === 'true,false,true', 'A3 vehicles/delete-many: 2 xoá được, 1 lỗi, đúng thứ tự', r.j);
  const left = (await call('GET', '/admin/vehicles')).j;
  ok(!left.some((v) => v.id === v1.id || v.id === v2.id), 'A3 hai xe đã mất khỏi danh sách');
} else ok(false, 'tạo xe test không được', { v1, v2 });

// C6 mục 5: mọi bảng danh mục mạng lưới trả updated_by_code (null với admin gốc)
for (const p of ['regions', 'directions', 'stations', 'stop-stations', 'routes', 'price-frames']) {
  const list = (await call('GET', '/admin/' + p)).j;
  ok(Array.isArray(list) && list.length > 0 && list.every((x) => 'updated_by_code' in x && 'updated_by_name' in x && 'updated_at' in x), `C6 GET /admin/${p}: có updated_at, updated_by_name, updated_by_code ở mọi dòng`, list?.find?.((x) => !('updated_by_code' in x)));
}

// C4: phơi mẫu cần khóa manage_trip_templates (create_trip một mình không đủ); đọc danh sách vẫn được.
const actor = async (tag, permissions) => {
  const t = (await call('POST', '/admin/employee-types', { name: `Sweep C4 ${tag} ${sfx}`, requires_license: false, is_active: true, note: null, permissions, grantable_permissions: [] })).j;
  const e = (await call('POST', '/admin/employees', { employee_type_id: t.id, full_name: `Sweep C4 ${tag} ${sfx}`, phone_number: '0900000000', email: null, address: null, license: null, license_expiry: null, hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [], primary_station_id: null, region_keys: [], reason: null })).j;
  const username = `sweepc4${tag}${sfx}`;
  await call('POST', '/admin/users', { employee_id: e.id, username, password: 'Matkhau12' });
  const saved = cookie;
  cookie = '';
  await call('POST', '/auth/login', { username, password: 'Matkhau12' });
  await call('POST', '/auth/change-password', { current_password: 'Matkhau12', new_password: 'Matkhau34' });
  const mine = cookie;
  cookie = saved;
  return mine;
};
const withCookie = async (c, f) => { const saved = cookie; cookie = c; try { return await f(); } finally { cookie = saved; } };
const cat = (await call('GET', '/admin/permission-catalog')).j;
ok(Array.isArray(cat) && cat.some((p) => p.key === 'manage_trip_templates' && p.group_key === 'trip_management'), 'C4 danh mục quyền có manage_trip_templates');
const onlyCreate = await actor('a', ['create_trip']);
const withTpl = await actor('b', ['manage_trip_templates']);
r = await withCookie(onlyCreate, () => call('POST', '/admin/trip-templates', {}));
ok(r.s === 403, 'C4 chỉ có create_trip: tạo phơi mẫu → 403', r);
r = await withCookie(onlyCreate, () => call('GET', '/admin/trip-templates'));
ok(r.s === 200, 'C4 chỉ có create_trip: vẫn đọc được danh sách phơi mẫu', r.s);
r = await withCookie(withTpl, () => call('POST', '/admin/trip-templates', {}));
ok(r.s === 422, 'C4 có manage_trip_templates: qua cổng quyền (body sai → 422)', r);
r = await withCookie(withTpl, () => call('GET', '/admin/trip-templates'));
ok(r.s === 200, 'C4 chỉ có manage_trip_templates: đọc được danh sách phơi mẫu', r.s);

console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
