// B3 (BACKEND_TODO): xoá / khoá SONG SONG thật — frontend gửi tối đa 4 request cùng lúc (BULK_CONCURRENCY), quét thêm 12 cùng lúc.
// Với mỗi loại: tạo N bản ghi, gửi N DELETE (hoặc PATCH status) cùng lúc bằng Promise.all, kiểm: mọi request 204/200 (không 409 giả, không 5xx),
// bản ghi mất hết, các bản ghi còn lại không bị trùng sort_order. Cũng quét TẠO song song (advisory lock) để sort_order không trùng.
// Chạy: API=http://localhost:8095/api node scripts/parallel-sweep.mjs  (cần admin / Admin12345 + dữ liệu mẫu; dọn dẹp bản ghi test trong lúc chạy).
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 500) : '')); };
let cookie = '';
const call = async (method, path, body) => {
  const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không JSON */ }
  return { s: res.status, j };
};
const sfx = Date.now().toString().slice(-6);
const N = 12;
const seq = (n) => Array.from({ length: n }, (_, i) => i);
const login = await call('POST', '/auth/login', { username: 'admin', password: 'Admin12345' });
ok(login.s === 200, 'admin đăng nhập');

const dupOrders = (rows) => { const o = rows.map((r) => r.sort_order); return o.length !== new Set(o).size; };
const bad = (rs) => rs.filter((r) => ![200, 201, 204].includes(r.s)).map((r) => ({ s: r.s, j: r.j }));
/** Gửi `ids.length` DELETE cùng lúc rồi kiểm. */
async function parallelDelete(label, path, ids, listPath) {
  const rs = await Promise.all(ids.map((i) => call('DELETE', `${path}/${i}`)));
  ok(bad(rs).length === 0 && !rs.some((r) => r.s >= 500), `${label}: ${ids.length} DELETE song song đều thành công (không 409 giả / 5xx)`, bad(rs).slice(0, 3));
  if (listPath) {
    const left = (await call('GET', listPath)).j;
    ok(!left.some((x) => ids.includes(x.id) && !x.deleted_at), `${label}: mọi bản ghi đã mất (hoặc xoá mềm deleted_at)`);
  }
}
const create = async (path, bodies) => (await Promise.all(bodies.map((b) => call('POST', path, b)))).map((r) => r.j);
const created = (label, rows, n) => { ok(rows.length === n && rows.every((x) => x?.id), `${label}: tạo ${n} bản ghi test`, rows.filter((x) => !x?.id).slice(0, 2)); return rows.filter((x) => x?.id).map((x) => x.id); };

// ---- danh mục có sẵn ----
const [dirs, regions, types, stations] = await Promise.all(['directions', 'regions', 'vehicle-types', 'stations'].map(async (p) => (await call('GET', '/admin/' + p)).j));
const dir = dirs.find((d) => d.active);
const reg = regions.find((r) => r.id === dir.from_region_id);
const lineType = types.find((t) => t.scope === 'line' && t.is_active && !t.deleted_at && t.is_passenger);

// ---- xe ----
let ids = created('xe', await create('/admin/vehicles', seq(N).map((i) => ({ plate: `98P-${sfx}${i}`, vehicle_type_id: lineType.id, is_active: true }))), N);
await parallelDelete('xe', '/admin/vehicles', ids, '/admin/vehicles');

// ---- sơ đồ ghế + loại xe (xoá loại xe song song rồi mới xoá sơ đồ) ----
const seat = (code, i) => ({ seat_code: code, floor: 1, sort_order: i, label: null, is_hidden: false });
const layIds = created('sơ đồ ghế', await create('/admin/seat-layouts', seq(N).map((i) => ({ name: `Par sơ đồ ${sfx}-${i}`, description: null, is_double_deck: false, cols_per_row: 2, driver_seat_label: null, is_active: true, seats: [seat('A1', 0), seat('A2', 1)] }))), N);
const typeIds = created('loại xe', await create('/admin/vehicle-types', layIds.map((l, i) => ({ name: `Par loại ${sfx}-${i}`, description: null, scope: 'line', is_passenger: true, is_cargo: false, seat_count: null, default_layout_id: l, is_active: true }))), N);
await parallelDelete('loại xe', '/admin/vehicle-types', typeIds, null);
await parallelDelete('sơ đồ ghế', '/admin/seat-layouts', layIds, '/admin/seat-layouts');

// ---- trạm + điểm dừng: tạo song song (sort_order không trùng) rồi xoá song song ----
const stIds = created('trạm', await create('/admin/stations', seq(N).map((i) => ({ name: `Par trạm ${sfx}-${i}`, region_id: reg.id, address: 'A', active: true }))), N);
let stRows = (await call('GET', '/admin/stations')).j;
ok(!dupOrders(stRows.filter((s) => stIds.includes(s.id))), 'trạm: tạo song song không trùng sort_order', stRows.filter((s) => stIds.includes(s.id)).map((s) => s.sort_order));
const stopIds = created('điểm dừng', await create('/admin/stop-stations', seq(N).map((i) => ({ station_id: stIds[0], name: `Par điểm ${sfx}-${i}`, address: 'A', hotline: '' }))), N);
const stopRows = (await call('GET', '/admin/stop-stations')).j;
ok(!dupOrders(stopRows.filter((s) => stopIds.includes(s.id))), 'điểm dừng: tạo song song không trùng sort_order', stopRows.filter((s) => stopIds.includes(s.id)).map((s) => s.sort_order));
const othersBefore = stRows.filter((s) => !stIds.includes(s.id)).map((s) => `${s.id}:${s.sort_order}`).sort().join();
await parallelDelete('điểm dừng', '/admin/stop-stations', stopIds, '/admin/stop-stations');

// ---- tuyến + khung giá ----
const from = stations.find((s) => s.region_id === dir.from_region_id && s.active && !s.is_system), to = stations.find((s) => s.region_id === dir.to_region_id && s.active && !s.is_system);
const routeIds = created('tuyến', await create('/admin/routes', seq(N).map((i) => ({ direction_id: dir.id, label: `Par tuyến ${sfx}-${i}`, abbr: null, vehicle_type: null, from_station_ids: [from.id], to_station_ids: [to.id], pickup_station_ids: [], active: true }))), N);
const routeRows = (await call('GET', '/admin/routes')).j;
ok(!dupOrders(routeRows.filter((r) => routeIds.includes(r.id))), 'tuyến: tạo song song không trùng sort_order', routeRows.filter((r) => routeIds.includes(r.id)).map((r) => r.sort_order));
const frames = await Promise.all(routeIds.map((r) => call('POST', '/admin/price-frames', { route_id: r, vehicles: [{ vehicle_type: lineType.name, price: 100000, double_seat_price: 0 }] })));
ok(frames.every((f) => f.s === 201), 'khung giá: tạo song song (mỗi tuyến một khung)', frames.filter((f) => f.s !== 201).slice(0, 2));
const fr = await Promise.all(frames.map((f) => call('POST', '/admin/price-frames', { route_id: f.j.route_id, vehicles: [{ vehicle_type: lineType.name, price: 200000, double_seat_price: 0 }] })));
const allFrames = [...frames, ...fr].filter((f) => f.s === 201).map((f) => f.j);
const rs = await Promise.all(allFrames.map((f) => call('DELETE', `/admin/price-frames/${f.route_id}/${encodeURIComponent(f.frame_id)}`)));
ok(bad(rs).length === 0, `khung giá: ${allFrames.length} DELETE song song (2 khung / tuyến) đều thành công`, bad(rs).slice(0, 3));
await parallelDelete('tuyến', '/admin/routes', routeIds, '/admin/routes');
await parallelDelete('trạm', '/admin/stations', stIds, '/admin/stations');
stRows = (await call('GET', '/admin/stations')).j;
ok(stRows.filter((s) => !stIds.includes(s.id)).map((s) => `${s.id}:${s.sort_order}`).sort().join() === othersBefore, 'xoá trạm song song không đổi sort_order của trạm còn lại (không đánh lại thứ tự)');

// ---- khoá / mở khoá song song nhiều tài khoản ----
const etypes = (await call('GET', '/admin/employee-types')).j;
const et = etypes.find((t) => t.is_active && !t.requires_license && t.code !== 'hr');
const emp = (i) => ({ employee_type_id: et.id, full_name: `Par NV ${sfx}-${i}`, phone_number: '0900000000', email: null, address: null, license: null, license_expiry: null, hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [], primary_station_id: null, region_keys: [], reason: null });
const emps = await create('/admin/employees', seq(N).map(emp));
const users = await Promise.all(emps.map((e, i) => call('POST', '/admin/users', { employee_id: e.id, username: `par${sfx}${i}`, password: 'Matkhau12' })));
ok(users.every((u) => u.s === 201), 'tài khoản: tạo 12 tài khoản test', users.filter((u) => u.s !== 201).slice(0, 2));
const uids = users.map((u) => u.j.id ?? u.j.user_id);
const patch = (active) => Promise.all(uids.map((id) => call('PATCH', `/admin/users/${id}/status`, { is_active: active, reason: 'parallel-sweep' })));
let ps = await patch(false);
ok(bad(ps).length === 0, 'khoá 12 tài khoản song song đều 200', bad(ps).slice(0, 3));
let list = (await call('GET', '/admin/users')).j;
ok(uids.every((id) => list.find((u) => (u.id ?? u.user_id) === id)?.is_active === false), 'cả 12 tài khoản đã bị khoá');
ps = await patch(true);
ok(bad(ps).length === 0, 'mở khoá 12 tài khoản song song đều 200', bad(ps).slice(0, 3));
list = (await call('GET', '/admin/users')).j;
ok(uids.every((id) => list.find((u) => (u.id ?? u.user_id) === id)?.is_active === true), 'cả 12 tài khoản đã mở lại');
// khoá cùng một tài khoản 4 lần cùng lúc: không được 5xx
const dbl = await Promise.all([0, 1, 2, 3].map(() => call('PATCH', `/admin/users/${uids[0]}/status`, { is_active: false, reason: 'parallel-sweep' })));
ok(!dbl.some((r) => r.s >= 500), 'khoá cùng một tài khoản 4 lần cùng lúc: không có 5xx', dbl.map((r) => r.s));

console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
