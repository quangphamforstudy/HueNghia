// Quét API Giá vé end-to-end theo hợp đồng ở src/frontend/entities/pricing/api/pricingApi.ts (dữ liệu theo Plan/ERD_Gia.mmd).
// Cần backend đang chạy + DB đã seed (admin, mạng lưới, thiết lập vận tải, khung giá mẫu). Mật khẩu admin: thử Admin12345 rồi ChangeMe123.
// Chạy: API=http://localhost:8091/api npm run test:price. Dữ liệu tạo ra dùng hậu tố ngẫu nhiên và được dọn cuối bài.
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 500) : '')); };

class Client {
  cookie = '';
  async call(method, path, body) {
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const text = await res.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
  del = (p) => this.call('DELETE', p);
}
const code = (r) => r.j?.error?.code;
const sfx = Date.now().toString().slice(-6);

// ---------- đăng nhập ----------
const anon = new Client();
ok((await anon.get('/admin/price-frames')).s === 401, '401 khi chưa đăng nhập GET /admin/price-frames');
ok((await anon.post('/admin/price-frames', {})).s === 401, '401 khi chưa đăng nhập POST');

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// ---------- dữ liệu tham chiếu ----------
const [routes, stations, types, layouts] = await Promise.all(['routes', 'stations', 'vehicle-types', 'seat-layouts'].map(async (p) => (await admin.get('/admin/' + p)).j));
const route = (label) => routes.find((x) => x.label === label);
const st = (name) => stations.find((x) => x.name === name);
const T34 = types.find((t) => t.name === 'Giường nằm 34 chỗ');
const T36 = types.find((t) => t.name === 'Xe thường 36 giường');
const T45 = types.find((t) => t.name === 'Ghế ngồi 45 chỗ');
const shuttle = types.find((t) => t.scope === 'shuttle' && !t.deleted_at);
const sgLx = route('Sài Gòn - Long Xuyên'), sgTc = route('Sài Gòn - Tân Châu'), bdTc = route('Bình Dương - Tân Châu');
const [md, kdv, ct, lx, tc, bd] = ['Bến xe Miền Đông', '508 Kinh Dương Vương', 'Bến xe Cần Thơ', 'Bến xe Long Xuyên', 'Bến xe Tân Châu', 'Bến xe Bình Dương'].map(st);
const ready = sgLx && sgTc && bdTc && md && kdv && ct && lx && tc && bd && T34 && T36 && T45;
ok(ready, 'có đủ dữ liệu mẫu để quét (chạy npm run db:seed nếu thiếu)');
if (!ready) { console.log(`\n${pass} đạt, ${fail} lỗi`); process.exit(1); }

const list = async () => (await admin.get('/admin/price-frames')).j;
const vehOf = (f, name) => f.vehicles.find((v) => v.vehicle_type === name);
const fpath = (f) => `/admin/price-frames/${f.route_id}/${encodeURIComponent(f.frame_id)}`;
const veh = (vehicle_type, price, double_seat_price = 0) => ({ vehicle_type, price, double_seat_price });

// ---------- dữ liệu mẫu từ mock frontend ----------
const frames = await list();
ok(Array.isArray(frames) && frames.every((f) => typeof f.route_id === 'number' && typeof f.frame_id === 'string' && Array.isArray(f.from_station_ids) && Array.isArray(f.vehicles)), 'đúng hình dạng hợp đồng', frames[0]);
const seed1 = frames.find((f) => f.route_id === sgLx.id && f.to_station_ids.includes(lx.id) && vehOf(f, T34.name));
ok(seed1 && [md.id, kdv.id].every((x) => seed1.from_station_ids.includes(x)), 'khung mẫu SG-LX: đi {MĐ, 508KDV} → đến {Long Xuyên}', seed1);
ok(vehOf(seed1, T34.name)?.price === 250000 && vehOf(seed1, T34.name)?.double_seat_price === 450000 && vehOf(seed1, T36.name)?.price === 230000 && vehOf(seed1, T36.name)?.pending === false, 'giá mẫu đơn/đôi đúng, không phải giá chờ', seed1?.vehicles);
const seedPending = frames.find((f) => f.route_id === sgTc.id && vehOf(f, T34.name)?.pending);
ok(seedPending && seedPending.from_station_ids.length === 0 && vehOf(seedPending, T34.name).price === 280000, 'khung rỗng giữ giá chờ 280000 (pending = true)', seedPending);

// ---------- tạo khung: kiểm tra đầu vào ----------
r = await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [] });
ok(r.s === 400 || r.s === 422, 'không có loại xe → lỗi', r);
r = await admin.post('/admin/price-frames', { route_id: 999999, vehicles: [veh(T34.name, 1000)] });
ok(r.s === 422 && code(r) === 'VALIDATION_ERROR', 'tuyến không tồn tại → 422', r);
r = await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh('Loại xe không có ' + sfx, 1000)] });
ok(r.s === 422, 'loại xe không tồn tại → 422', r);
if (shuttle) ok((await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(shuttle.name, 1000)] })).s === 422, 'loại xe trung chuyển (scope shuttle) → 422');
ok((await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(T34.name, null)] })).s === 422, 'thêm khung mà không có giá → 422');
ok((await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(T34.name, 0)] })).s === 422, 'giá 0 → 422');
ok([400, 422].includes((await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(T34.name, 1000.5)] })).s), 'giá lẻ → lỗi');
ok((await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(T34.name, 1000, -1)] })).s !== 201, 'giá đôi âm → lỗi');
ok((await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(T34.name, 1000), veh(T34.name, 2000)] })).s === 422, 'loại xe lặp → 422');

// ---------- tạo khung hợp lệ (giá chờ) → sửa gắn trạm (giá áp vào cặp) ----------
r = await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(T34.name, 300000, 500000), veh(T45.name, 200000)] });
ok(r.s === 201, 'tạo khung 201', r);
const f1 = r.j;
ok(f1?.frame_id && f1.from_station_ids.length === 0 && f1.to_station_ids.length === 0 && vehOf(f1, T34.name)?.pending === true && vehOf(f1, T34.name).price === 300000, 'khung mới rỗng, giá chờ', f1);

r = await admin.patch(fpath(f1), { from_station_ids: [md.id], to_station_ids: [tc.id], vehicles: [veh(T34.name, 300000, 500000)] });
ok(r.s === 422, 'trạm đi không thuộc tuyến → 422', r);
r = await admin.patch(fpath(f1), { from_station_ids: [bd.id], to_station_ids: [lx.id], vehicles: [veh(T34.name, 300000)] });
ok(r.s === 422, 'trạm đến không thuộc tuyến → 422', r);
ok((await admin.patch(`/admin/price-frames/${bdTc.id}/khong-co`, { from_station_ids: [], to_station_ids: [], vehicles: [veh(T34.name, 1)] })).s === 404, 'khung không tồn tại → 404');

r = await admin.patch(fpath(f1), { from_station_ids: [bd.id], to_station_ids: [tc.id], vehicles: [veh(T34.name, 310000, 510000), veh(T45.name, 210000)] });
ok(r.s === 200, 'sửa gắn trạm 200', r);
ok(vehOf(r.j, T34.name)?.pending === false && vehOf(r.j, T34.name).price === 310000 && vehOf(r.j, T34.name).double_seat_price === 510000, 'có cặp → giá áp vào cặp, hết giá chờ', r.j);
ok(vehOf(r.j, T45.name)?.price === 210000, 'loại xe thứ hai cũng có giá', r.j);

// ---------- trùng cặp ----------
// Cặp MĐ → Long Xuyên (T34) đã thuộc khung mẫu của SG-LX.
r = await admin.post('/admin/price-frames', { route_id: sgLx.id, vehicles: [veh(T34.name, 111000)] });
const dup = r.j;
r = await admin.patch(fpath(dup), { from_station_ids: [md.id], to_station_ids: [lx.id], vehicles: [veh(T34.name, 111000)] });
ok(r.s === 409 && code(r) === 'PAIR_CLASH', 'cặp + loại xe đã thuộc khung khác → 409 PAIR_CLASH', r);
ok(String(r.j?.error?.message).includes('Bến xe Miền Đông') && String(r.j?.error?.message).includes('Sài Gòn - Long Xuyên'), 'thông báo nêu trạm và tuyến đang giữ cặp', r.j);
// Trạm vừa là điểm đi vừa là điểm đến (508 KDV là trạm nhận thêm của SG-LX nên chọn được cả hai phía) → 422, nêu tên trạm; không ghi gì.
r = await admin.patch(fpath(dup), { from_station_ids: [md.id, kdv.id], to_station_ids: [kdv.id, lx.id], vehicles: [veh(T45.name, 150000)] });
ok(r.s === 422 && code(r) === 'VALIDATION_ERROR' && String(r.j?.error?.message).includes('508 Kinh Dương Vương') && String(r.j?.error?.message).includes('không thể vừa là điểm đi vừa là điểm đến'), 'trạm vừa là điểm đi vừa là điểm đến → 422', r);
ok((await list()).find((f) => f.frame_id === dup.frame_id).from_station_ids.length === 0, 'bị từ chối thì khung không đổi');
r = await admin.patch(fpath(dup), { from_station_ids: [kdv.id], to_station_ids: [kdv.id], vehicles: [veh(T45.name, 150000)] });
ok(r.s === 422, 'trạm đi = trạm đến (cùng 1 trạm) → 422', r);
// Khác loại xe thì không trùng: dùng T45 cho cặp đó.
r = await admin.patch(fpath(dup), { from_station_ids: [md.id], to_station_ids: [lx.id], vehicles: [veh(T45.name, 150000)] });
ok(r.s === 200 && vehOf(r.j, T45.name)?.price === 150000, 'cùng cặp nhưng khác loại xe → khung riêng, giá riêng', r);
ok(vehOf((await list()).find((f) => f.frame_id === seed1.frame_id), T34.name).price === 250000, 'giá khung mẫu không bị đụng');

// ---------- price null giữ giá cũ; xoá khung → giá của cặp biến mất ----------
r = await admin.patch(fpath(dup), { from_station_ids: [md.id], to_station_ids: [lx.id], vehicles: [veh(T45.name, null)] });
ok(r.s === 200 && vehOf(r.j, T45.name).price === 150000, 'loại xe price null trên khung đã có giá: giữ nguyên giá hiện có', r.j);
ok((await admin.del(fpath(dup))).s === 204, 'xoá khung 204');
ok((await admin.del(fpath(dup))).s === 404, 'xoá lại → 404');
r = await admin.post('/admin/price-frames', { route_id: sgLx.id, vehicles: [veh(T45.name, 99000)] });
const again = r.j;
r = await admin.patch(fpath(again), { from_station_ids: [md.id], to_station_ids: [lx.id], vehicles: [veh(T45.name, null)] });
ok(r.s === 200 && vehOf(r.j, T45.name).price === null, 'khung cũ xoá → cặp mất giá 150000 (không còn giá cũ)', r.j);
await admin.del(fpath(again));

// ---------- cascade: xoá tuyến ----------
await admin.del(fpath(f1));
r = await admin.post(`/admin/routes/${bdTc.id}/duplicate`);
ok(r.s === 201 || r.s === 200, 'nhân bản tuyến để thử cascade', r);
const copy = r.j;
r = await admin.post('/admin/price-frames', { route_id: copy.id, vehicles: [veh(T45.name, 77000)] });
const fc = r.j;
r = await admin.patch(fpath(fc), { from_station_ids: [bd.id], to_station_ids: [tc.id], vehicles: [veh(T45.name, 77000)] });
ok(r.s === 200, 'khung trên tuyến sao chép có cặp', r);
ok((await admin.del(`/admin/routes/${copy.id}`)).s === 204, 'xoá tuyến 204');
ok(!(await list()).some((f) => f.route_id === copy.id), 'xoá tuyến → khung giá của tuyến biến mất');
r = await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(T45.name, 1000)] });
const probe = r.j;
r = await admin.patch(fpath(probe), { from_station_ids: [bd.id], to_station_ids: [tc.id], vehicles: [veh(T45.name, null)] });
ok(r.s === 200 && vehOf(r.j, T45.name).price === null && vehOf(r.j, T45.name).pending === false, 'xoá tuyến → station_price của cặp bị xoá (không còn giá 77000)', r.j);
await admin.del(fpath(probe));

// ---------- cascade: xoá loại xe ----------
const layout = layouts.find((l) => l.is_active && !l.deleted_at);
r = await admin.post('/admin/vehicle-types', { name: `Loại thử giá ${sfx}`, scope: 'line', is_passenger: true, is_cargo: false, default_layout_id: layout?.id });
ok(r.s === 201, 'tạo loại xe tạm', r);
const tmp = r.j;
r = await admin.post('/admin/price-frames', { route_id: bdTc.id, vehicles: [veh(tmp.name, 55000)] });
ok(r.s === 201, 'tạo khung với loại xe tạm', r);
ok((await admin.del(`/admin/vehicle-types/${tmp.id}`)).s === 204, 'xoá loại xe 204');
ok(!(await list()).some((f) => f.vehicles.some((v) => v.vehicle_type === tmp.name)), 'xoá loại xe → gỡ khỏi khung, khung hết loại xe thì bỏ');

// ---------- quyền: user thật theo từng loại nhân viên ----------
// A = chỉ manage_prices; B = chỉ sell_ticket (đọc được giá, không ghi); C = 0 quyền; D = chỉ manage_routes (đọc được giá, không ghi).
const mkActor = async (tag, permissions) => {
  const t = await admin.post('/admin/employee-types', { name: `Loại giá ${tag} ${sfx}`, requires_license: false, is_active: true, note: null, permissions, grantable_permissions: [] });
  const e = await admin.post('/admin/employees', {
    employee_type_id: t.j?.id, full_name: `NV giá ${tag} ${sfx}`, phone_number: '0900000000', email: null, address: null, license: null, license_expiry: null,
    hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [], primary_station_id: null, region_keys: [], reason: null,
  });
  const username = `gia${tag.toLowerCase()}${sfx}`;
  const u = await admin.post('/admin/users', { employee_id: e.j?.id, username, password: 'Matkhau12' });
  const c = new Client();
  const l = await c.post('/auth/login', { username, password: 'Matkhau12' });
  await c.post('/auth/change-password', { current_password: 'Matkhau12', new_password: 'Matkhau34' });
  ok(t.s === 201 && e.s === 201 && u.s === 201 && l.s === 200, `tạo actor ${tag}`, [t.s, e.s, u.s, l.s]);
  return c;
};
const [A, Bq, C, D] = await Promise.all([mkActor('A', ['manage_prices']), mkActor('B', ['sell_ticket']), mkActor('C', []), mkActor('D', ['manage_routes'])]);
const body = { route_id: bdTc.id, vehicles: [veh(T34.name, 123000)] };

// A (manage_prices): đọc + ghi đủ, và đọc được dữ liệu tham chiếu để dựng form
for (const p of ['price-frames', 'routes', 'directions', 'stations', 'vehicle-types']) ok((await A.get('/admin/' + p)).s === 200, `A (manage_prices) đọc được /admin/${p}`);
r = await A.post('/admin/price-frames', body);
ok(r.s === 201, 'A tạo khung 201', r);
const fa = r.j;
ok((await A.patch(fpath(fa), { from_station_ids: [bd.id], to_station_ids: [tc.id], vehicles: [veh(T34.name, 124000)] })).s === 200, 'A sửa khung 200');
ok((await A.del(fpath(fa))).s === 204, 'A xoá khung 204');
ok((await A.post('/admin/routes', {})).s === 403, 'A (chỉ manage_prices) KHÔNG ghi được tuyến → 403');
ok((await A.post('/admin/vehicle-types', {})).s === 403, 'A KHÔNG ghi được loại xe → 403');

// B (sell_ticket) và D (manage_routes): đọc giá được, ghi bị 403, vẫn không đụng dữ liệu
r = await admin.post('/admin/price-frames', body);
const fb = r.j;
for (const [name, X] of [['B (sell_ticket)', Bq], ['D (manage_routes)', D]]) {
  ok((await X.get('/admin/price-frames')).s === 200, `${name} đọc được danh sách giá`);
  ok(code(await X.post('/admin/price-frames', body)) === 'FORBIDDEN', `${name} POST → 403 FORBIDDEN`);
  ok(code(await X.patch(fpath(fb), { from_station_ids: [], to_station_ids: [], vehicles: [veh(T34.name, 1)] })) === 'FORBIDDEN', `${name} PATCH → 403`);
  ok(code(await X.del(fpath(fb))) === 'FORBIDDEN', `${name} DELETE → 403`);
}
ok((await Bq.get('/admin/routes')).s === 403, 'B (không có quyền tuyến/giá) KHÔNG đọc được /admin/routes → 403');
ok(vehOf((await list()).find((f) => f.frame_id === fb.frame_id), T34.name)?.price === 123000, 'sau các lần 403, khung vẫn nguyên giá 123000');
await admin.del(fpath(fb));

// C (0 quyền): mọi thứ 403
ok(code(await C.get('/admin/price-frames')) === 'FORBIDDEN', 'C (0 quyền) GET → 403');
ok(code(await C.post('/admin/price-frames', body)) === 'FORBIDDEN', 'C POST → 403');
ok((await C.del(fpath(seed1))).s === 403, 'C DELETE → 403');
ok((await list()).some((f) => f.frame_id === seed1.frame_id), 'khung mẫu còn nguyên sau mọi lần bị từ chối');

// ---------- dọn ----------
for (const f of await list()) if (![seed1.frame_id, seedPending.frame_id].includes(f.frame_id) && f.route_id === bdTc.id) await admin.del(fpath(f));

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
