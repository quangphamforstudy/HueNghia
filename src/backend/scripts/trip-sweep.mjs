// Quét API Phơi xe end-to-end theo hợp đồng ở src/frontend/entities/trip/api/tripApi.ts (dữ liệu theo Plan/ERD_Phoi).
// Cần backend đang chạy + DB đã seed (admin, mạng lưới, thiết lập vận tải). Mật khẩu admin: thử Admin12345 rồi ChangeMe123.
// Chạy: API=http://localhost:8091/api npm run test:trip. Dữ liệu tạo ra dùng hậu tố ngẫu nhiên; phơi test được hủy cuối bài (phơi không xóa được).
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
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

// ---------- đăng nhập ----------
const anon = new Client();
for (const p of ['trips', 'trip-templates', 'cancel-reasons']) ok((await anon.get('/admin/' + p)).s === 401, `401 khi chưa đăng nhập GET /admin/${p}`);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// ---------- dữ liệu tham chiếu (liên kết mạng lưới / vận tải / nhân sự) ----------
const [dirs, routes, stations, types, vehicles, staff] = await Promise.all(
  ['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'vehicle-staff'].map(async (p) => (await admin.get('/admin/' + p)).j),
);
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const onPath = (d) => [d?.from_region_id, ...(d?.via_region_ids ?? []), d?.to_region_id];
const stBad = stations.find((s) => s.active && !onPath(dir).includes(s.region_id)); // ngoài lộ trình của hướng (đi, tỉnh qua, đến)
const isLine = (t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null;
const type = types.find(isLine);
const type2 = types.find((t) => isLine(t) && t.id !== type?.id && t.default_layout_id !== type?.default_layout_id);
const shuttle = types.find((t) => t.scope === 'shuttle' && t.is_active && !t.deleted_at);
const veh = vehicles.find((v) => v.is_active && v.vehicle_type_id === type?.id);
const vehOther = vehicles.find((v) => v.is_active && v.vehicle_type_id !== type?.id);
const driver = staff.find((s) => s.kind === 'driver' && s.is_active);
const helper = staff.find((s) => s.kind === 'helper' && s.is_active);
ok(dir && route && stFrom && stTo && type, 'có đủ dữ liệu mạng lưới / vận tải để quét (chạy npm run db:seed nếu thiếu)', { dir: !!dir, route: !!route, stFrom: !!stFrom, stTo: !!stTo, type: !!type });
if (!(dir && route && stFrom && stTo && type)) { console.log(`\n${pass} đạt, ${fail} lỗi`); process.exit(1); }

const plan = (o = {}) => ({
  direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '07:30', vehicle_type_id: type.id,
  name: `Phơi test ${sfx}`, note: null, pickup_station_ids: [], ...o,
});
const trip = (o = {}) => ({ ...plan(), depart_date: day(5), vehicle_id: null, driver_id: null, helper_id: null, ...o });
const display = (t) => (t.status === 'open' ? (t.vehicle_id == null ? 'unassigned' : 'selling') : t.status);

// ---------- cancel-reasons ----------
r = await admin.get('/admin/cancel-reasons?applies_to=trip');
ok(r.s === 200 && r.j.length >= 4 && r.j.every((x) => x.applies_to === 'trip' && x.is_active && typeof x.id === 'number' && typeof x.label === 'string'), 'cancel-reasons đủ trường hợp đồng', r.j);
ok((await admin.get('/admin/cancel-reasons?applies_to=ticket')).j.length === 0, 'applies_to khác trip → rỗng');
const reasonId = r.j[0].id;

// ---------- tạo phơi ----------
r = await admin.post('/admin/trips', trip());
ok(r.s === 201, 'tạo phơi 201', r);
const t1 = r.j;
ok(t1 && t1.code?.startsWith('PX') && t1.status === 'open' && t1.vehicle_id === null && t1.template_id === null, 'phơi mới: mã PX, open, chưa chỉ định', t1);
ok(t1.depart_time === '07:30:00' && t1.depart_date === day(5) && t1.layout_id === type.default_layout_id, 'giờ / ngày / layout_id đúng', t1);
ok(t1.seat_total > 0 && t1.seat_empty === t1.seat_total, 'sinh sơ đồ ghế theo loại xe (seat_total > 0)', t1);
ok(Array.isArray(t1.pickup_station_ids) && t1.cancelled_at === null && t1.cancel_reason_id === null && t1.departed_at === null, 'trường phụ có giá trị rỗng đúng kiểu', t1);
ok(typeof t1.created_by_name === 'string' && t1.created_by_name !== '', 'có tên người tạo', t1.created_by_name);

r = await admin.get('/admin/trips');
ok(r.s === 200 && r.j.some((x) => x.id === t1.id) && !r.j.some((x) => x.code?.startsWith('PM')), 'danh sách có phơi, không lẫn phơi mẫu');

// ---------- kiểm tra ràng buộc ----------
ok(code(await admin.post('/admin/trips', trip({ depart_time: '25:00' }))) === 'INVALID_TIME', 'giờ sai → 422 INVALID_TIME');
ok(code(await admin.post('/admin/trips', trip({ depart_date: '2026-02-30' }))) === 'INVALID_DATE', 'ngày sai → 422 INVALID_DATE');
ok((await admin.post('/admin/trips', trip({ name: '   ' }))).s === 422, 'tên trống → 422');
ok((await admin.post('/admin/trips', { ...trip(), direction_id: 'x' })).s === 422, 'direction_id không phải số → 422');
ok(code(await admin.post('/admin/trips', trip({ to_station_id: stFrom.id }))) === 'INVALID_STATION', 'trạm đi = trạm đến → 422');
if (stBad) ok(code(await admin.post('/admin/trips', trip({ to_station_id: stBad.id }))) === 'INVALID_STATION', 'trạm đến ngoài tỉnh của hướng → 422');
if (stBad) ok(code(await admin.post('/admin/trips', trip({ pickup_station_ids: [stBad.id] }))) === 'INVALID_STATION', 'trạm nhận thêm ngoài lộ trình của hướng → 422');
ok(code(await admin.post('/admin/trips', trip({ pickup_station_ids: [999999999] }))) === 'INVALID_STATION', 'trạm không tồn tại → 422');
ok(code(await admin.post('/admin/trips', trip({ route_id: 999999999 }))) === 'INVALID_ROUTE', 'tuyến không tồn tại → 422');
const otherRoute = routes.find((x) => x.direction_id !== dir.id);
if (otherRoute) ok(code(await admin.post('/admin/trips', trip({ route_id: otherRoute.id }))) === 'INVALID_ROUTE', 'tuyến thuộc hướng khác → 422');
ok(code(await admin.post('/admin/trips', trip({ direction_id: 999999999 }))) === 'INVALID_DIRECTION', 'hướng không tồn tại → 422');
ok(code(await admin.post('/admin/trips', trip({ vehicle_type_id: 999999999 }))) === 'INVALID_TYPE', 'loại xe không tồn tại → 422');
if (shuttle) ok(code(await admin.post('/admin/trips', trip({ vehicle_type_id: shuttle.id }))) === 'INVALID_TYPE', 'loại xe trung chuyển → 422');
if (vehOther) ok(code(await admin.post('/admin/trips', trip({ vehicle_id: vehOther.id }))) === 'INVALID_VEHICLE', 'xe khác loại xe của phơi → 422');
ok(code(await admin.post('/admin/trips', trip({ vehicle_id: 999999999 }))) === 'INVALID_VEHICLE', 'xe không tồn tại → 422');
if (helper) ok(code(await admin.post('/admin/trips', trip({ driver_id: helper.id }))) === 'INVALID_DRIVER', 'phụ xe gán làm tài xế → 422');
if (driver) ok(code(await admin.post('/admin/trips', trip({ helper_id: driver.id }))) === 'INVALID_HELPER', 'tài xế gán làm phụ xe → 422');
ok((await admin.patch('/admin/trips/abc', trip())).s === 404, 'id không phải số → 404');
ok((await admin.patch('/admin/trips/999999999', trip())).s === 404, 'sửa phơi không tồn tại → 404');

// ---------- sửa ----------
r = await admin.patch(`/admin/trips/${t1.id}`, trip({ name: `Phơi test ${sfx} sửa`, depart_time: '08:15', depart_date: day(6), note: 'ghi chú', pickup_station_ids: [stFrom.id, stTo.id] }));
ok(r.s === 200 && r.j.name.endsWith('sửa') && r.j.depart_time === '08:15:00' && r.j.depart_date === day(6) && r.j.note === 'ghi chú', 'sửa phơi đổi tên / giờ / ngày / ghi chú', r);
ok(r.j.pickup_station_ids.length === 0, 'trạm nhận thêm trùng trạm đi / đến bị bỏ', r.j.pickup_station_ids);
ok(r.j.updated_at !== null, 'sửa ghi updated_at', r.j);
const otherDir = dirs.find((d) => d.id !== dir.id && d.active);
if (otherDir) ok(code(await admin.patch(`/admin/trips/${t1.id}`, trip({ direction_id: otherDir.id }))) !== undefined, 'đổi hướng bị từ chối');

// ---------- đổi hướng: chỉ được CHÈN thêm tỉnh (hướng mới phải chứa hướng cũ; thêm ở đầu cũng được: SG-AG → BD-SG-AG) ----------
{
  const bdDir = dirs.find((d) => d.active && d.id !== dir.id && d.from_region_id !== dir.from_region_id && d.to_region_id === dir.to_region_id && !onPath(dir).every((x) => onPath(d).includes(x)));
  const stBd = bdDir && stations.find((x) => x.active && x.region_id === bdDir.from_region_id);
  if (bdDir && stBd) {
    r = await admin.patch(`/admin/trips/${t1.id}`, trip({ direction_id: bdDir.id, route_id: routes.find((x) => x.direction_id === bdDir.id)?.id ?? route.id, from_station_id: stBd.id, name: `Phơi test ${sfx} sửa` }));
    ok(r.s === 422 && code(r) === 'DIRECTION_LOCKED', 'đổi sang hướng KHÔNG chứa hướng cũ (BD-AG ⊅ SG-AG) → 422 DIRECTION_LOCKED', r);
    const superVia = [dir.from_region_id, ...(dir.via_region_ids ?? [])];
    const have = (await admin.get('/admin/directions')).j.find((d) => d.from_region_id === bdDir.from_region_id && d.to_region_id === dir.to_region_id && JSON.stringify(d.via_region_ids ?? []) === JSON.stringify(superVia));
    const superDir = have ? { s: 201, j: have } : await admin.post('/admin/directions', { label: `BD-SG-AG ${sfx}`, from_region_id: bdDir.from_region_id, to_region_id: dir.to_region_id, via_region_ids: superVia });
    ok(superDir.s === 201, 'có hướng chứa hướng cũ (thêm tỉnh đi ở đầu)', superDir);
    const superRoute = await admin.post('/admin/routes', { direction_id: superDir.j.id, label: `Tuyến BD-SG-AG ${sfx}`, abbr: `bs-${sfx}`, vehicle_type: null, from_station_ids: [stBd.id], to_station_ids: [stTo.id], pickup_station_ids: [stFrom.id], active: true });
    ok(superRoute.s === 201, 'tạo tuyến cho hướng chứa', superRoute);
    const superPlan = (o = {}) => trip({ direction_id: superDir.j.id, route_id: superRoute.j.id, from_station_id: stBd.id, to_station_id: stTo.id, pickup_station_ids: [stFrom.id], depart_date: day(8), ...o });
    // phơi chưa có vé: SG-AG → BD-SG-AG được (tỉnh đi đổi từ SG sang BD)
    const tN = (await admin.post('/admin/trips', trip({ depart_date: day(8), name: `Phơi đổi hướng ${sfx}` }))).j;
    r = await admin.patch(`/admin/trips/${tN.id}`, superPlan({ name: `Phơi đổi hướng ${sfx}` }));
    ok(r.s === 200 && r.j.direction_id === superDir.j.id && r.j.from_station_id === stBd.id, 'phơi chưa có vé: SG-AG → BD-SG-AG (chèn thêm tỉnh đi) → 200', r);
    r = await admin.patch(`/admin/trips/${tN.id}`, trip({ depart_date: day(8), name: `Phơi đổi hướng ${sfx}` }));
    ok(r.s === 422 && code(r) === 'DIRECTION_LOCKED', 'đổi ngược BD-SG-AG → SG-AG (bỏ tỉnh) → 422 DIRECTION_LOCKED', r);
    // phơi ĐÃ CÓ VÉ: không đổi trạm đến; thêm điểm đi mới phải giữ trạm đi cũ làm trạm nhận thêm
    const tV = (await admin.post('/admin/trips', trip({ depart_date: day(9), name: `Phơi đổi hướng vé ${sfx}`, vehicle_id: veh?.id ?? null }))).j;
    const bk = await admin.post('/booking/tickets', { trip_id: tV.id, seat_codes: ['A1'], customer_name: 'K', phone: `09${sfx}77`.slice(0, 10), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null, deposit: null, rebook: false });
    ok(bk.s === 201, 'đặt 1 vé trên phơi để thử đổi hướng', bk);
    r = await admin.patch(`/admin/trips/${tV.id}`, superPlan({ depart_date: day(9), name: `Phơi đổi hướng vé ${sfx}`, pickup_station_ids: [], vehicle_id: veh?.id ?? null }));
    ok(r.s === 409 && code(r) === 'TRIP_HAS_TICKETS', 'phơi có vé: đổi hướng bỏ mất trạm đi cũ (không còn là trạm nhận thêm) → 409 TRIP_HAS_TICKETS', r);
    r = await admin.patch(`/admin/trips/${tV.id}`, superPlan({ depart_date: day(9), name: `Phơi đổi hướng vé ${sfx}`, to_station_id: stFrom.id, vehicle_id: veh?.id ?? null }));
    ok(r.s >= 400 && r.s < 500, 'phơi có vé: đổi trạm đến khi đổi hướng → 4xx', r);
    r = await admin.patch(`/admin/trips/${tV.id}`, superPlan({ depart_date: day(9), name: `Phơi đổi hướng vé ${sfx}`, vehicle_id: veh?.id ?? null }));
    ok(r.s === 200 && r.j.direction_id === superDir.j.id, 'phơi có vé: SG-AG → BD-SG-AG giữ SG làm trạm nhận thêm → 200', r);
    const seatsNow = (await admin.get(`/booking/trips/${tV.id}/seat-map`)).j;
    ok(seatsNow.tickets.length === 1 && seatsNow.tickets[0].status === 'hold', 'vé cũ vẫn còn nguyên sau khi đổi hướng', seatsNow.tickets.length);
  } else console.log('(bỏ qua kiểm đổi hướng: DB không có hướng BD-AG để thử)');
}
if (type2) {
  r = await admin.patch(`/admin/trips/${t1.id}`, trip({ vehicle_type_id: type2.id, depart_date: day(6) }));
  ok(r.s === 200 && r.j.vehicle_type_id === type2.id && r.j.layout_id === type2.default_layout_id, 'đổi loại xe → sinh lại sơ đồ ghế', r);
  await admin.patch(`/admin/trips/${t1.id}`, trip({ depart_date: day(6) }));
}

// ---------- đổi xe / tài xế / phụ xe ----------
r = await admin.patch(`/admin/trips/${t1.id}/crew`, { vehicle_id: veh?.id ?? null, driver_id: driver?.id ?? null, helper_id: helper?.id ?? null });
ok(r.s === 200 && r.j.vehicle_id === (veh?.id ?? null) && r.j.driver_id === (driver?.id ?? null) && r.j.helper_id === (helper?.id ?? null), 'đổi xe / tài xế / phụ xe', r);
if (veh) ok(display(r.j) === 'selling', 'có xe → hiển thị Đang bán (open + vehicle_id)');
// Chỉ định xe KHÁC loại: cho phép khi chưa khởi hành (phơi đổi loại xe, dựng lại sơ đồ ghế); xe không chạy tuyến chở khách thì từ chối.
if (vehOther) {
  const ot = types.find((t) => t.id === vehOther.vehicle_type_id);
  const okType = ot?.scope === 'line' && ot.is_passenger && ot.default_layout_id != null && ot.is_active;
  r = await admin.patch(`/admin/trips/${t1.id}/crew`, { vehicle_id: vehOther.id, driver_id: null, helper_id: null });
  ok(okType ? r.s === 200 && r.j.vehicle_type_id === ot.id : code(r) === 'INVALID_VEHICLE', 'crew: xe khác loại → đổi loại xe của phơi (hoặc 422 nếu không phải xe tuyến chở khách)', r);
  if (okType) await admin.patch(`/admin/trips/${t1.id}/crew`, { vehicle_id: veh?.id ?? null, driver_id: null, helper_id: null }); // trả về loại cũ
}
r = await admin.patch(`/admin/trips/${t1.id}/crew`, { vehicle_id: null, driver_id: null, helper_id: null });
ok(r.s === 200 && r.j.vehicle_id === null, 'bỏ gán xe → Chưa chỉ định');

// ---------- phơi mẫu ----------
const tp = (o = {}) => ({ ...plan({ name: `Mẫu test ${sfx}`, depart_time: '09:00' }), is_active: true, ...o });
r = await admin.post('/admin/trip-templates', tp());
ok(r.s === 201 && r.j.code?.startsWith('PM') && r.j.is_active === true && r.j.depart_time === '09:00:00' && !('status' in r.j), 'tạo phơi mẫu', r);
const m1 = r.j;
r = await admin.get('/admin/trip-templates');
ok(r.s === 200 && r.j.some((x) => x.id === m1.id), 'danh sách phơi mẫu có mẫu vừa tạo');
r = await admin.patch(`/admin/trip-templates/${m1.id}`, tp({ name: `Mẫu test ${sfx} sửa`, depart_time: '10:00' }));
ok(r.s === 200 && r.j.name.endsWith('sửa') && r.j.depart_time === '10:00:00', 'sửa phơi mẫu', r);
ok((await admin.patch(`/admin/trip-templates/${t1.id}`, tp())).s === 404, 'sửa phơi thật qua đường phơi mẫu → 404');
ok((await admin.patch(`/admin/trips/${m1.id}`, trip())).s === 404, 'sửa phơi mẫu qua đường phơi thật → 404');

// ---------- tạo hàng loạt ----------
const from = day(10), to = day(12);
ok(code(await admin.post('/admin/trip-templates/generate', { template_ids: [m1.id], from_date: to, to_date: from })) === 'INVALID_DATE', 'generate: ngày đảo ngược → 422');
ok(code(await admin.post('/admin/trip-templates/generate', { template_ids: [m1.id], from_date: from, to_date: day(410) })) === 'INVALID_DATE', 'generate: quá 366 ngày → 422');
ok(code(await admin.post('/admin/trip-templates/generate', { template_ids: [999999999], from_date: from, to_date: to })) === 'INVALID_TEMPLATE', 'generate: mẫu không tồn tại → 422');
ok(code(await admin.post('/admin/trip-templates/generate', { template_ids: [], from_date: from, to_date: to })) === 'INVALID_TEMPLATE', 'generate: không chọn mẫu → 422');
r = await admin.post('/admin/trip-templates/generate', { template_ids: [m1.id], from_date: from, to_date: to });
ok(r.s === 200 && r.j.created === 3 && r.j.skipped === 0, 'generate 3 ngày → tạo 3 phơi', r);
r = await admin.post('/admin/trip-templates/generate', { template_ids: [m1.id], from_date: from, to_date: day(13) });
ok(r.s === 200 && r.j.created === 1 && r.j.skipped === 3, 'generate lại (rộng hơn 1 ngày) → tạo 1, bỏ qua 3', r);
r = await admin.get('/admin/trips');
const gen = r.j.filter((x) => x.template_id === m1.id);
ok(gen.length === 4 && gen.every((x) => x.status === 'open' && x.vehicle_id === null && x.driver_id === null && x.seat_total > 0 && x.depart_time === '10:00:00'), 'phơi sinh ra: open, chưa chỉ định, có ghế, đúng giờ', gen[0]);
ok(new Set(gen.map((x) => x.depart_date)).size === 4, 'mỗi ngày đúng 1 phơi');

// ---------- lọc theo ngày: GET /admin/trips?from&to ----------
r = await admin.get(`/admin/trips?from=${day(10)}&to=${day(10)}`);
ok(r.s === 200 && r.j.length >= 1 && r.j.every((x) => x.depart_date === day(10)) && r.j.some((x) => x.template_id === m1.id), 'lọc đúng 1 ngày: chỉ phơi ngày đó', r.j?.length);
r = await admin.get(`/admin/trips?from=${day(3000)}&to=${day(3005)}`);
ok(r.s === 200 && r.j.length === 0, 'khoảng ngày chưa có phơi → mảng rỗng', r);
r = await admin.get(`/admin/trips?from=${day(13)}`);
ok(r.s === 200 && r.j.every((x) => x.depart_date >= day(13)) && r.j.some((x) => x.template_id === m1.id && x.depart_date === day(13)), 'chỉ có from → từ ngày đó trở đi', r.j?.length);
r = await admin.get(`/admin/trips?to=${day(-1)}`);
ok(r.s === 200 && r.j.every((x) => x.depart_date <= day(-1)) && !r.j.some((x) => x.template_id === m1.id), 'chỉ có to → không có phơi sau ngày đó', r.j?.length);
ok((await admin.get('/admin/trips')).j.every((x) => x.depart_date >= day(-31) && x.depart_date <= day(91)), 'không truyền gì → mặc định 30 ngày trước đến 90 ngày sau');
ok(code(await admin.get('/admin/trips?from=2026-02-30')) === 'INVALID_DATE', 'from sai định dạng → 422 INVALID_DATE');
ok(code(await admin.get(`/admin/trips?from=${day(5)}&to=${day(1)}`)) === 'INVALID_DATE', 'from > to → 422 INVALID_DATE');
ok(code(await admin.get(`/admin/trips?from=${day(0)}&to=${day(400)}`)) === 'INVALID_DATE', 'quá 366 ngày → 422 INVALID_DATE');

// ---------- xóa phơi mẫu ----------
ok(code(await admin.del(`/admin/trip-templates/${m1.id}`)) === 'IN_USE', 'xóa mẫu đã sinh phơi → 409 IN_USE');
r = await admin.patch(`/admin/trip-templates/${m1.id}`, tp({ name: `Mẫu test ${sfx} sửa`, is_active: false }));
ok(r.s === 200 && r.j.is_active === false, 'tắt phơi mẫu thay vì xóa');
ok(code(await admin.post('/admin/trip-templates/generate', { template_ids: [m1.id], from_date: from, to_date: to })) === 'INVALID_TEMPLATE', 'generate với mẫu đang tắt → 422');
r = await admin.post('/admin/trip-templates', tp({ name: `Mẫu rỗng ${sfx}` }));
ok((await admin.del(`/admin/trip-templates/${r.j.id}`)).s === 204, 'xóa mẫu chưa dùng → 204');
ok((await admin.del(`/admin/trip-templates/${r.j.id}`)).s === 404, 'xóa lại → 404');

// ---------- hủy ----------
ok(code(await admin.post(`/admin/trips/${t1.id}/cancel`, { cancel_reason_id: 999 })) === 'INVALID_REASON', 'hủy: lý do không có → 422');
ok((await admin.post(`/admin/trips/${t1.id}/cancel`, {})).s === 422, 'hủy: thiếu lý do → 422');
r = await admin.post(`/admin/trips/${t1.id}/cancel`, { cancel_reason_id: reasonId, cancel_note: 'khách đổi: lịch' });
ok(r.s === 200 && r.j.status === 'cancelled' && r.j.cancel_reason_id === reasonId && r.j.cancel_note === 'khách đổi: lịch' && r.j.cancelled_at, 'hủy phơi: status cancelled + lý do + ghi chú + giờ', r);
ok(code(await admin.post(`/admin/trips/${t1.id}/cancel`, { cancel_reason_id: reasonId })) === 'TRIP_LOCKED', 'hủy lại → 409 TRIP_LOCKED');
ok(code(await admin.patch(`/admin/trips/${t1.id}`, trip())) === 'TRIP_LOCKED', 'sửa phơi đã hủy → 409 TRIP_LOCKED');
ok(code(await admin.patch(`/admin/trips/${t1.id}/crew`, { vehicle_id: null })) === 'TRIP_LOCKED', 'đổi xe phơi đã hủy → 409 TRIP_LOCKED');
r = await admin.post(`/admin/trips/${gen[0].id}/cancel`, { cancel_reason_id: reasonId });
ok(r.s === 200 && r.j.cancel_note === null, 'hủy không ghi chú → cancel_note null', r);

// ---------- phân quyền ----------
// ha.hr (loại Nhân sự) không có quyền phơi → 403.
const hr = new Client();
r = await hr.post('/auth/login', { username: 'ha.hr', password: 'ChangeMe123' });
if (r.s === 200) {
  ok((await hr.get('/admin/trips')).s === 403, 'tài khoản không có quyền phơi → 403 GET /admin/trips');
  ok((await hr.post('/admin/trips', trip())).s === 403, 'tài khoản không có quyền phơi → 403 POST');
}

// ---------- dọn: hủy các phơi test còn mở ----------
for (const x of gen.slice(1)) await admin.post(`/admin/trips/${x.id}/cancel`, { cancel_reason_id: reasonId, cancel_note: 'dọn dữ liệu test' });

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
