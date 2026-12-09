// Quét API Mạng lưới tuyến end-to-end theo hợp đồng ở src/frontend/entities/network/api/networkApi.ts.
// Cần backend đang chạy + DB đã seed (admin + dữ liệu mẫu mạng lưới). Mật khẩu admin: thử Admin12345 rồi ChangeMe123.
// Chạy: npm run test:network  (đặt API=http://localhost:8081/api nếu không dùng cổng 8080). Dữ liệu tạo ra có hậu tố ngẫu nhiên và được dọn cuối bài.
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : '')); };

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
const sfx = Date.now().toString().slice(-5);

const anon = new Client();
for (const p of ['regions', 'stations', 'stop-stations', 'directions', 'routes']) ok((await anon.get('/admin/' + p)).s === 401, `401 khi chưa đăng nhập GET /admin/${p}`);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) {
  r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
  await admin.post('/auth/change-password', { current_password: 'ChangeMe123', new_password: 'Admin12345' });
}
ok((await admin.get('/admin/regions')).s === 200, 'admin đăng nhập được', r);

// ---------- dữ liệu mẫu ----------
const regions = (await admin.get('/admin/regions')).j;
const stations = (await admin.get('/admin/stations')).j;
const directions = (await admin.get('/admin/directions')).j;
const routes = (await admin.get('/admin/routes')).j;
const byKey = (xs, k, v) => xs.find((x) => x[k] === v);
ok(regions.length >= 4 && byKey(regions, 'code', 'SG')?.name === 'Sài Gòn', 'seed: tỉnh Sài Gòn mã SG', regions);
ok(stations.length >= 6 && byKey(stations, 'code', 'SG02')?.name === 'Bến xe Miền Đông', 'seed: trạm SG02', stations);
ok(byKey(directions, 'code', 'sg-ct-ag')?.via_region_ids.length === 1, 'seed: hướng sg-ct-ag có 1 tỉnh giữa', directions);
const sglx = byKey(routes, 'abbr', 'SG-LX');
ok(sglx && sglx.from_station_ids.length === 1 && sglx.pickup_station_ids.length >= 3 && [...sglx.from_station_ids, ...sglx.to_station_ids].every((x) => sglx.pickup_station_ids.includes(x)), 'seed: tuyến SG-LX (trạm đi / đến luôn là trạm nhận)', sglx);
ok(regions[0].created_at && 'created_by_name' in regions[0], 'có trường audit');
const sg = byKey(regions, 'code', 'SG'), ct = byKey(regions, 'code', 'CT'), ag = byKey(regions, 'code', 'AG'), bd = byKey(regions, 'code', 'BD');
const stOf = (rid) => stations.find((s) => s.region_id === rid);

// ---------- REGIONS ----------
r = await admin.post('/admin/regions', { name: `Tỉnh Thử ${sfx}`, active: true });
ok(r.s === 201 && /^[A-Z0-9]+$/.test(r.j?.code), 'POST region tự sinh mã', r);
const reg = r.j;
ok(code(await admin.post('/admin/regions', { name: `tỉnh thử ${sfx}` })) === 'NAME_EXISTS', 'region trùng tên (không phân biệt hoa thường) → 409');
ok((await admin.post('/admin/regions', { name: '  ' })).s === 422, 'region tên trống → 422');
ok((await admin.patch(`/admin/regions/${reg.id}`, { name: `Tỉnh Thử ${sfx}b` })).j?.code === reg.code, 'đổi tên không đổi mã');

// ---------- STATIONS ----------
r = await admin.post('/admin/stations', { name: `Trạm thử ${sfx}`, region_id: reg.id, address: 'Số 1', hotline_cargo: '', hotline_ticket: '0900', active: true });
ok(r.s === 201 && r.j?.code === `${reg.code}01` && r.j.hotline_cargo === null, 'POST station mã = mã tỉnh + 01, chuỗi rỗng → null', r);
const stn = r.j;
r = await admin.post('/admin/stations', { name: `Trạm thử ${sfx} B`, region_id: reg.id });
ok(r.j?.code === `${reg.code}02`, 'trạm kế tiếp mã 02', r);
const stn2 = r.j;
ok(code(await admin.post('/admin/stations', { name: `TRẠM THỬ ${sfx}`, region_id: reg.id })) === 'NAME_EXISTS', 'station trùng tên → 409');
ok(code(await admin.post('/admin/stations', { name: 'x', region_id: 999999 })) === 'INVALID_REGION', 'station tỉnh không tồn tại → 422');
ok((await admin.patch(`/admin/stations/${stn.id}`, { active: false })).j?.active === false, 'PATCH riêng { active }');
r = await admin.patch(`/admin/regions/${reg.id}`, { active: false });
ok(r.s === 409 && code(r) === 'IN_USE' && /còn 1 trạm đang bật/.test(r.j.error.message), 'tắt tỉnh còn trạm đang bật → 409 IN_USE', r);
await admin.patch(`/admin/stations/${stn2.id}`, { active: false });
ok((await admin.patch(`/admin/regions/${reg.id}`, { active: false })).j?.active === false, 'tắt tỉnh khi mọi trạm đã tắt → 200');
await admin.patch(`/admin/regions/${reg.id}`, { active: true });
await admin.patch(`/admin/stations/${stn.id}`, { active: true });
await admin.patch(`/admin/stations/${stn2.id}`, { active: true });

// move trạm: đổi chỗ trong cùng tỉnh
let list = (await admin.get('/admin/stations')).j.filter((s) => s.region_id === reg.id);
ok(list[0].id === stn.id && list[1].id === stn2.id, 'thứ tự ban đầu');
ok((await admin.post(`/admin/stations/${stn2.id}/move`, { delta: -1 })).s === 204, 'move up → 204');
list = (await admin.get('/admin/stations')).j.filter((s) => s.region_id === reg.id);
ok(list[0].id === stn2.id && list[1].id === stn.id, 'move đổi chỗ trong tỉnh', list.map((s) => s.id));
ok((await admin.post(`/admin/stations/${stn2.id}/move`, { delta: -1 })).s === 204, 'move ở đầu nhóm không lỗi');
ok((await admin.post(`/admin/stations/${stn.id}/move`, { delta: 2 })).s === 422, 'delta lạ → 422');

// ---------- STOP STATIONS ----------
r = await admin.post('/admin/stop-stations', { station_id: stn.id, name: `Điểm ${sfx}`, address: 'A', hotline: '' });
ok(r.s === 201 && /^D\d{3,}$/.test(r.j?.code), 'POST stop mã Dxxx', r);
const stop = r.j;
ok(code(await admin.post('/admin/stop-stations', { station_id: stn.id, name: `điểm ${sfx}` })) === 'NAME_EXISTS', 'stop trùng tên trong trạm → 409');
ok((await admin.post('/admin/stop-stations', { station_id: stn2.id, name: `Điểm ${sfx}` })).s === 201, 'cùng tên ở trạm khác → 201');
ok(code(await admin.post('/admin/stop-stations', { station_id: 999999, name: 'x' })) === 'INVALID_STATION', 'stop trạm không tồn tại → 422');
ok((await admin.get('/admin/stop-stations')).j.some((s) => s.id === stop.id), 'GET stop-stations');

// ---------- DIRECTIONS ----------
r = await admin.post('/admin/directions', { label: `Hướng thử ${sfx}`, from_region_id: sg.id, to_region_id: sg.id, via_region_ids: [] });
ok(r.s === 422 && code(r) === 'INVALID_DIRECTION', 'hướng đi = đến → 422', r);
ok((await admin.post('/admin/directions', { label: 'x', from_region_id: sg.id, to_region_id: ag.id, via_region_ids: [ag.id] })).s === 422, 'tỉnh giữa trùng tỉnh đến → 422');
r = await admin.post('/admin/directions', { label: 'x', from_region_id: sg.id, to_region_id: ag.id, via_region_ids: [ct.id] });
ok(r.s === 409 && code(r) === 'ROUTE_EXISTS', 'trùng lộ trình → 409 ROUTE_EXISTS', r);
r = await admin.post('/admin/directions', { label: `Hướng thử ${sfx}`, from_region_id: reg.id, to_region_id: ag.id, via_region_ids: [bd.id, ct.id] });
ok(r.s === 201 && r.j?.code === `${reg.code.toLowerCase()}-bd-ct-ag` && r.j.via_region_ids.join() === `${bd.id},${ct.id}`, 'POST direction mã ghép + via theo thứ tự', r);
const dir = r.j;
r = await admin.patch(`/admin/directions/${dir.id}`, { label: `Hướng thử ${sfx}`, from_region_id: reg.id, to_region_id: ag.id, via_region_ids: [ct.id, bd.id] });
ok(r.s === 200 && r.j.via_region_ids.join() === `${ct.id},${bd.id}` && r.j.code.endsWith('-ct-bd-ag'), 'đổi thứ tự tỉnh giữa → mã mới', r);

// ---------- ROUTES ----------
const stAg = stOf(ag.id), stBd = stOf(bd.id);
const body = (o = {}) => ({ direction_id: dir.id, label: `Tuyến thử ${sfx}`, abbr: `t-${sfx}`, vehicle_type: null, from_station_ids: [stn.id, stn2.id], to_station_ids: [stAg.id], pickup_station_ids: [stBd.id], active: true, ...o });
r = await admin.post('/admin/routes', body());
ok(r.s === 201 && r.j?.abbr === `T-${sfx}` && r.j.from_station_ids.length === 2 && r.j.pickup_station_ids.join() === [stn.id, stn2.id, stBd.id, stAg.id].join(), 'POST route nhiều trạm đi, mã tuyến chuẩn hoá; lộ trình theo thứ tự trạm đi → trạm đón → trạm đến (09/12/2026)', r);
const rt = r.j;
ok(code(await admin.post('/admin/routes', body({ abbr: `T-${sfx}`, label: 'khác' }))) === 'ABBR_EXISTS', 'trùng mã tuyến → 409 ABBR_EXISTS');
ok(code(await admin.post('/admin/routes', body({ label: `TUYẾN THỬ ${sfx}`, abbr: null }))) === 'NAME_EXISTS', 'trùng tên tuyến → 409');
ok((await admin.post('/admin/routes', body({ label: 'a', abbr: null, from_station_ids: [] }))).s === 422, 'không có trạm đi → 422');
ok((await admin.post('/admin/routes', body({ label: 'b', abbr: null, to_station_ids: [] }))).s === 422, 'không có trạm đến → 422');
ok((await admin.post('/admin/routes', body({ label: 'c', abbr: null, from_station_ids: [stAg.id] }))).j?.error?.message === 'Trạm đi phải thuộc tỉnh đi của hướng.', 'trạm đi sai tỉnh → 422 đúng câu');
ok((await admin.post('/admin/routes', body({ label: 'd', abbr: null, pickup_station_ids: [stOf(sg.id).id] }))).s === 422, 'trạm nhận ngoài lộ trình → 422');
ok(code(await admin.post('/admin/routes', body({ label: 'e', abbr: null, vehicle_type: 'Loại xe không có' }))) === 'INVALID_VEHICLE_TYPE', 'loại xe không có trong danh mục → 422');
const vt = (await admin.get('/admin/vehicle-types')).j.find((t) => t.scope === 'line' && !t.deleted_at);
ok(!!vt && (await admin.patch(`/admin/routes/${rt.id}`, { vehicle_type: vt.name.toUpperCase() })).j?.vehicle_type === vt.name, 'vehicle_type chuẩn theo danh mục');
ok((await admin.patch(`/admin/routes/${rt.id}`, { active: false })).j?.active === false, 'PATCH route riêng { active }');
ok((await admin.patch(`/admin/routes/${rt.id}`, { abbr: '' })).j?.abbr === null, 'xoá mã tuyến → null');

// đổi tỉnh trạm / lộ trình hướng khi tuyến đang dùng → 409
r = await admin.patch(`/admin/stations/${stn.id}`, { region_id: ct.id });
ok(r.s === 409 && code(r) === 'IN_USE', 'đổi tỉnh trạm đang được tuyến dùng → 409', r);
r = await admin.patch(`/admin/directions/${dir.id}`, { via_region_ids: [ct.id] }); // bỏ Bình Dương nhưng tuyến còn trạm nhận ở Bình Dương
ok(r.s === 409 && code(r) === 'IN_USE', 'đổi lộ trình làm trạm nhận của tuyến ra ngoài lộ trình → 409', r);

// duplicate
r = await admin.post(`/admin/routes/${rt.id}/duplicate`);
ok(r.s === 201 && r.j?.label === `Tuyến thử ${sfx} (Copy)` && r.j.abbr === null && r.j.from_station_ids.length === 2, 'duplicate', r);
const copy = r.j;
r = await admin.post(`/admin/routes/${rt.id}/duplicate`);
ok(r.j?.label === `Tuyến thử ${sfx} (Copy 2)`, 'duplicate lần 2 → (Copy 2)', r);
const copy2 = r.j;
ok((await admin.post(`/admin/routes/${copy2.id}/move`, { delta: -1 })).s === 204, 'move route');

// ---------- IN_USE khi xoá ----------
r = await admin.del(`/admin/stations/${stn.id}`);
ok(r.s === 409 && /đang được \d+ tuyến dùng/.test(r.j?.error?.message), 'xoá trạm đang được tuyến dùng → 409', r);
r = await admin.del(`/admin/directions/${dir.id}`);
ok(r.s === 409 && /đang có 3 tuyến/.test(r.j?.error?.message), 'xoá hướng còn tuyến → 409', r);
r = await admin.del(`/admin/regions/${reg.id}`);
ok(r.s === 409 && /đang có 2 trạm/.test(r.j?.error?.message), 'xoá tỉnh còn trạm → 409', r);
ok((await admin.del(`/admin/regions/${ag.id}`)).s === 409, 'xoá tỉnh seed còn trạm → 409');

// ---------- /stations cho form nhân viên ----------
r = await admin.get('/stations');
ok(r.s === 200 && r.j.every((s) => 'region' in s && 'region_name' in s) && r.j.some((s) => s.region === sg.code), 'GET /stations có region + region_name', r.j?.[0]);
await admin.patch(`/admin/stations/${stn2.id}`, { active: false });
ok(!(await admin.get('/stations')).j.some((s) => s.id === stn2.id), 'GET /stations bỏ trạm đã tắt');

// ---------- dọn dẹp theo thứ tự phụ thuộc ----------
for (const id of [rt.id, copy.id, copy2.id]) ok((await admin.del(`/admin/routes/${id}`)).s === 204, 'xoá tuyến test');
ok((await admin.del(`/admin/directions/${dir.id}`)).s === 204, 'xoá hướng test');
ok((await admin.del(`/admin/stations/${stn.id}`)).s === 204, 'xoá trạm test');
ok(!(await admin.get('/admin/stop-stations')).j.some((s) => s.id === stop.id), 'xoá trạm kéo theo điểm dừng (CASCADE)');
ok((await admin.del(`/admin/stations/${stn2.id}`)).s === 204, 'xoá trạm test 2');
ok((await admin.del(`/admin/regions/${reg.id}`)).s === 204, 'xoá tỉnh test');
ok((await admin.del(`/admin/regions/${reg.id}`)).s === 404, 'xoá lại → 404');
ok((await admin.get('/admin/regions/abc')).s === 404, 'id không hợp lệ → 404');

// ======================= BIÊN / ĐẦU VÀO XẤU / ĐỒNG THỜI / PHÂN QUYỀN =======================
const J = (x) => JSON.stringify(x);
const KEEP = new Set(); // dữ liệu có nhân viên gắn vào (không xoá được) — bỏ qua khi dọn dẹp
const dir1 = byKey(directions, 'code', 'sg-ct-ag');
const mk = async (path, b) => (await admin.post('/admin/' + path, b)).j;
const R = await mk('regions', { name: `Biên ${sfx} A` });
const R2 = await mk('regions', { name: `Biên ${sfx} B` });
const R3 = await mk('regions', { name: `Biên ${sfx} C` });
const SA = await mk('stations', { name: `Biên ${sfx} sa`, region_id: R.id });
const SB = await mk('stations', { name: `Biên ${sfx} sb`, region_id: R2.id });
const SC = await mk('stations', { name: `Biên ${sfx} sc`, region_id: R3.id });
const D = await mk('directions', { label: `Biên ${sfx} D`, from_region_id: R.id, to_region_id: R2.id, via_region_ids: [] });
ok(R?.id && R2?.id && R3?.id && SA?.id && SB?.id && SC?.id && D?.id, 'dựng dữ liệu biên', [R, SA, D]);
const routeBody = (o = {}) => ({ direction_id: D.id, label: `Biên ${sfx} T`, abbr: null, vehicle_type: null, from_station_ids: [SA.id], to_station_ids: [SB.id], pickup_station_ids: [], active: true, ...o });

// ---- chuỗi / tên ----
r = await admin.post('/admin/regions', { name: 'x'.repeat(101) });
ok(r.s === 422 && code(r) === 'VALIDATION_ERROR', 'tên tỉnh 101 ký tự → 422', r);
ok((await admin.post('/admin/regions', { name: 123 })).s === 422, 'tên tỉnh là số → 422');
ok((await admin.post('/admin/regions', {})).s === 422, 'thiếu body → 422');
ok((await admin.post('/admin/regions', { name: 'A', active: 'yes' })).s === 422, 'active không phải boolean → 422');
r = await admin.post('/admin/regions', { name: `  Biên   ${sfx}   D  `, code: 'ZZ', sort_order: 99, id: 1 });
ok(r.s === 201 && r.j.name === `Biên ${sfx} D` && r.j.code !== 'ZZ' && r.j.sort_order !== 99 && r.j.id !== 1, 'gộp khoảng trắng; bỏ code / sort_order / id do client gửi', r.j);
const R4 = r.j;
const xss = `<img src=x onerror=alert(1)> ${sfx}`;
r = await admin.post('/admin/stations', { name: xss, region_id: R.id, address: `'; DROP TABLE stations;-- ${sfx}` });
ok(r.s === 201 && r.j.name === xss && r.j.address.startsWith("'; DROP TABLE"), 'ký tự đặc biệt / SQL được lưu nguyên văn (tham số hoá)', r.j);
const SX = r.j;
ok((await admin.get('/admin/stations')).s === 200, 'bảng stations vẫn còn sau chuỗi SQL');
r = await admin.post('/admin/stations', { name: `Biên ${sfx} 😀 Đường Nguyễn`, region_id: R.id });
ok(r.s === 201 && r.j.name.includes('😀'), 'emoji / tiếng Việt có dấu', r);
const SE = r.j;
ok((await admin.post('/admin/stations', { name: `BIÊN ${sfx} SA`, region_id: R.id })).s === 409, 'trùng tên không phân biệt hoa thường (có dấu)');
ok((await admin.patch(`/admin/stations/${SA.id}`, { name: `Biên ${sfx} sa` })).s === 200, 'sửa giữ nguyên tên của chính nó → 200');
ok((await admin.patch(`/admin/stations/${SA.id}`, { name: `Biên ${sfx} sb` })).s === 409, 'sửa tên trùng trạm khác → 409');
ok((await admin.patch(`/admin/stations/${SA.id}`, { name: '   ' })).s === 422, 'sửa tên thành rỗng → 422');
ok((await admin.patch(`/admin/stations/${SA.id}`, {})).s === 200, 'PATCH {} không đổi gì → 200');
ok((await admin.patch(`/admin/stations/${SA.id}`, { address: '' })).j?.address === null, 'xoá địa chỉ bằng chuỗi rỗng → null');
ok((await admin.post('/admin/stations', { name: 'a', region_id: R.id, hotline_cargo: 'x'.repeat(51) })).s === 422, 'hotline 51 ký tự → 422');

// ---- id sai ----
for (const bad of ['0', '-1', 'abc', '1.5', '99999999999999999999999', '99999999']) {
  ok((await admin.patch(`/admin/stations/${bad}`, { active: true })).s === 404, `PATCH id "${bad}" → 404`);
}
ok((await admin.del('/admin/routes/99999999')).s === 404, 'xoá tuyến không tồn tại → 404');
ok((await admin.post('/admin/regions/99999999/move', { delta: 1 })).s === 404, 'move tỉnh không tồn tại → 404');
ok((await admin.post('/admin/routes/99999999/duplicate')).s === 404, 'nhân bản tuyến không tồn tại → 404');
for (const bad of ['1', 0, 2, null, 1.5]) ok((await admin.post(`/admin/regions/${R.id}/move`, { delta: bad })).s === 422, `move delta ${J(bad)} → 422`);
ok((await admin.post(`/admin/regions/${R.id}/move`, {})).s === 422, 'move thiếu delta → 422');

// ---- số / khoá ngoại ----
for (const v of ['1', 0, -3, 1.5, 2 ** 60, null]) ok((await admin.post('/admin/stations', { name: 'z', region_id: v })).s === 422, `region_id ${J(v)} → 422`);
ok((await admin.post('/admin/stop-stations', { station_id: '3', name: 'z' })).s === 422, 'station_id chuỗi → 422');

// ---- hướng ----
for (const [via, why] of [[[R3.id, R3.id], 'trùng nhau'], [[R.id], 'trùng tỉnh đi'], [[R2.id], 'trùng tỉnh đến']]) {
  ok((await admin.post('/admin/directions', { label: 'x', from_region_id: R.id, to_region_id: R2.id, via_region_ids: via })).s === 422, `tỉnh giữa ${why} → 422`);
}
ok(code(await admin.post('/admin/directions', { label: 'x', from_region_id: R.id, to_region_id: 999999, via_region_ids: [] })) === 'INVALID_REGION', 'tỉnh đến không tồn tại → 422');
ok(code(await admin.post('/admin/directions', { label: 'x', from_region_id: R.id, to_region_id: R2.id, via_region_ids: [999999] })) === 'INVALID_REGION', 'tỉnh giữa không tồn tại → 422');
ok((await admin.post('/admin/directions', { label: 'x', from_region_id: R.id, to_region_id: R2.id })).s === 422, 'thiếu via_region_ids → 422');
ok((await admin.post('/admin/directions', { label: 'x', from_region_id: R.id, to_region_id: R2.id, via_region_ids: Array.from({ length: 51 }, (_, i) => i + 1) })).s === 422, '51 tỉnh giữa → 422');
ok(code(await admin.post('/admin/directions', { label: 'trùng', from_region_id: R.id, to_region_id: R2.id, via_region_ids: [] })) === 'ROUTE_EXISTS', 'trùng lộ trình với hướng biên → 409');
r = await admin.post('/admin/directions', { label: `Biên ${sfx} E`, from_region_id: R.id, to_region_id: R2.id, via_region_ids: [R3.id] });
ok(r.s === 201 && r.j.code.split('-').length === 3, 'hướng A→C→B (khác lộ trình A→B) → 201', r);
const D2 = r.j;
ok(code(await admin.patch(`/admin/directions/${D2.id}`, { via_region_ids: [] })) === 'ROUTE_EXISTS', 'sửa lộ trình thành lộ trình đã có → 409');
ok((await admin.patch(`/admin/directions/${D2.id}`, { to_region_id: R.id })).s === 422, 'sửa tỉnh đến = tỉnh đi → 422');
ok((await admin.patch(`/admin/directions/${D2.id}`, { active: false })).j?.active === false, 'tắt hướng');
ok((await admin.del(`/admin/regions/${R3.id}`)).j?.error?.message?.includes('đang nằm trong 1 hướng') || (await admin.del(`/admin/regions/${R3.id}`)).j?.error?.message?.includes('đang có 1 trạm'), 'xoá tỉnh còn trạm / nằm trong hướng → chặn');
ok((await admin.del(`/admin/directions/${D2.id}`)).s === 204, 'xoá hướng không có tuyến');

// ---- tuyến: mảng trạm ----
ok((await admin.post('/admin/routes', routeBody({ label: 'r1', from_station_ids: undefined }))).s === 422, 'thiếu from_station_ids → 422');
ok((await admin.post('/admin/routes', routeBody({ label: 'r2', from_station_ids: ['a'] }))).s === 422, 'trạm đi không phải số → 422');
ok((await admin.post('/admin/routes', routeBody({ label: 'r3', pickup_station_ids: Array.from({ length: 201 }, (_, i) => i + 1) }))).s === 422, '201 trạm nhận → 422');
ok((await admin.post('/admin/routes', routeBody({ label: 'r4', from_station_ids: [999999] }))).j?.error?.message === 'Trạm không tồn tại.', 'trạm đi không tồn tại → 422');
ok((await admin.post('/admin/routes', routeBody({ label: 'r5', to_station_ids: [SB.id, SB.id] }))).s === 201, 'trạm đến lặp id được gộp thành 1');
ok((await admin.post('/admin/routes', routeBody({ label: 'r6', to_station_ids: [SB.id, SX.id] }))).s === 422, '2 trạm đến → 422');
ok((await admin.post('/admin/routes', routeBody({ label: 'r7', direction_id: 999999 }))).j?.error?.code === 'INVALID_DIRECTION', 'hướng không tồn tại → 422');
ok((await admin.post('/admin/routes', routeBody({ label: 'r8', pickup_station_ids: [SC.id] }))).s === 422, 'trạm nhận ở tỉnh ngoài lộ trình → 422');
r = await admin.post('/admin/routes', routeBody({ label: 'r9', abbr: 'sg lx!! ' }));
ok(r.s === 201 && r.j.abbr === 'SGLX', 'mã tuyến chứa ký tự lạ được chuẩn hoá', r.j);
ok((await admin.post('/admin/routes', routeBody({ label: 'r10', abbr: '!!!' }))).j?.abbr === null, 'mã tuyến toàn ký tự lạ → null (không đụng UNIQUE)');
ok((await admin.post('/admin/routes', routeBody({ label: 'r11', abbr: 'x'.repeat(51) }))).s === 422, 'mã tuyến 51 ký tự → 422');
ok((await admin.post('/admin/routes', routeBody({ label: 'r12', abbr: 'Đà Nẵng' }))).j?.abbr === 'DANANG', 'mã tuyến bỏ dấu tiếng Việt');
r = await admin.post('/admin/routes', routeBody({ label: 'r13', abbr: 'a' }));
const r14 = await admin.post('/admin/routes', routeBody({ label: 'r14', abbr: 'b' }));
ok(code(await admin.patch(`/admin/routes/${r14.j.id}`, { abbr: 'A' })) === 'ABBR_EXISTS', 'sửa mã tuyến trùng (khác hoa thường) → 409');
ok((await admin.patch(`/admin/routes/${r14.j.id}`, { abbr: 'b' })).s === 200, 'sửa giữ mã tuyến của chính nó → 200');
ok((await admin.patch(`/admin/routes/${r14.j.id}`, { label: '' })).s === 422, 'sửa tên tuyến rỗng → 422');
ok((await admin.patch(`/admin/routes/${r14.j.id}`, { from_station_ids: [] })).s === 422, 'sửa bỏ hết trạm đi → 422');
ok((await admin.patch(`/admin/routes/${r14.j.id}`, { direction_id: dir1.id })).s === 422, 'đổi sang hướng khác mà trạm không khớp tỉnh → 422');
ok((await admin.patch(`/admin/routes/${r14.j.id}`, { pickup_station_ids: [SA.id, SB.id] })).j?.pickup_station_ids?.length === 2, 'trạm nhận có thể trùng trạm đi / đến');
{
  const cleared = (await admin.patch(`/admin/routes/${r14.j.id}`, { pickup_station_ids: [] })).j;
  const ends = [...new Set([...cleared.from_station_ids, ...cleared.to_station_ids])].sort((a, b) => a - b);
  ok(JSON.stringify([...cleared.pickup_station_ids].sort((a, b) => a - b)) === JSON.stringify(ends), 'xoá hết trạm nhận thêm → vẫn còn trạm đi / đến (tự là trạm nhận)', cleared);
}

// ---- loại xe của tuyến ----
const shuttle = (await admin.get('/admin/vehicle-types')).j.find((t) => t.scope === 'shuttle' && !t.deleted_at);
if (shuttle) ok(code(await admin.post('/admin/routes', routeBody({ label: 'rs', vehicle_type: shuttle.name }))) === 'INVALID_VEHICLE_TYPE', 'loại xe trung chuyển không dùng cho tuyến → 422');
const lay = (await admin.get('/admin/seat-layouts')).j.find((l) => !l.deleted_at);
const vtNew = (await admin.post('/admin/vehicle-types', { name: `LT ${sfx}`, scope: 'line', is_passenger: true, is_cargo: false, default_layout_id: lay.id })).j;
r = await admin.post('/admin/routes', routeBody({ label: 'rv', vehicle_type: `lt ${sfx}` }));
ok(r.s === 201 && r.j.vehicle_type === `LT ${sfx}`, 'vehicle_type chuẩn hoá theo danh mục', r.j);
ok((await admin.del(`/admin/vehicle-types/${vtNew.id}`)).s === 204, 'xoá mềm loại xe đang được tuyến ghi tên (tên không phải FK)');
ok((await admin.patch(`/admin/routes/${r.j.id}`, { active: false })).s === 200, 'tuyến có loại xe đã xoá vẫn tắt được');
ok((await admin.patch(`/admin/routes/${r.j.id}`, { vehicle_type: `LT ${sfx}` })).s === 200, 'gửi lại đúng loại xe cũ (đã xoá) → bỏ qua kiểm tra');
ok(code(await admin.patch(`/admin/routes/${r.j.id}`, { vehicle_type: `LT ${sfx} khác` })) === 'INVALID_VEHICLE_TYPE', 'đổi sang loại xe không có → 422');
ok((await admin.patch(`/admin/routes/${r.j.id}`, { vehicle_type: '' })).j?.vehicle_type === null, 'xoá loại xe → null');

// ---- nhân viên làm việc ở trạm ----
// Nhân viên + lịch sử trạm không xoá được (không có API xoá) nên trạm này và tỉnh của nó được giữ lại (KEEP), chỉ tắt.
const cashier = (await admin.get('/admin/employee-types')).j.find((t) => t.code === 'cashier').id;
const empBody = (o = {}) => ({ employee_type_id: cashier, full_name: `NV ${sfx}`, phone_number: null, status_code: 'working', station_ids: [], primary_station_id: null, region_keys: [], ...o });
const SD = await mk('stations', { name: `Biên ${sfx} sd`, region_id: R4.id });
KEEP.add(SD.id).add(`r${R4.id}`);
r = await admin.post('/admin/employees', empBody({ full_name: `NV Biên ${sfx}`, station_ids: [SD.id], primary_station_id: SD.id }));
ok(r.s === 201, 'tạo nhân viên gán trạm', r);
const eN = r.j;
r = await admin.del(`/admin/stations/${SD.id}`);
ok(r.s === 409 && /đang có 1 nhân viên làm việc/.test(r.j?.error?.message), 'xoá trạm còn nhân viên → 409', r);
await admin.patch(`/admin/employees/${eN.id}`,{ station_ids: [], primary_station_id: null, reason: 'rời trạm' });
r = await admin.del(`/admin/stations/${SD.id}`);
ok(r.s === 409 && /lịch sử làm việc/.test(r.j?.error?.message), 'trạm đã từng có nhân viên → chặn xoá, gợi ý tắt', r);
await admin.patch(`/admin/stations/${SD.id}`, { active: false });
await admin.patch(`/admin/regions/${R4.id}`, { active: false });

// ---- nhân bản ----
r = await admin.post(`/admin/routes/${r14.j.id}/duplicate`);
const c1 = r.j;
ok(r.s === 201 && c1.abbr === null && c1.label === 'r14 (Copy)', 'nhân bản tuyến có mã → bản sao không có mã', c1);
r = await admin.post(`/admin/routes/${c1.id}/duplicate`);
ok(r.j?.label === 'r14 (Copy) (Copy)', 'nhân bản bản sao', r.j);
ok(!!(await admin.post(`/admin/routes/${r14.j.id}/duplicate`)).j?.label.endsWith('(Copy 2)'), 'nhân bản lần 2 → (Copy 2)');

// ---- đồng thời ----
const burst = await Promise.all(Array.from({ length: 8 }, () => admin.post('/admin/regions', { name: `Đua ${sfx}` })));
const wins = burst.filter((x) => x.s === 201).length;
ok(wins === 1 && burst.filter((x) => x.s === 409).length === 7, '8 yêu cầu tạo cùng tên tỉnh → đúng 1 thành công, 7 trả 409', burst.map((x) => x.s));
const burst2 = await Promise.all(Array.from({ length: 10 }, (_, i) => admin.post('/admin/stations', { name: `Đua ${sfx} s${i}`, region_id: R.id })));
const codes = burst2.map((x) => x.j?.code);
ok(burst2.every((x) => x.s === 201) && new Set(codes).size === 10, '10 trạm tạo song song → 10 mã khác nhau', codes);
const burst3 = await Promise.all(Array.from({ length: 10 }, (_, i) => admin.post('/admin/stop-stations', { station_id: SA.id, name: `Đua ${sfx} d${i}` })));
ok(burst3.every((x) => x.s === 201) && new Set(burst3.map((x) => x.j?.code)).size === 10, '10 điểm dừng song song → 10 mã khác nhau');
const burst4 = await Promise.all(Array.from({ length: 6 }, () => admin.post('/admin/routes', routeBody({ label: `Đua ${sfx} T`, abbr: null }))));
ok(burst4.filter((x) => x.s === 201).length === 1, 'tạo song song cùng tên tuyến → đúng 1 thành công', burst4.map((x) => x.s));
const dupBurst = await Promise.all(Array.from({ length: 5 }, () => admin.post(`/admin/routes/${r14.j.id}/duplicate`)));
ok(dupBurst.every((x) => x.s === 201) && new Set(dupBurst.map((x) => x.j.label)).size === 5, '5 lần nhân bản song song → 5 tên khác nhau', dupBurst.map((x) => x.j?.label));
const mv = await Promise.all(Array.from({ length: 6 }, () => admin.post(`/admin/stations/${SA.id}/move`, { delta: 1 })));
ok(mv.every((x) => x.s === 204), 'move song song không lỗi (khoá tư vấn)');
const ords = (await admin.get('/admin/stations')).j.filter((s) => s.region_id === R.id).map((s) => s.sort_order);
ok(new Set(ords).size === ords.length, 'thứ tự trạm trong tỉnh vẫn không trùng sau move song song', ords);

// ---- audit + nhật ký ----
const got = (await admin.get('/admin/routes')).j.find((x) => x.id === r14.j.id);
ok(got.created_by_name === 'admin' && got.updated_by_name === 'admin' && Date.parse(got.updated_at) >= Date.parse(got.created_at), 'audit created/updated by + thời gian');
const logs = (await admin.get('/admin/activity-logs?entity=route&limit=200')).j;
ok(logs.items.some((l) => l.event_type === 'create' && l.entity === 'route') && logs.items.some((l) => l.summary?.startsWith('Nhân bản tuyến')), 'nhật ký ghi tạo / nhân bản tuyến');
ok((await admin.get('/admin/activity-logs?entity=region&limit=200')).j.items.some((l) => l.event_type === 'delete' || l.event_type === 'create'), 'nhật ký ghi tỉnh');

// ---- phân quyền ----
const asUser = async (name, perms) => {
  const t = (await admin.post('/admin/employee-types', { name: `${name} ${sfx}`, permissions: perms })).j;
  const e = (await admin.post('/admin/employees', empBody({ full_name: `${name} ${sfx}`, employee_type_id: t.id }))).j;
  const u = `${name.slice(0, 3).toLowerCase()}${sfx}`;
  await admin.post('/admin/users', { employee_id: e.id, username: u, password: 'Pass12345' });
  const c = new Client();
  await c.post('/auth/login', { username: u, password: 'Pass12345' });
  await c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
  return c;
};
const st = await asUser('Qtram', ['manage_stations']);
const rt2 = await asUser('Qtuyen', ['manage_routes']);
const none = await asUser('Qkhong', []);
const hr = await asUser('Qnsu', ['manage_hr']);
const RES = ['regions', 'stations', 'stop-stations', 'directions', 'routes'];
for (const p of RES) {
  ok((await st.get('/admin/' + p)).s === 200, `chỉ manage_stations → đọc được ${p}`);
  ok((await rt2.get('/admin/' + p)).s === 200, `chỉ manage_routes → đọc được ${p}`);
  ok((await none.get('/admin/' + p)).s === 403, `không quyền → 403 GET ${p}`);
}
ok((await st.post('/admin/regions', { name: `Q ${sfx}` })).s === 201, 'manage_stations tạo được tỉnh');
ok((await st.post('/admin/stations', { name: `Q ${sfx} s`, region_id: R.id })).s === 201, 'manage_stations tạo được trạm');
ok((await st.post('/admin/stop-stations', { station_id: SA.id, name: `Q ${sfx} d` })).s === 201, 'manage_stations tạo được điểm dừng');
ok((await st.post('/admin/directions', { label: 'q', from_region_id: R.id, to_region_id: R3.id, via_region_ids: [] })).s === 403, 'manage_stations KHÔNG tạo được hướng → 403');
ok((await st.post('/admin/routes', routeBody({ label: 'q' }))).s === 403, 'manage_stations KHÔNG tạo được tuyến → 403');
ok((await st.post(`/admin/routes/${r14.j.id}/duplicate`)).s === 403 && (await st.del(`/admin/routes/${r14.j.id}`)).s === 403 && (await st.post(`/admin/routes/${r14.j.id}/move`, { delta: 1 })).s === 403, 'manage_stations không nhân bản / xoá / move tuyến → 403');
ok((await rt2.post('/admin/regions', { name: `Q2 ${sfx}` })).s === 403, 'manage_routes KHÔNG tạo được tỉnh → 403');
ok((await rt2.post('/admin/stations', { name: `Q2 ${sfx}`, region_id: R.id })).s === 403, 'manage_routes KHÔNG tạo được trạm → 403');
ok((await rt2.patch(`/admin/stations/${SA.id}`, { active: false })).s === 403 && (await rt2.del(`/admin/stations/${SA.id}`)).s === 403, 'manage_routes không sửa / xoá trạm → 403');
r = await rt2.post('/admin/routes', routeBody({ label: `Q2 ${sfx} T` }));
ok(r.s === 201, 'manage_routes tạo được tuyến', r);
ok((await rt2.post('/admin/directions', { label: `Q2 ${sfx}`, from_region_id: R3.id, to_region_id: R.id, via_region_ids: [] })).s === 201, 'manage_routes tạo được hướng');
ok((await none.get('/stations')).s === 403 && (await admin.get('/stations')).s === 200, '/stations: không quyền nhân sự → 403');
ok((await hr.get('/stations')).s === 200 && (await hr.get('/admin/regions')).s === 403, 'manage_hr đọc được /stations nhưng không đọc /admin/regions');
ok((await anon.post('/admin/regions', { name: 'x' })).s === 401 && (await anon.del('/admin/routes/1')).s === 401 && (await anon.get('/stations')).s === 401, 'chưa đăng nhập → 401 cả ghi và /stations');

// ---- dọn: xoá theo thứ tự phụ thuộc (tuyến → hướng → điểm dừng/trạm → tỉnh) ----
const mine = (s) => typeof s === 'string' && (s.includes(String(sfx)) || /^r\d+( \(Copy.*\))?$/.test(s) || s === 'q');
for (const x of (await admin.get('/admin/routes')).j.filter((x) => mine(x.label) || x.direction_id === D.id)) await admin.del(`/admin/routes/${x.id}`);
for (const x of (await admin.get('/admin/directions')).j.filter((x) => mine(x.label))) await admin.del(`/admin/directions/${x.id}`);
for (const x of (await admin.get('/admin/stations')).j.filter((x) => mine(x.name) && !KEEP.has(x.id))) await admin.del(`/admin/stations/${x.id}`);
for (const x of (await admin.get('/admin/regions')).j.filter((x) => mine(x.name) && !KEEP.has('r' + x.id))) await admin.del(`/admin/regions/${x.id}`);
ok(!(await admin.get('/admin/routes')).j.some((x) => mine(x.label)) && !(await admin.get('/admin/stations')).j.some((x) => mine(x.name) && !KEEP.has(x.id)) && !(await admin.get('/admin/regions')).j.some((x) => mine(x.name) && !KEEP.has('r' + x.id)), 'dọn sạch dữ liệu biên (trừ phần có nhân viên)', (await admin.get('/admin/regions')).j.filter((x) => mine(x.name) && !KEEP.has('r' + x.id)).map((x) => x.name));

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
