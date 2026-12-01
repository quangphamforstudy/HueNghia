// Quét API Thiết lập vận tải end-to-end theo hợp đồng ở src/frontend/entities/transport/api/transportApi.ts (sau C12: KHÔNG còn màn / API Ghế xe `seat_codes`; mã ghế + tầng nằm trong từng sơ đồ).
// Cần backend đang chạy + DB đã seed (admin). Mật khẩu admin: thử Admin12345 (sau api-sweep) rồi ChangeMe123 (DB mới seed).
// Chạy: npm run test:transport. Dữ liệu tạo ra dùng hậu tố ngẫu nhiên nên chạy lại nhiều lần được.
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
const sfx = Date.now().toString().slice(-6);


// ---------- đăng nhập ----------
const anon = new Client();
for (const p of ['seat-layouts', 'vehicle-types', 'vehicles']) ok((await anon.get('/admin/' + p)).s === 401, `401 khi chưa đăng nhập GET /admin/${p}`);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) {
  r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
  await admin.post('/auth/change-password', { current_password: 'ChangeMe123', new_password: 'Admin12345' });
}
ok((await admin.get('/admin/vehicles')).s === 200, 'admin đăng nhập được và gọi được API vận tải', r);

// ---------- C12: không còn Ghế xe (seat_codes) ----------
ok((await admin.get('/admin/seat-codes')).s === 404, 'GET /admin/seat-codes không còn route (404)');
ok((await admin.post('/admin/seat-codes', { code: 'Z' + sfx, floor: 1 })).s === 404, 'POST /admin/seat-codes không còn route (404)');
ok(!(await admin.get('/admin/permission-catalog')).j.some((p) => p.key === 'manage_vehicle_seats'), 'danh mục quyền không còn manage_vehicle_seats');

// ---------- SEAT LAYOUTS (mã ghế tự do, floor lưu thẳng ở từng ghế) ----------
const seat = (seat_code, floor = 1, o = {}) => ({ seat_code, floor, sort_order: 0, label: null, is_hidden: false, ...o });
const L = (o = {}) => ({ name: `Sơ đồ ${sfx}`, description: 'Mô tả', is_double_deck: false, cols_per_row: 2, driver_seat_label: null, is_active: true, seats: [seat(`T${sfx}b`), seat(`T${sfx}d x`)], ...o });
r = await admin.get('/admin/seat-layouts');
ok(r.s === 200 && Array.isArray(r.j), 'GET seat-layouts trả mảng');
r = await admin.post('/admin/seat-layouts', L({ seats: [seat(`T${sfx}b`), seat(`T${sfx}c`, 2)] }));
ok(r.s === 422 && code(r) === 'INVALID_SEATS', 'sơ đồ 1 tầng có ghế tầng 2 → 422 INVALID_SEATS', r.j);
const L1 = L({ seats: [seat(`T${sfx}d x`), seat(`T${sfx}n1`, 1, { label: 'Một' }), seat(`T${sfx}n2`, 1, { is_hidden: true })] });
r = await admin.post('/admin/seat-layouts', L1);
ok(r.s === 201 && r.j?.id, 'tạo sơ đồ 1 tầng 201 (mã ghế tự do, không cần tạo trước)', r);
const lay = (await admin.get('/admin/seat-layouts')).j.find((x) => x.name === L1.name);
ok(lay && lay.is_double_deck === false && lay.cols_per_row === 2 && lay.driver_seat_label === null && lay.deleted_at === null && lay.seats.length === 3, 'sơ đồ đủ trường hợp đồng', lay);
ok(lay.seats.map((s) => s.sort_order).join() === '0,1,2' && lay.seats[0].seat_code === `T${sfx}d x` && lay.seats[1].label === 'Một' && lay.seats[2].is_hidden === true && lay.seats.every((s) => s.floor === 1), 'seats đúng thứ tự + floor lưu ở từng ghế', lay.seats);
r = await admin.post('/admin/seat-layouts', L({ name: `Chuẩn hoá ${sfx}`, seats: [seat(`  N${sfx}   x `)] }));
ok(r.s === 201 && (await admin.get('/admin/seat-layouts')).j.find((x) => x.name === `Chuẩn hoá ${sfx}`).seats[0].seat_code === `N${sfx} x`, 'mã ghế được chuẩn hoá khoảng trắng');
ok(code(await admin.post('/admin/seat-layouts', L1)) === 'NAME_EXISTS', 'trùng tên sơ đồ 409');
ok(code(await admin.post('/admin/seat-layouts', L({ name: L1.name.toUpperCase() }))) === 'NAME_EXISTS', 'trùng tên không phân biệt hoa thường 409');
for (const [m, o] of [['tên rỗng', { name: '  ' }], ['cols_per_row 4', { cols_per_row: 4 }], ['không có ghế', { seats: [] }], ['thiếu seats', { seats: undefined }],
  ['mã ghế rỗng', { seats: [seat('   ')] }], ['mã ghế trùng trong sơ đồ', { seats: [seat('X1'), seat('X1')] }], ['mã ghế trùng sau chuẩn hoá', { seats: [seat('X1'), seat(' X1 ')] }],
  ['tên hiển thị trùng', { seats: [seat('X1', 1, { label: 'Q' }), seat('X2', 1, { label: 'q' })] }],
  ['tầng ghế sai', { seats: [seat('X1', 5)] }], ['tầng 2 trong sơ đồ 1 tầng', { seats: [seat('X1'), seat('X2', 2)] }], ['is_double_deck sai kiểu', { is_double_deck: 'yes' }]])
  ok((await admin.post('/admin/seat-layouts', L({ name: 'Bad ' + sfx, ...o }))).s === 422, `sơ đồ ${m} → 422`);
ok((await admin.post('/admin/seat-layouts', L({ name: 'Tên chỉ ẩn ' + sfx, seats: [seat('Y1'), seat('Y2', 1, { is_hidden: true, label: 'Y1' })] }))).s === 201, 'ô ẩn không tính vào kiểm tra trùng tên hiển thị');
// cùng mã ghế ở HAI sơ đồ khác nhau với tầng khác nhau: được (mỗi sơ đồ tự quyết mã và tầng)
const L2 = L({ name: `Sơ đồ 2T ${sfx}`, is_double_deck: true, cols_per_row: 3, driver_seat_label: 'Lái xe', seats: [seat(`T${sfx}n1`, 2), seat(`T${sfx}c`, 2), seat(`T${sfx}n3`, 2)] });
r = await admin.post('/admin/seat-layouts', L2);
ok(r.s === 201, 'sơ đồ 2 tầng dùng lại mã T..n1 ở TẦNG 2 (sơ đồ 1 tầng giữ T..n1 ở tầng 1) → 201', r);
const lay2 = (await admin.get('/admin/seat-layouts')).j.find((x) => x.name === L2.name);
ok(lay2.cols_per_row === 3 && lay2.driver_seat_label === 'Lái xe' && lay2.seats.every((s) => s.floor === 2), 'sơ đồ 2 tầng đúng', lay2);
ok((await admin.get('/admin/seat-layouts')).j.find((x) => x.id === lay.id).seats.find((s) => s.seat_code === `T${sfx}n1`).floor === 1, 'sơ đồ kia vẫn giữ T..n1 ở tầng 1 (mã không dùng chung giữa các sơ đồ)');
// sửa sơ đồ: thay toàn bộ seats
r = await admin.patch(`/admin/seat-layouts/${lay.id}`, { ...L1, description: null, seats: [seat(`T${sfx}n2`), seat(`T${sfx}n1`)] });
ok(r.s === 200, 'sửa sơ đồ 200', r);
const lay1b = (await admin.get('/admin/seat-layouts')).j.find((x) => x.id === lay.id);
ok(lay1b.seats.map((s) => s.seat_code).join() === `T${sfx}n2,T${sfx}n1` && lay1b.description === null, 'sửa sơ đồ thay toàn bộ ghế', lay1b);
ok((await admin.patch(`/admin/seat-layouts/${lay.id}`, { ...L1, name: L2.name })).s === 409, 'sửa trùng tên sơ đồ khác 409');
ok((await admin.patch(`/admin/seat-layouts/${lay.id}`, { ...L1, is_double_deck: false, seats: [seat(`T${sfx}c`, 2)] })).s === 422, 'sửa: tầng 2 trong sơ đồ 1 tầng 422');
ok((await admin.patch(`/admin/seat-layouts/${lay2.id}`, { is_double_deck: false })).s === 422, 'PATCH một phần: tắt 2 tầng khi còn ghế tầng 2 → 422');
ok((await admin.patch(`/admin/seat-layouts/${lay.id}`, { is_active: false })).s === 200, 'tắt sơ đồ (chỉ is_active)');
const lay1c = (await admin.get('/admin/seat-layouts')).j.find((x) => x.id === lay.id);
ok(lay1c.is_active === false && lay1c.seats.length === 2 && lay1c.name === L1.name, 'tắt sơ đồ giữ nguyên ghế và tên');
ok((await admin.patch('/admin/seat-layouts/999999', { is_active: true })).s === 404, 'sửa sơ đồ không có 404');
ok((await admin.patch('/admin/seat-layouts/abc', { is_active: true })).s === 404, 'id không phải số 404');
ok((await admin.patch(`/admin/seat-layouts/${lay.id}`, { is_active: true })).s === 200, 'bật lại sơ đồ');


// ---------- VEHICLE TYPES ----------
const T = (o = {}) => ({ name: `Loại ${sfx}`, description: null, scope: 'line', is_passenger: true, is_cargo: false, seat_count: null, default_layout_id: lay.id, is_active: true, ...o });
r = await admin.get('/admin/vehicle-types');
ok(r.s === 200 && Array.isArray(r.j), 'GET vehicle-types trả mảng');
r = await admin.post('/admin/vehicle-types', T());
ok(r.s === 201, 'tạo loại xe tuyến có sơ đồ 201', r);
const vt = (await admin.get('/admin/vehicle-types')).j.find((x) => x.name === `Loại ${sfx}`);
ok(vt && vt.scope === 'line' && vt.is_passenger === true && vt.is_cargo === false && vt.seat_count === null && vt.default_layout_id === lay.id && vt.is_active === true && vt.deleted_at === null && vt.description === null, 'loại xe đủ trường hợp đồng', vt);
ok(code(await admin.post('/admin/vehicle-types', T())) === 'NAME_EXISTS', 'trùng tên loại xe 409');
ok(code(await admin.post('/admin/vehicle-types', T({ name: `LOẠI ${sfx}` }))) === 'NAME_EXISTS', 'trùng tên không phân biệt hoa thường 409');
for (const [m, o] of [['tên rỗng', { name: ' ' }], ['không chở gì', { is_passenger: false, is_cargo: false, default_layout_id: null, seat_count: 0 }],
  ['tuyến chở khách thiếu sơ đồ', { default_layout_id: null, seat_count: 20 }], ['scope sai', { scope: 'bus' }],
  ['không chở khách mà có sơ đồ', { is_passenger: false, is_cargo: true }], ['sơ đồ không tồn tại', { default_layout_id: 999999 }],
  ['trung chuyển không sơ đồ thiếu số chỗ', { scope: 'shuttle', default_layout_id: null, seat_count: null }],
  ['trung chuyển số chỗ 0', { scope: 'shuttle', default_layout_id: null, seat_count: 0 }],
  ['trung chuyển số chỗ lẻ', { scope: 'shuttle', default_layout_id: null, seat_count: 2.5 }]])
  ok((await admin.post('/admin/vehicle-types', T({ name: 'Bad ' + sfx, ...o }))).s === 422, `loại xe ${m} → 422`);
r = await admin.post('/admin/vehicle-types', T({ name: `Trung chuyển ${sfx}`, scope: 'shuttle', default_layout_id: null, seat_count: 16 }));
ok(r.s === 201, 'tạo loại xe trung chuyển không sơ đồ 201', r);
const vtS = (await admin.get('/admin/vehicle-types')).j.find((x) => x.name === `Trung chuyển ${sfx}`);
ok(vtS.seat_count === 16 && vtS.default_layout_id === null, 'trung chuyển lưu số chỗ nhập tay', vtS);
r = await admin.post('/admin/vehicle-types', T({ name: `Chở hàng ${sfx}`, is_passenger: false, is_cargo: true, default_layout_id: null, seat_count: 0 }));
ok(r.s === 201, 'tạo loại xe chở hàng 201', r);
ok((await admin.post('/admin/vehicle-types', T({ name: `Shuttle sơ đồ ${sfx}`, scope: 'shuttle', seat_count: null, default_layout_id: lay2.id }))).s === 201, 'trung chuyển có sơ đồ (seat_count null) 201');
ok((await admin.post('/admin/vehicle-types', T({ name: `Hỗn hợp ${sfx}`, is_cargo: true, default_layout_id: lay2.id }))).s === 201, 'chở cả khách lẫn hàng 201');
// chặn xoá sơ đồ đang là mặc định
r = await admin.del(`/admin/seat-layouts/${lay.id}`);
ok(r.s === 409 && code(r) === 'IN_USE' && r.j.error.message.includes(`Loại ${sfx}`) && r.j.error.message.includes('sơ đồ mặc định'), 'xoá sơ đồ đang là mặc định → 409 IN_USE nêu loại xe', r.j);
// sửa loại xe
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, T({ description: 'Mô tả mới', default_layout_id: lay2.id }))).s === 200, 'sửa loại xe (đổi sơ đồ)');
ok((await admin.get('/admin/vehicle-types')).j.find((x) => x.id === vt.id).default_layout_id === lay2.id, 'sửa loại xe có hiệu lực');
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, T({ default_layout_id: lay.id }))).s === 200, 'đổi lại sơ đồ');
ok(code(await admin.patch(`/admin/vehicle-types/${vt.id}`, T({ name: `Trung chuyển ${sfx}` }))) === 'NAME_EXISTS', 'sửa trùng tên 409');
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, { is_active: false })).s === 200, 'tắt loại xe (chỉ is_active)');
ok((await admin.get('/admin/vehicle-types')).j.find((x) => x.id === vt.id).default_layout_id === lay.id, 'tắt loại xe giữ nguyên sơ đồ');
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, { is_active: true })).s === 200, 'bật lại loại xe');
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, { is_passenger: false, is_cargo: false })).s === 422, 'PATCH một phần ra trạng thái sai → 422 (kiểm tra trên bản ghi sau gộp)');
ok((await admin.patch('/admin/vehicle-types/999999', { is_active: true })).s === 404, 'sửa loại xe không có 404');

// ---------- sửa mã ghế của sơ đồ KHÔNG đổi ghế của phơi đã tạo ----------
{
  const [dirs, routes, stations] = await Promise.all(['directions', 'routes', 'stations'].map(async (x) => (await admin.get('/admin/' + x)).j));
  const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
  const route = routes.find((x) => x.direction_id === dir?.id && x.active);
  const from = stations.find((x) => x.active && x.region_id === dir?.from_region_id), to = stations.find((x) => x.active && x.region_id === dir?.to_region_id);
  if (dir && route && from && to) {
    const date = new Date(Date.now() + (200 + Math.floor(Math.random() * 400)) * 86_400_000).toISOString().slice(0, 10);
    r = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: from.id, to_station_id: to.id, depart_time: '07:30', vehicle_type_id: vt.id, name: `Phơi sơ đồ ${sfx}`, note: null, pickup_station_ids: [], depart_date: date, vehicle_id: null, driver_id: null, helper_id: null });
    ok(r.s === 201, 'tạo phơi từ loại xe có sơ đồ 201', r);
    if (r.s === 201) {
      const tripId = r.j.id;
      const codesOf = async () => (await admin.get(`/booking/trips/${tripId}/seat-map`)).j.seats.filter((x) => !x.is_hidden).map((x) => x.seat_code).sort().join();
      const before = await codesOf();
      ok(before === [`T${sfx}n1`, `T${sfx}n2`].sort().join(), 'phơi chép đúng mã ghế của sơ đồ lúc tạo', before);
      ok((await admin.patch(`/admin/seat-layouts/${lay.id}`, { ...L1, seats: [seat(`T${sfx}m1`), seat(`T${sfx}m2`)] })).s === 200, 'đổi toàn bộ mã ghế của sơ đồ');
      ok((await codesOf()) === before, 'sửa mã ghế của sơ đồ KHÔNG đổi ghế của phơi đã tạo');
      const reason = (await admin.get('/admin/cancel-reasons?applies_to=trip')).j[0];
      await admin.post(`/admin/trips/${tripId}/cancel`, { cancel_reason_id: reason.id, cancel_note: 'dọn sweep vận tải' });
    }
  } else ok(false, 'thiếu dữ liệu mạng lưới để tạo phơi thử', { dir: !!dir, route: !!route, from: !!from, to: !!to });
}

// ---------- VEHICLES ----------
// ERD v3.1: không còn employees.kind; tài xế = loại nhân viên có requires_license, phụ xe = loại mã 'helper' (xem VehiclesService.staff).
const typeId = async (c) => (await admin.get('/admin/employee-types')).j.find((t) => t.code === c).id;
const emp = async (typeCode, o = {}) => (await admin.post('/admin/employees', { employee_type_id: await typeId(typeCode), full_name: 'NV ' + sfx, phone_number: null, status_code: 'working', station_ids: [], primary_station_id: null, region_keys: [], ...o })).j;
const drv = await emp('driver', { license: 'D', license_expiry: '2030-01-01' });
const hlp = await emp('helper');
const stf = await emp('ticket');
ok(drv?.id && hlp?.id && stf?.id, 'tạo được nhân viên tài xế / phụ xe / văn phòng', [drv, hlp, stf]);
const V = (o = {}) => ({ plate: `51B${sfx}`, vehicle_type_id: vt.id, is_active: true, note: null, default_driver_id: null, default_helper_id: null, ...o });
r = await admin.get('/admin/vehicles');
ok(r.s === 200 && Array.isArray(r.j), 'GET vehicles trả mảng');
r = await admin.post('/admin/vehicles', V({ plate: ` 51b ${sfx} `, default_driver_id: drv.id, default_helper_id: hlp.id, note: 'Ghi chú' }));
ok(r.s === 201 && r.j.id && r.j.plate === `51B${sfx}` && r.j.vehicle_type_id === vt.id && r.j.default_driver_id === drv.id && r.j.default_helper_id === hlp.id && r.j.note === 'Ghi chú' && r.j.is_active === true, 'tạo xe: trả về bản ghi, biển số chuẩn hoá', r);
const veh = r.j;
ok(!('seat_count' in veh) && !('layout_id' in veh), 'xe không có cột số ghế / sơ đồ riêng');
ok(code(await admin.post('/admin/vehicles', V({ plate: `51b${sfx}` }))) === 'PLATE_EXISTS', 'trùng biển số (sau chuẩn hoá) 409');
for (const [m, o] of [['biển số rỗng', { plate: '  ' }], ['thiếu loại xe', { vehicle_type_id: null }], ['loại xe không có', { vehicle_type_id: 999999 }],
  ['tài xế là nhân viên văn phòng', { default_driver_id: stf.id }], ['tài xế là phụ xe', { default_driver_id: hlp.id }], ['phụ xe là tài xế', { default_helper_id: drv.id }],
  ['tài xế không tồn tại', { default_driver_id: 999999 }], ['biển số quá dài', { plate: 'A'.repeat(31) }], ['phụ xe cho xe trung chuyển', { vehicle_type_id: vtS.id, default_helper_id: hlp.id }]])
  ok((await admin.post('/admin/vehicles', V({ plate: 'BAD' + sfx, ...o }))).s === 422, `xe ${m} → 422`);
ok((await admin.post('/admin/vehicles', V({ plate: `99T${sfx}`, vehicle_type_id: vtS.id, default_driver_id: drv.id }))).s === 201, 'xe trung chuyển có tài xế, không phụ xe 201');
ok((await admin.patch(`/admin/vehicles/${veh.id}`, V({ plate: `51B${sfx}`, note: 'Sửa', default_driver_id: drv.id, default_helper_id: null }))).s === 200, 'sửa xe');
const v2 = (await admin.get('/admin/vehicles')).j.find((x) => x.id === veh.id);
ok(v2.note === 'Sửa' && v2.default_helper_id === null && v2.default_driver_id === drv.id, 'sửa xe có hiệu lực', v2);
ok(code(await admin.patch(`/admin/vehicles/${veh.id}`, V({ plate: `99T${sfx}` }))) === 'PLATE_EXISTS', 'sửa trùng biển số 409');
ok((await admin.patch(`/admin/vehicles/${veh.id}`, { is_active: false })).s === 200, 'ngừng hoạt động xe (chỉ is_active)');
ok((await admin.get('/admin/vehicles')).j.find((x) => x.id === veh.id).plate === `51B${sfx}`, 'tắt xe giữ nguyên biển số');
ok((await admin.patch('/admin/vehicles/999999', { is_active: true })).s === 404, 'sửa xe không có 404');
// đổi loại xe sang trung chuyển khi còn phụ xe → chặn
await admin.patch(`/admin/vehicles/${veh.id}`, { default_helper_id: hlp.id });
ok((await admin.patch(`/admin/vehicles/${veh.id}`, { vehicle_type_id: vtS.id })).s === 422, 'đổi sang loại trung chuyển khi còn phụ xe → 422');
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, T({ scope: 'shuttle', seat_count: null }))).s === 409, 'đổi loại xe sang trung chuyển khi có xe đang gắn phụ xe → 409');

// ---------- XOÁ: chặn cứng ----------
r = await admin.del(`/admin/vehicle-types/${vt.id}`);
ok(r.s === 409 && code(r) === 'IN_USE' && r.j.error.message.includes(`51B${sfx}`) && r.j.error.message.includes('xe thuộc loại này'), 'xoá loại xe còn xe → 409 IN_USE nêu biển số', r.j);
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, { ...T(), is_deleted: true })).s === 409, 'sửa + is_deleted=true khi còn xe → 409 và KHÔNG đổi gì (nguyên tử)');
ok((await admin.get('/admin/vehicle-types')).j.find((x) => x.id === vt.id).deleted_at === null, 'sau 409 loại xe vẫn chưa xoá');
// xoá xe thật
r = await admin.del(`/admin/vehicles/${veh.id}`);
ok(r.s === 204, 'xoá xe 204', r);
ok(!(await admin.get('/admin/vehicles')).j.some((x) => x.id === veh.id), 'xoá xe là xoá thật');
ok((await admin.del(`/admin/vehicles/${veh.id}`)).s === 404, 'xoá xe đã xoá 404');
// xoá mềm loại xe
const gone = (await admin.get('/admin/vehicles')).j.find((x) => x.plate === `99T${sfx}`);
await admin.del(`/admin/vehicles/${gone.id}`);
r = await admin.patch(`/admin/vehicle-types/${vt.id}`, { ...T({ name: `Loại ${sfx}`, description: 'Đã xoá' }), is_deleted: true });
ok(r.s === 200, 'sửa + xoá mềm trong một yêu cầu', r);
const vt3 = (await admin.get('/admin/vehicle-types')).j.find((x) => x.id === vt.id);
ok(vt3.deleted_at !== null && vt3.description === 'Đã xoá', 'loại xe đã xoá mềm và đã lưu sửa đổi cùng lúc', vt3);
// sơ đồ giờ không còn bị loại xe này giữ → xoá được
ok((await admin.del(`/admin/seat-layouts/${lay.id}`)).s === 204, 'sơ đồ chỉ còn loại xe ĐÃ XOÁ giữ → xoá được');
ok((await admin.get('/admin/seat-layouts')).j.find((x) => x.id === lay.id).deleted_at !== null, 'sơ đồ đã xoá mềm');
ok(code(await admin.post('/admin/seat-layouts', L({ name: L1.name, seats: [seat('W1')] }))) !== 'NAME_EXISTS', 'tên sơ đồ đã xoá mềm được dùng lại');
// khôi phục
r = await admin.post(`/admin/seat-layouts/${lay.id}/restore`);
ok(r.s === 409 && code(r) === 'NAME_EXISTS', 'khôi phục sơ đồ bị chặn khi tên đã bị mục khác dùng → 409', r);
ok((await admin.post('/admin/seat-layouts/999999/restore')).s === 404, 'khôi phục sơ đồ không có 404');
ok(code(await admin.post(`/admin/vehicle-types/${vt.id}/restore`)) === 'LAYOUT_DELETED', 'khôi phục loại xe có sơ đồ đã xoá → 409 LAYOUT_DELETED');
ok((await admin.patch(`/admin/vehicle-types/${vt.id}`, { ...T({ default_layout_id: lay2.id }), is_deleted: false })).s === 200, 'sửa + khôi phục trong một yêu cầu (đổi sang sơ đồ còn dùng được)');
ok((await admin.get('/admin/vehicle-types')).j.find((x) => x.id === vt.id).deleted_at === null, 'loại xe đã khôi phục');
await admin.post('/admin/vehicle-types', T({ name: `Chiếm tên ${sfx}`, default_layout_id: lay2.id }));
const vtTaken = (await admin.get('/admin/vehicle-types')).j.find((x) => x.name === `Chiếm tên ${sfx}`);
await admin.patch(`/admin/vehicle-types/${vt.id}`, { ...T({ name: `Loại ${sfx} cũ`, default_layout_id: lay2.id }), is_deleted: true });
await admin.patch(`/admin/vehicle-types/${vtTaken.id}`, T({ name: `Loại ${sfx} cũ`, default_layout_id: lay2.id }));
ok(code(await admin.post(`/admin/vehicle-types/${vt.id}/restore`)) === 'NAME_EXISTS', 'khôi phục loại xe bị chặn khi tên đã bị mục khác dùng → 409 NAME_EXISTS');
ok((await admin.post(`/admin/seat-layouts/${lay2.id}/restore`)).s !== 500, 'khôi phục sơ đồ chưa xoá không lỗi 500');
// sơ đồ đã xoá mềm + khôi phục
const L3 = await admin.post('/admin/seat-layouts', L({ name: 'Tạm ' + sfx, seats: [seat(`T${sfx}q`)] }));
const lay3 = (await admin.get('/admin/seat-layouts')).j.find((x) => x.name === 'Tạm ' + sfx);
ok(L3.s === 201 && (await admin.del(`/admin/seat-layouts/${lay3.id}`)).s === 204, 'xoá mềm sơ đồ không còn loại xe giữ');
ok((await admin.post(`/admin/seat-layouts/${lay3.id}/restore`)).s === 200, 'khôi phục sơ đồ đã xoá mềm');
const lay3b = (await admin.get('/admin/seat-layouts')).j.find((x) => x.id === lay3.id);
ok(lay3b.deleted_at === null && lay3b.seats.map((s) => s.seat_code).join() === `T${sfx}q` && lay3b.seats[0].floor === 1, 'khôi phục sơ đồ giữ nguyên ghế + tầng');


// ---------- PHÂN QUYỀN ----------
const role = (await admin.post('/admin/employee-types', { name: 'Chỉ xe ' + sfx, permissions: ['manage_vehicles'] })).j;
const empU = await emp('ticket', { full_name: 'Quyền xe ' + sfx, employee_type_id: role.id });
const uname = 'qx' + sfx;
r = await admin.post('/admin/users', { employee_id: empU.id, username: uname, password: 'Pass12345' });
ok(r.s === 201, 'tạo user chỉ có quyền manage_vehicles', r);
const lim = new Client();
await lim.post('/auth/login', { username: uname, password: 'Pass12345' });
await lim.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
ok((await lim.get('/admin/vehicles')).s === 200 && (await lim.get('/admin/vehicle-types')).s === 200 && (await lim.get('/admin/seat-layouts')).s === 200, 'có một quyền màn → đọc được 3 danh sách (màn Quản lý xe cần dữ liệu liên quan)');
ok((await lim.post('/admin/vehicles', V({ plate: `LIM${sfx}`, vehicle_type_id: vtS.id }))).s === 201, 'manage_vehicles → tạo được xe');
ok((await lim.post('/admin/vehicle-types', T({ name: 'X' + sfx }))).s === 403, 'thiếu manage_vehicle_types → 403 tạo loại xe');
ok((await lim.post('/admin/seat-layouts', L({ name: 'X' + sfx }))).s === 403, 'thiếu manage_seat_layouts → 403 tạo sơ đồ');
ok((await lim.patch(`/admin/seat-layouts/${lay2.id}`, { is_active: true })).s === 403, 'thiếu quyền → 403 sửa sơ đồ');
ok((await lim.del(`/admin/seat-layouts/${lay2.id}`)).s === 403, 'thiếu quyền → 403 xoá sơ đồ');
ok((await lim.post(`/admin/seat-layouts/${lay2.id}/restore`)).s === 403, 'thiếu quyền → 403 khôi phục sơ đồ');
const noPerm = (await admin.post('/admin/employee-types', { name: 'Không quyền ' + sfx, permissions: ['view_activity_logs'] })).j;
const empN = await emp('ticket', { full_name: 'Không quyền ' + sfx, employee_type_id: noPerm.id });
await admin.post('/admin/users', { employee_id: empN.id, username: 'nq' + sfx, password: 'Pass12345' });
const np = new Client();
await np.post('/auth/login', { username: 'nq' + sfx, password: 'Pass12345' });
await np.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
for (const p of ['seat-layouts', 'vehicle-types', 'vehicles']) ok((await np.get('/admin/' + p)).s === 403, `không có quyền vận tải → 403 GET /admin/${p}`);

r = await admin.get('/admin/vehicle-staff');
ok(r.s === 200 && r.j.length >= 2 && r.j.every((e) => ['driver', 'helper'].includes(e.kind) && e.employee_code && e.full_name && typeof e.is_active === 'boolean'), 'vehicle-staff chỉ trả tài xế / phụ xe', r.j?.slice?.(0, 2));
ok(r.j.some((e) => e.id === drv.id && e.kind === 'driver') && r.j.some((e) => e.id === hlp.id && e.kind === 'helper') && !r.j.some((e) => e.id === stf.id), 'có tài xế + phụ xe, KHÔNG có nhân viên văn phòng');
ok((await lim.get('/admin/vehicle-staff')).s === 200, 'chỉ có manage_vehicles vẫn đọc được vehicle-staff (không cần quyền xem nhân viên)');
ok((await np.get('/admin/vehicle-staff')).s === 403, 'không có quyền vận tải → 403 vehicle-staff');
ok((await anon.get('/admin/vehicle-staff')).s === 401, '401 vehicle-staff khi chưa đăng nhập');

// ---------- NHẬT KÝ ----------
r = await admin.get('/admin/activity-logs?category=admin&limit=200');
const ents = new Set(r.j.items.map((x) => x.entity));
ok(['seat_layout', 'vehicle_type', 'vehicle'].every((e) => ents.has(e)), 'nhật ký admin ghi đủ 3 loại đối tượng vận tải', [...ents]);

// ---------- TRÙNG TÊN: "_" và "%" là ký tự thường, không phải ký tự đại diện ----------
const sp = (await admin.post('/admin/seat-layouts', L({ name: `Sơ đồ ${sfx} x y`, seats: [seat(`W${sfx}a`)] }))).j;
const us = await admin.post('/admin/seat-layouts', L({ name: `Sơ đồ ${sfx} x_y`, seats: [seat(`W${sfx}b`)] }));
ok(us.s === 201, 'sơ đồ "x_y" KHÔNG bị coi là trùng "x y" (dấu _ không phải ký tự đại diện)', us.j);
const pc = await admin.post('/admin/seat-layouts', L({ name: `Sơ đồ ${sfx} 100%`, seats: [seat(`W${sfx}c`)] }));
ok(pc.s === 201 && (await admin.post('/admin/seat-layouts', L({ name: `Sơ đồ ${sfx} 1%`, seats: [seat(`W${sfx}d`)] }))).s === 201, 'tên có "%" không bị coi là trùng tên khác');
ok(code(await admin.post('/admin/seat-layouts', L({ name: `SƠ ĐỒ ${sfx} X_Y`, seats: [seat(`W${sfx}e`)] }))) === 'NAME_EXISTS', 'trùng tên thật (khác hoa thường) vẫn → 409');
ok((await admin.patch(`/admin/seat-layouts/${us.j.id}`, { name: `Sơ đồ ${sfx} x_y` })).s === 200, 'sửa giữ nguyên tên của chính nó → 200');
const tu = await admin.post('/admin/vehicle-types', T({ name: `Loại ${sfx} a_b`, default_layout_id: sp.id }));
ok(tu.s === 201 && (await admin.post('/admin/vehicle-types', T({ name: `Loại ${sfx} a b`, default_layout_id: sp.id }))).s === 201, 'loại xe "a_b" và "a b" là hai tên khác nhau');
ok(code(await admin.post('/admin/vehicle-types', T({ name: `LOẠI ${sfx} A_B`, default_layout_id: sp.id }))) === 'NAME_EXISTS', 'loại xe trùng tên thật (khác hoa thường) → 409');
ok((await admin.del(`/admin/seat-layouts/${us.j.id}`)).s === 204 && (await admin.post(`/admin/seat-layouts/${us.j.id}/restore`)).s === 200, 'xoá mềm rồi khôi phục sơ đồ có "_" trong tên');
ok(code(await admin.post(`/admin/seat-layouts/${sp.id}/restore`)) !== 'NAME_EXISTS', 'khôi phục sơ đồ chưa xoá không báo trùng');

console.log(`\nKẾT QUẢ: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
