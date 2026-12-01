// Quét API Trung chuyển end-to-end theo hợp đồng ở src/frontend/entities/transship/api/transshipApi.ts (dữ liệu theo Plan/ERD_Trungchuyen) VÀ chỗ nối với module Đặt vé
// (bán / hủy / chuyển vé kéo theo chặng trung chuyển). Cần backend đang chạy + DB đã seed. Mật khẩu admin: thử Admin12345 rồi ChangeMe123.
// Chạy trên DB TEST nhân bản (xem README): API=http://localhost:8091/api npm run test:transship. Mỗi lần chạy tạo 2 phơi ở ngày xa, loại + nhân viên + tài khoản thử; không dọn.
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : '')); };

class Client {
  jar = new Map(); // cả cookie phiên lẫn cookie thiết bị (quy tắc một thiết bị / tài khoản)
  get cookie() { return [...this.jar.values()].join('; '); }
  async call(method, path, body) {
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) { const kv = c.split(';')[0]; this.jar.set(kv.split('=')[0], kv); }
    const text = await res.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
  put = (p, b) => this.call('PUT', p, b);
  del = (p) => this.call('DELETE', p);
}
const code = (r) => r.j?.error?.code;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);
const phone = (n) => `09${sfx}${n}`.slice(0, 10);

// ---------- đăng nhập ----------
const anon = new Client();
for (const p of ['rows', 'print-banner', 'notices', 'options']) ok((await anon.get('/transship/' + p)).s === 401, `401 khi chưa đăng nhập GET /transship/${p}`);
ok((await anon.post('/transship/pickups', {})).s === 401, '401 khi chưa đăng nhập POST /transship/pickups');

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// ---------- dữ liệu tham chiếu ----------
const [dirs, routes, stations, vtypes, vehicles, etypes] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employee-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const stOther = stations.find((s) => s.active && s.id !== stFrom?.id && s.id !== stTo?.id);
const type = vtypes.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const shuttleVeh = vehicles.find((v) => v.is_active && vtypes.find((t) => t.id === v.vehicle_type_id)?.scope === 'shuttle');
const driverType = etypes.find((t) => t.code === 'shuttle_driver');
if (!(dir && route && stFrom && stTo && stOther && type && shuttleVeh && driverType)) { console.log('thiếu dữ liệu tham chiếu'); process.exit(1); }

// Bán vé cần phơi đã có xe (NO_VEHICLE): gán một xe cùng loại cho phơi test.
const lineVeh = ((await admin.get('/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === type.id);
if (!lineVeh) { console.log('thiếu xe cùng loại với loại xe test'); process.exit(1); }
const mkTrip = async (n, time) => {
  const x = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: time, vehicle_type_id: type.id, name: `Phơi trung chuyển ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: day(40 + Math.floor(Math.random() * 300)), vehicle_id: lineVeh.id, driver_id: null, helper_id: null });
  ok(x.s === 201, `tạo phơi test ${n}`, x);
  return x.j;
};
const T1 = await mkTrip(1, '06:00');
const T2 = await mkTrip(2, '00:30'); // 00:30 → chặng đón lùi 1 ngày (TC-13)
const map = async (t) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j;
const freeSeats = async (t, n) => (await map(t)).seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, n).map((s) => s.seat_code);

// ---------- tài xế trung chuyển + nhân viên thử ----------
const emp = (o) => ({ employee_type_id: driverType.id, full_name: `Tài xế TC ${sfx}`, phone_number: '0909111222', email: null, address: null, license: 'D', license_expiry: '2030-01-01', hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [stFrom.id], primary_station_id: stFrom.id, region_keys: [], reason: null, ...o });
r = await admin.post('/admin/employees', emp({}));
ok(r.s === 201, 'tạo tài xế trung chuyển', r);
const D1 = r.j;
const D2 = (await admin.post('/admin/employees', emp({ full_name: `Tài xế TC ${sfx} B` }))).j;

r = await admin.get('/transship/options');
ok(r.s === 200 && r.j.drivers.some((d) => d.id === D1.id && d.name === D1.full_name) && r.j.vehicles.some((v) => v.id === shuttleVeh.id && v.plate === shuttleVeh.plate) && r.j.stations.some((s) => s.id === stFrom.id) && Array.isArray(r.j.driver_vehicles), 'GET /transship/options: tài xế, xe scope shuttle, trạm, driver_vehicles', r.j);
ok(!r.j.stations.some((s) => s.name === 'Admin') && r.j.vehicles.every((v) => v.vehicle_type_name), 'options không có trạm hệ thống "Admin", xe có tên loại');

// ---------- nhập khách Rước liền ----------
const pk = (o = {}) => ({ customer_name: `Khách RL ${sfx}`, phone: phone(1), phone_extra: [], ticket_count: 1, pickup_date: day(0), from_station_id: stFrom.id, pickup_address: '12 Lê Lợi, Q1', to_station_id: stTo.id, dropoff_address: null, note: null, ...o });
ok(code(await admin.post('/transship/pickups', pk({ from_station_id: null }))) === 'VALIDATION_ERROR', 'thiếu trạm đi → 422');
ok(code(await admin.post('/transship/pickups', pk({ pickup_address: '  ' }))) === 'VALIDATION_ERROR', 'thiếu địa chỉ đón → 422 (TC-12)');
ok(code(await admin.post('/transship/pickups', pk({ to_station_id: stFrom.id }))) === 'VALIDATION_ERROR', 'trạm đến = trạm đi → 422');
ok(code(await admin.post('/transship/pickups', pk({ phone: '123' }))) === 'VALIDATION_ERROR', 'SĐT sai → 422');
ok((await admin.post('/transship/pickups', pk({ ticket_count: 0 }))).s === 422, 'ticket_count 0 → 422');
r = await admin.post('/transship/pickups', pk({ ticket_count: 2, phone_extra: ['0909 000 111'], note: 'Đi 2 người' }));
ok(r.s === 201 && r.j.pickup_request_id > 0, 'POST /transship/pickups', r);
const P1 = r.j.pickup_request_id;
const rows = async (q = '?date=all') => (await admin.get('/transship/rows' + q)).j;
const rowOf = async (key, q = '?date=all') => (await rows(q)).find((x) => x.key === key);
let row = await rowOf(`P:${P1}`);
ok(row && row.ticket_id === null && row.guest_count === 2 && row.phone_extra[0] === '0909000111' && row.pickup.status === 'waiting' && row.pickup.driver_id === null && row.pickup_day === day(0) && row.dropoff_day === '' && row.from_place === stFrom.name, 'rows: khách chờ (waiting, SĐT phụ chuẩn hoá, pickup_day = pickup_date)', row);
ok((await rows(`?date=${day(0)}`)).some((x) => x.key === `P:${P1}`) && !(await rows(`?date=${day(3)}`)).some((x) => x.key === `P:${P1}`), 'rows?date= lọc theo ngày rước');
ok((await admin.get('/transship/rows?date=abc')).s === 200, 'date sai định dạng bị bỏ qua (không 500)');

// ---------- gán tài xế (trạng thái tự cập nhật) ----------
const tgt = (pid, leg = 'pickup') => ({ ticket_id: null, pickup_request_id: pid, leg });
ok((await admin.post('/transship/legs/update', { items: [tgt(P1)], driver_id: null, vehicle_id: null, clear_driver: false })).s === 422, 'không chọn gì → 422');
ok((await admin.post('/transship/legs/update', { items: [tgt(P1)], driver_id: 999999, vehicle_id: null, clear_driver: false })).s === 422, 'tài xế không tồn tại → 422');
ok((await admin.post('/transship/legs/update', { items: [tgt(P1, 'dropoff')], driver_id: D1.id, vehicle_id: null, clear_driver: false })).s === 422, 'khách chờ chưa có chặng trả → 422');
r = await admin.post('/transship/legs/update', { items: [tgt(P1)], driver_id: D1.id, vehicle_id: shuttleVeh.id, clear_driver: false });
ok(r.s === 200, 'gán tài xế + xe cho khách chờ', r);
row = await rowOf(`P:${P1}`);
ok(row.pickup.status === 'enroute' && row.pickup.driver_id === D1.id && row.pickup.driver_name === D1.full_name && row.pickup.vehicle_id === shuttleVeh.id && row.pickup.plate === shuttleVeh.plate && row.pickup.started_at && !row.pickup.completed_at && row.pickup.ticket_printed_at === null, 'chặng đón: có tài xế, vé chưa bán → enroute + started_at, CHƯA in vé nên ticket_printed_at = null (C8)', row?.pickup);
// C8: giờ "In lúc" chỉ do POST /transship/legs/print-tickets ghi; gán / đổi tài xế không đụng tới; in lại thì ghi đè.
ok((await admin.post('/transship/legs/print-tickets', { items: [{ ticket_id: null, pickup_request_id: P1, leg: 'dropoff' }] })).s === 422, 'print-tickets: chặng trả → 422 (chỉ chặng đón)');
ok((await admin.post('/transship/legs/print-tickets', { items: [] })).s === 422, 'print-tickets: danh sách rỗng → 422');
r = await admin.post('/transship/legs/print-tickets', { items: [{ ticket_id: null, pickup_request_id: P1, leg: 'pickup' }] });
ok(r.s === 200, 'print-tickets chặng đón → 200', r);
const printed1 = (await rowOf(`P:${P1}`)).pickup.ticket_printed_at;
ok(!!printed1, 'print-tickets ghi ticket_printed_at', printed1);
await admin.post('/transship/legs/update', { items: [tgt(P1)], driver_id: null, vehicle_id: shuttleVeh.id, clear_driver: false });
ok((await rowOf(`P:${P1}`)).pickup.ticket_printed_at === printed1, 'chỉ đổi xe → không ghi lại ticket_printed_at (TC-24)');
await admin.post('/transship/legs/update', { items: [tgt(P1)], driver_id: D2.id, vehicle_id: null, clear_driver: false });
row = await rowOf(`P:${P1}`);
ok(row.pickup.driver_id === D2.id && row.pickup.ticket_printed_at === printed1 && row.pickup.started_at, 'đổi sang tài xế khác → KHÔNG đổi ticket_printed_at (C8), vẫn enroute');
await new Promise((res) => setTimeout(res, 1100));
await admin.post('/transship/legs/print-tickets', { items: [{ ticket_id: null, pickup_request_id: P1, leg: 'pickup' }] });
ok((await rowOf(`P:${P1}`)).pickup.ticket_printed_at !== printed1, 'in lại → ticket_printed_at ghi đè giờ mới');
r = await admin.post('/transship/legs/update', { items: [tgt(P1)], driver_id: null, vehicle_id: null, clear_driver: true });
row = await rowOf(`P:${P1}`);
ok(r.s === 200 && row.pickup.status === 'waiting' && row.pickup.driver_id === null && row.pickup.vehicle_id === null && !row.pickup.started_at, 'bỏ tài xế → waiting, xóa xe + started_at');
await admin.post('/transship/legs/update', { items: [tgt(P1)], driver_id: D1.id, vehicle_id: shuttleVeh.id, clear_driver: false });

// ---------- ghi chú ----------
ok((await admin.patch('/transship/legs/driver-note', { ...tgt(P1), driver_note: 'Không đón được: thuê bao' })).s === 200, 'PATCH driver-note');
ok((await admin.patch('/transship/legs/office-note', { ...tgt(P1), office_note: 'Khách hẹn trước 9h' })).s === 200, 'PATCH office-note');
row = await rowOf(`P:${P1}`);
ok(row.pickup.driver_note === 'Không đón được: thuê bao' && row.pickup.office_note === 'Khách hẹn trước 9h' && row.pickup.driver_note_edit?.at && row.pickup.office_note_edit?.by === 'admin', 'rows: note + giờ + người sửa gần nhất (v_note_last_edit)', row.pickup);
ok(!(await admin.get('/transship/notices')).j.some((n) => n.note_snapshot === 'Khách hẹn trước 9h'), 'admin (có transship_assign) ghi office_note → KHÔNG sinh thông báo (TC-20 dạng 2)');

// ---------- chỉ định xe = bán vé ----------
const asg = (o = {}) => ({ trip_id: T1.id, seat_codes: [], unit_price: 280000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', expect_ticket_id: null, ...o });
const s1 = await freeSeats(T1, 6);
ok(code(await admin.post(`/transship/pickups/${P1}/assign`, asg({ seat_codes: [s1[0]], expect_ticket_id: 777 }))) === 'PICKUP_CHANGED', 'expect_ticket_id lệch → 409 PICKUP_CHANGED (TC-14)');
r = await admin.post(`/transship/pickups/${P1}/assign`, asg({ seat_codes: [s1[0]] }));
ok(r.s === 422 && /2 người/.test(r.j?.error?.message ?? ''), 'số ghế ≠ số khách → 422 (TC-15)', r);
ok(code(await admin.post(`/transship/pickups/${P1}/assign`, asg({ seat_codes: [s1[0], s1[1]], unit_price: 0 }))) === 'VALIDATION_ERROR', 'giá 0đ không lý do → 422');
ok((await admin.post(`/transship/pickups/999999/assign`, asg({ seat_codes: [s1[0]] }))).s === 404, 'khách chờ không tồn tại → 404');
r = await admin.post(`/transship/pickups/${P1}/assign`, asg({ seat_codes: [s1[0], s1[1]] }));
ok(r.s === 200 && r.j.ticket_id > 0 && /^SGCD-\d+/.test(r.j.ticket_no) && r.j.tickets?.length === 2 && r.j.tickets[0].ticket_id === r.j.ticket_id && r.j.tickets.every((x, i) => x.seat_codes.length === 1 && x.seat_codes[0] === [s1[0], s1[1]][i]), 'chỉ định xe 2 ghế → 2 vé sold (mỗi ghế một vé, C20), tickets[] có vé đầu', r);
const TK1 = r.j.ticket_id;
const TK1m = r.j.tickets[1].ticket_id;
let m = await map(T1);
let tk = m.tickets.find((x) => x.ticket_id === TK1);
const tkm = m.tickets.find((x) => x.ticket_id === TK1m);
ok(tk && tkm && [tk, tkm].every((x) => x.status === 'sold' && x.guest_type === 'Trung chuyển' && x.pickup_address === '12 Lê Lợi, Q1' && x.group_ticket_id === TK1 && x.seat_codes.length === 1 && x.paid_amount === 280000 && x.total_amount === 280000), 'seat-map: 2 vé sold cùng nhóm (group_ticket_id = vé đầu), Trung chuyển, mỗi vé thu đủ 280000 (C20)', [tk, tkm]);
ok(tk.shuttle_drivers?.length === 1 && tk.shuttle_drivers[0].leg === 'pickup' && tk.shuttle_drivers[0].driver_name === D1.full_name && tk.shuttle_drivers[0].done === true, 'seat-map: ticket.shuttle_drivers dẫn xuất từ chặng (TC-21 c)', tk?.shuttle_drivers);
ok(!(await rows()).some((x) => x.key === `P:${P1}`) && !!(await rowOf(`T:${TK1}`)) && !!(await rowOf(`T:${TK1m}`)), 'khách chờ biến mất, hiện theo VÉ (TC-18), mỗi vé một dòng');
row = await rowOf(`T:${TK1}`);
ok(row.ticket_status === 'sold' && row.pickup_request_id === P1 && row.pickup.status === 'done' && row.pickup.driver_id === D1.id && row.pickup.completed_at && row.guest_count === 1 && row.sold_at && row.group_ticket_id === TK1, 'đã có tài xế + vé sold → chặng đón done ngay (TC-11), giữ driver_note', row);
const rowM = await rowOf(`T:${TK1m}`);
ok(rowM.group_ticket_id === TK1 && rowM.pickup_request_id === P1 && rowM.pickup.status === 'done' && rowM.pickup.driver_id === D1.id && rowM.guest_count === 1, 'C20: vé thứ hai cùng nhóm: cùng khách Rước liền (pickup_request_id), tài xế đã gán cho khách chờ được chép sang', rowM);
ok(row.pickup.driver_note === 'Không đón được: thuê bao' && row.pickup.office_note === 'Khách hẹn trước 9h', 'ghi chú đi theo dòng sang vé');
const completed1 = row.pickup.completed_at;
ok((await admin.post('/transship/legs/update', { items: [{ ticket_id: TK1, pickup_request_id: null, leg: 'pickup' }], driver_id: null, vehicle_id: null, clear_driver: true })).s === 422, 'chặng đã done: bỏ tài xế → 422 (TC-21 d)');
r = await admin.post('/transship/legs/update', { items: [{ ticket_id: TK1, pickup_request_id: null, leg: 'pickup' }, { ticket_id: TK1m, pickup_request_id: null, leg: 'pickup' }], driver_id: D2.id, vehicle_id: null, clear_driver: false });
row = await rowOf(`T:${TK1}`);
ok(r.s === 200 && row.pickup.status === 'done' && row.pickup.driver_id === D2.id && row.pickup.completed_at === completed1, 'chặng đã done: đổi sang tài xế khác được, giữ completed_at (TC-19)');

// đổi chỉ định sang ghế / phơi khác
const s2 = await freeSeats(T2, 4);
ok(code(await admin.post(`/transship/pickups/${P1}/assign`, asg({ trip_id: T2.id, seat_codes: [s2[0], s2[1]], expect_ticket_id: null }))) === 'PICKUP_CHANGED', 'đã có vé mà expect_ticket_id null → 409');
r = await admin.post(`/transship/pickups/${P1}/assign`, asg({ trip_id: T2.id, seat_codes: [s2[0], s2[1]], expect_ticket_id: TK1, unit_price: 300000 }));
ok(r.s === 200 && r.j.ticket_id !== TK1 && r.j.tickets?.length === 2, 'đổi chỉ định sang phơi khác (expect_ticket_id = ghế thứ hai của nhóm cũng được) → 2 vé mới', r);
const TK1b = r.j.ticket_id;
const TK1bm = r.j.tickets[1].ticket_id;
ok(!(await rowOf(`T:${TK1}`)) && !(await rowOf(`T:${TK1m}`)), 'cả hai vé cũ đã chuyển (transferred), không còn dòng');
m = await map(T1);
ok(!m.tickets.some((x) => x.ticket_id === TK1 || x.ticket_id === TK1m) && m.seats.filter((x) => x.ticket_id === TK1 || x.ticket_id === TK1m).length === 0, 'cả nhóm vé cũ nhả ghế ở phơi cũ');
row = await rowOf(`T:${TK1b}`);
ok(row && !(await rowOf(`T:${TK1}`)) && row.pickup.status === 'done' && row.pickup.driver_id === D2.id && row.pickup.completed_at === completed1 && row.unit_price === 300000, 'dòng chặng đi theo vé mới, giữ trạng thái + completed_at (TC-19); vé cũ transferred không còn dòng', row);
m = await map(T2);
tk = m.tickets.find((x) => x.ticket_id === TK1b);
const tkb = m.tickets.find((x) => x.ticket_id === TK1bm);
ok(tk?.paid_amount === 300000 && tk.total_amount === 300000 && tkb?.paid_amount === 300000 && tkb.total_amount === 300000 && tk.group_ticket_id === TK1b && tkb.group_ticket_id === TK1b, 'đổi chỉ định: số đã thu của cả nhóm chuyển sang các vé mới (chia đều) + bù chênh lệch: mỗi vé 300000 (C20)', [tk, tkb]);

// hủy hết ghế của vé Rước liền → khách về hàng chờ (TC-7)
r = await admin.post(`/booking/trips/${T2.id}/cancel-seats`, { seat_codes: [s2[0], s2[1]], reason: 'Khách đổi ý', refund: { amount: 600000, method: 'Tiền mặt' } });
ok(r.s === 200, 'hủy hết ghế vé Rước liền', r);
row = await rowOf(`P:${P1}`);
ok(row && !(await rowOf(`T:${TK1b}`)) && row.ticket_id === null && row.pickup.status === 'done' && row.pickup.driver_id === D2.id && row.pickup.completed_at === completed1, 'chặng đã Đã đón → về khách chờ GIỮ Đã đón + tài xế + completed_at (TC-7)', row);

// ---------- vé Trung chuyển thường: đặt rồi bán / hủy / chuyển ----------
const info = (o = {}) => ({ customer_name: `Khách TC ${sfx}`, phone: phone(2), phone_extra: [], guest_type: 'Trung chuyển', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: '88 Hậu Giang, Q6', dropoff_address: 'Chợ Tân Châu', has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 270000, is_double_seat: false, zero_price_reason: null, ...o });
const s3 = await freeSeats(T1, 6);
r = await admin.post('/booking/tickets', { trip_id: T1.id, seat_codes: [s3[0]], ...info(), deposit: null, rebook: false });
ok(r.s === 201, 'đặt vé Trung chuyển (hold)', r);
const TK2 = r.j.ticket_id;
const t2 = (leg) => ({ ticket_id: TK2, pickup_request_id: null, leg });
row = await rowOf(`T:${TK2}`);
ok(row && row.ticket_status === 'hold' && row.pickup_request_id === null && row.pickup.status === 'waiting' && row.dropoff.status === 'waiting' && row.pickup_day === (await map(T1)).trip.depart_date && row.dropoff_day === row.pickup_day, 'vé Trung chuyển thường hiện ở rows (chặng đón + trả, ngày theo phơi)', row);
r = await admin.post('/transship/legs/update', { items: [t2('pickup')], driver_id: D1.id, vehicle_id: shuttleVeh.id, clear_driver: false });
ok(r.s === 200 && (await rowOf(`T:${TK2}`)).pickup.status === 'enroute', 'gán tài xế chặng đón của vé hold → enroute');
r = await admin.post('/transship/legs/update', { items: [t2('dropoff')], driver_id: D2.id, vehicle_id: null, clear_driver: false });
row = await rowOf(`T:${TK2}`);
ok(r.s === 200 && row.dropoff.status === 'done' && row.dropoff.completed_at && row.dropoff.started_at === null && row.dropoff_day === row.pickup_day, 'chặng trả: done NGAY khi chỉ định tài xế, không enroute (TC-21 d); ngày chặng trả = ngày phơi');
// bán vé hold → chặng đón enroute thành done (booking → shuttle-core)
r = await admin.post(`/booking/tickets/${TK2}/sell`, { payment_method: 'Tiền mặt' });
row = await rowOf(`T:${TK2}`);
ok(r.s === 200 && row.ticket_status === 'sold' && row.pickup.status === 'done' && row.pickup.completed_at && row.pickup.driver_id === D1.id, 'bán vé hold → chặng đón đang enroute tự thành done (nối module Đặt vé, TC-11)', row);
m = await map(T1);
tk = m.tickets.find((x) => x.ticket_id === TK2);
ok(tk.shuttle_drivers.length === 2 && tk.shuttle_drivers.every((d) => d.done), 'seat-map: shuttle_drivers có cả hai chặng', tk.shuttle_drivers);
// chuyển cả vé sang phơi khác → dòng chặng đi theo vé mới
const s4 = await freeSeats(T2, 1);
r = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: [s3[0]], to_trip_id: T2.id, to_seat_codes: s4, scope: 'ticket', reason: null });
ok(r.s === 200, 'chuyển vé Trung chuyển sang phơi khác', r);
const moved = (await rows()).find((x) => x.phone === phone(2) && x.trip_id === T2.id);
ok(moved && moved.key !== `T:${TK2}` && moved.pickup.driver_id === D1.id && moved.pickup.status === 'done' && moved.dropoff.driver_id === D2.id && !(await rowOf(`T:${TK2}`)), 'chặng + tài xế đi theo vé mới sau khi chuyển; vé cũ transferred không còn dòng (B28 d)', moved);
// vé sold rồi mới gán tài xế → done ngay; hủy vé hold có tài xế → nhãn "Vé đã hủy" (TC-16 b)
const s5 = await freeSeats(T1, 1);
r = await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: s5, ...info({ phone: phone(3), pickup_address: 'Ngã tư Bình Phước' }), payment_method: 'Tiền mặt', rebook: false });
const TK3 = r.j.ticket_id;
await admin.post('/transship/legs/update', { items: [{ ticket_id: TK3, pickup_request_id: null, leg: 'pickup' }], driver_id: D2.id, vehicle_id: null, clear_driver: false });
row = await rowOf(`T:${TK3}`);
ok(row.pickup.status === 'done', 'vé sold + gán tài xế sau → done ngay (bán trước, chỉ định sau, TC-11 mục 5)');
const TKh = (await admin.post('/booking/tickets', { trip_id: T1.id, seat_codes: await freeSeats(T1, 1), ...info({ phone: phone(4) }), deposit: null, rebook: false })).j.ticket_id;
await admin.post('/transship/legs/update', { items: [{ ticket_id: TKh, pickup_request_id: null, leg: 'pickup' }], driver_id: D1.id, vehicle_id: null, clear_driver: false });
const hs = (await map(T1)).tickets.find((x) => x.ticket_id === TKh).seat_codes;
r = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: hs, reason: 'Khách hủy', refund: null });
row = await rowOf(`T:${TKh}`);
ok(r.s === 200 && row?.ticket_status === 'cancelled' && row.pickup.status === 'enroute' && row.pickup.driver_id === D1.id, 'vé Trung chuyển thường hủy khi còn tài xế chưa xong → vẫn hiện, ticket_status cancelled (TC-16 b)', row);
ok((await admin.post('/transship/legs/update', { items: [{ ticket_id: TKh, pickup_request_id: null, leg: 'pickup' }], driver_id: D2.id, vehicle_id: null, clear_driver: false })).s === 422, 'vé đã hủy: gán tài xế → 422');
r = await admin.post('/transship/legs/update', { items: [{ ticket_id: TKh, pickup_request_id: null, leg: 'pickup' }], driver_id: null, vehicle_id: null, clear_driver: true });
ok(r.s === 200 && !(await rowOf(`T:${TKh}`)), 'bỏ tài xế khỏi vé đã hủy → dòng biến mất khỏi danh sách điều phối');
// giao dịch: một mục lỗi thì không mục nào đổi
const before = (await rowOf(`T:${TK3}`)).pickup.driver_id;
r = await admin.post('/transship/legs/update', { items: [{ ticket_id: TK3, pickup_request_id: null, leg: 'pickup' }, { ticket_id: 99999999, pickup_request_id: null, leg: 'pickup' }], driver_id: D1.id, vehicle_id: null, clear_driver: false });
ok(r.s === 404 && (await rowOf(`T:${TK3}`)).pickup.driver_id === before, 'cập nhật hàng loạt: một mục lỗi → rollback cả giao dịch', r);

// ---------- xe đã Gán, In rước ----------
ok((await admin.put(`/transship/driver-vehicles/${D1.id}`, { vehicle_id: shuttleVeh.id })).s === 200, 'PUT driver-vehicles');
ok((await admin.get('/transship/options')).j.driver_vehicles.some((x) => x.driver_id === D1.id && x.vehicle_id === shuttleVeh.id), 'options.driver_vehicles có xe đã Gán');
ok((await admin.put(`/transship/driver-vehicles/${D1.id}`, { vehicle_id: vehicles.find((v) => !vtypes.find((t) => t.id === v.vehicle_type_id && t.scope === 'shuttle')).id })).s === 422, 'Gán xe không thuộc scope shuttle → 422');
ok((await admin.del(`/transship/driver-vehicles/${D1.id}`)).s === 200 && !(await admin.get('/transship/options')).j.driver_vehicles.some((x) => x.driver_id === D1.id), 'DELETE driver-vehicles (Bỏ ghi nhớ)');
ok((await admin.post('/transship/print-batches', { label_time: '25:99' })).s === 422, 'label_time sai → 422');
r = await admin.post('/transship/print-batches', { label_time: '07:30' });
ok(r.s === 201 && r.j.print_batch_id > 0, 'POST print-batches', r);
const PB = r.j.print_batch_id;
let bn = (await admin.get('/transship/print-banner')).j;
ok(bn?.print_batch_id === PB && bn.label_time === '07:30' && bn.printed_at, 'print-banner: đợt mới nhất chưa ẩn');
r = await admin.post('/transship/print-batches', { label_time: '08:15' });
bn = (await admin.get('/transship/print-banner')).j;
ok(bn.print_batch_id === r.j.print_batch_id && bn.label_time === '08:15', 'đợt mới nhất đè đợt cũ');
ok((await admin.post(`/transship/print-batches/${r.j.print_batch_id}/dismiss`)).s === 200 && (await admin.get('/transship/print-banner')).j.print_batch_id === PB, 'dismiss → banner quay về đợt trước (ẩn với mọi người)');
ok((await admin.post('/transship/print-batches/99999999/dismiss')).s === 404, 'dismiss đợt không tồn tại → 404');

// ---------- phân quyền, phạm vi trạm, thông báo (TC-17, TC-20, TC-21 f) ----------
const mkType = async (name, permissions) => {
  const x = await admin.post('/admin/employee-types', { name: `${name} ${sfx}`, requires_license: false, is_active: true, note: null, permissions, grantable_permissions: [] });
  ok(x.s === 201, `tạo loại ${name}`, x);
  return x.j;
};
const mkUser = async (label, typeId, station) => {
  const e = (await admin.post('/admin/employees', emp({ employee_type_id: typeId, full_name: `${label} ${sfx}`, license: null, license_expiry: null, station_ids: [station.id], primary_station_id: station.id }))).j;
  const username = `${label}${sfx}`.toLowerCase().slice(0, 20);
  const u = await admin.post('/admin/users', { employee_id: e.id, username, password: 'Pass12345' });
  ok(u.s === 201, `tạo tài khoản ${label}`, u);
  const c = new Client();
  await c.post('/auth/login', { username, password: 'Pass12345' });
  await c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
  ok((await c.post('/auth/login', { username, password: 'Pass54321' })).s === 200, `đăng nhập ${label}`);
  return c;
};
const tCall = await mkType('tc_goi', ['transship_pickup', 'sell_ticket']); // tổng đài: nhập khách + chỉ định xe, KHÔNG có transship_assign
const tNone = await mkType('tc_khong', []);
const tView = await mkType('tc_xem', ['view_transship']);
const call = await mkUser('tongdai', tCall.id, stFrom);
const none = await mkUser('khongquyen', tNone.id, stFrom);
const view = await mkUser('chixem', tView.id, stOther);
ok((await none.get('/transship/rows?date=all')).s === 403 && (await none.get('/transship/options')).s === 403 && (await none.get('/transship/print-banner')).s === 403, 'không có khóa nào → 403 (TC-17)');
ok((await view.get('/transship/rows?date=all')).s === 200 && (await view.get('/transship/options')).s === 200, 'view_transship vào được màn');
ok((await view.post('/transship/pickups', pk())).s === 403 && (await view.post('/transship/legs/update', { items: [tgt(P1)], driver_id: D1.id, vehicle_id: null, clear_driver: false })).s === 403 && (await view.post('/transship/print-batches', { label_time: '07:30' })).s === 403 && (await view.post(`/transship/pickups/${P1}/assign`, asg({ seat_codes: [s3[1], s3[2]] }))).s === 403, 'chỉ view_transship: nhập khách / gán tài xế / In rước / chỉ định xe đều 403');
ok((await call.post('/transship/legs/update', { items: [tgt(P1)], driver_id: D1.id, vehicle_id: null, clear_driver: false })).s === 403 && (await call.post('/transship/print-batches', { label_time: '07:30' })).s === 403 && (await call.put(`/transship/driver-vehicles/${D1.id}`, { vehicle_id: shuttleVeh.id })).s === 403, 'tổng đài (không transship_assign / print_transship_list): gán tài xế / In rước / Gán xe → 403');
ok((await call.get('/transship/notices')).s === 200 && (await call.get('/transship/notices')).j.length === 0, 'tổng đài (không transship_assign) không nhận thông báo');
// phạm vi trạm: tổng đài chỉ thấy khách của TRẠM mình
r = await call.post('/transship/pickups', pk({ customer_name: `Khách tổng đài ${sfx}`, phone: phone(5) }));
ok(r.s === 201, 'tổng đài nhập khách Rước liền', r);
const P2 = r.j.pickup_request_id;
const callRows = (await call.get('/transship/rows?date=all')).j;
ok(callRows.some((x) => x.key === `P:${P2}`) && !callRows.some((x) => x.key === `P:${P1}`) && !callRows.some((x) => x.key.startsWith('T:') && x.customer_name.includes('Khách TC')), 'phạm vi trạm: tổng đài thấy khách của trạm mình, không thấy dòng do admin / trạm khác nhập (TC-21 f)', callRows.map((x) => x.key));
ok((await view.get('/transship/rows?date=all')).j.every((x) => x.key !== `P:${P1}` && x.key !== `P:${P2}` && x.customer_name.indexOf(sfx) < 0), 'người ở trạm khác không thấy dòng của trạm mình / admin vừa tạo');
ok((await view.patch('/transship/legs/office-note', { ...tgt(P2), office_note: 'x' })).s === 403, 'ghi note dòng ngoài trạm xem được → 403');
ok((await admin.get('/transship/rows?date=all')).j.some((x) => x.key === `P:${P2}`), 'admin thấy mọi trạm');
// thông báo: tổng đài ghi office_note → điều hành thấy
ok((await call.patch('/transship/legs/office-note', { ...tgt(P2), office_note: 'Đổi điểm đón sang cổng 2' })).s === 200, 'tổng đài ghi office_note (view_transship bao gồm sell_ticket)');
let ns = (await admin.get('/transship/notices')).j;
const nt = ns.find((n) => n.note_snapshot === 'Đổi điểm đón sang cổng 2');
ok(nt && nt.row_key === `P:${P2}` && nt.leg === 'pickup' && nt.phone === phone(5) && nt.notice_id > 0, 'điều hành (transship_assign) nhận thông báo, row_key trỏ khách chờ (TC-20 dạng 1)', ns);
await call.patch('/transship/legs/office-note', { ...tgt(P2), office_note: 'Đổi điểm đón sang cổng 2' });
ok((await admin.get('/transship/notices')).j.filter((n) => n.note_snapshot === 'Đổi điểm đón sang cổng 2').length === 1, 'ghi lại cùng nội dung → không sinh thông báo mới');
await call.patch('/transship/legs/office-note', { ...tgt(P2), office_note: '' });
ok((await admin.get('/transship/notices')).j.filter((n) => n.row_key === `P:${P2}`).length === 1, 'xóa trắng ghi chú → không báo (TC-20)');
r = await admin.post(`/transship/pickups/${P2}/assign`, asg({ seat_codes: [(await freeSeats(T1, 1))[0]] }));
ok(r.s === 200, 'khách chờ của tổng đài được admin chỉ định xe', r);
ns = (await admin.get('/transship/notices')).j;
ok(ns.find((n) => n.notice_id === nt.notice_id)?.row_key === `T:${r.j.ticket_id}`, 'thông báo nhảy theo vé sau khi khách chờ đã chỉ định xe (TC-20)', ns);
ok((await admin.post(`/transship/notices/${nt.notice_id}/dismiss`)).s === 200 && !(await admin.get('/transship/notices')).j.some((n) => n.notice_id === nt.notice_id), 'dismiss → thông báo biến mất với người đóng');
ok((await admin.post(`/transship/notices/${nt.notice_id}/dismiss`)).s === 200, 'dismiss lần hai không lỗi');
ok((await admin.post('/transship/notices/99999999/dismiss')).s === 404, 'dismiss thông báo không tồn tại → 404');
// tổng đài tự chỉ định xe cho khách của mình (sell_ticket) — kiểm quyền giá
const s6 = await freeSeats(T1, 1);
const P3 = (await call.post('/transship/pickups', pk({ phone: phone(6) }))).j.pickup_request_id;
r = await call.post(`/transship/pickups/${P3}/assign`, asg({ seat_codes: s6, unit_price: 0, zero_price_reason: 'Khuyến mãi' }));
ok(r.s === 403, 'không có change_price: bán giá 0đ → 403', r);

// ---------- dọn: hủy các vé thử để trả ghế ----------
for (const t of [T1, T2]) {
  const mm = await map(t);
  const codes = mm.seats.filter((s) => s.ticket_id != null).map((s) => s.seat_code);
  if (codes.length) await admin.post(`/booking/trips/${t.id}/cancel-seats`, { seat_codes: codes, reason: 'Dọn test', refund: null });
}
console.log(`\ntransship-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
