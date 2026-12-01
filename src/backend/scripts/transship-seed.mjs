// Gieo dữ liệu mẫu Trung chuyển vào DB THẬT, lấy từ dữ liệu giả của frontend (src/frontend/entities/transship/api/mock/transshipMock.ts) và đi qua chính API
// (nên mọi luật ERD_Trungchuyen đều được áp: trạng thái chặng tự cập nhật, vé sold, sổ tiền...). Chạy lại nhiều lần an toàn: thấy khách mẫu đầu tiên thì dừng.
// Cần backend đang chạy. Cách dùng: API=http://localhost:8080/api node scripts/transship-seed.mjs
// Giới hạn: giờ nhập / giờ chỉ định là giờ chạy script (API không cho ghi lùi giờ); khách / vé do admin nhập thuộc trạm hệ thống "Admin", script in lệnh SQL gán trạm cho khách chờ.
const B = process.env.API ?? 'http://localhost:8080/api';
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
}
const must = (r, what, want = [200, 201]) => {
  if (!want.includes(r.s)) { console.log(`LỖI ${what}:`, r.s, JSON.stringify(r.j).slice(0, 400)); process.exit(1); }
  console.log('ok  ', what);
  return r.j;
};
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const vnHHMM = (minutesAgo) => new Date(Date.now() + 7 * 3_600_000 - minutesAgo * 60_000).toISOString().slice(11, 16);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
must(r, 'đăng nhập admin', [200]);

const existing = (await admin.get('/transship/rows')).j ?? [];
if (existing.some((x) => x.phone === '0903111222')) { console.log('Đã có dữ liệu mẫu trung chuyển — bỏ qua.'); process.exit(0); }

// ---------- tham chiếu ----------
const [dirs, routes, stations, vtypes, vehicles, etypes, emps] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employee-types', 'employees'].map(async (p) => (await admin.get('/admin/' + p)).j));
const by = (list, key, v) => { const x = list.find((i) => i[key] === v); if (!x) { console.log(`thiếu dữ liệu: ${key} = ${v}`); process.exit(1); } return x; };
const ST = (name) => by(stations, 'name', name).id;
const stMD = ST('Bến xe Miền Đông');
const s508 = ST('508 Kinh Dương Vương'), sBD = ST('Bến xe Bình Dương'), sCT = ST('Bến xe Cần Thơ'), sLX = ST('Bến xe Long Xuyên'), sTC = ST('Bến xe Tân Châu');

// ---------- tài xế trung chuyển + xe mặc định (mock DRIVERS / VEHICLES) ----------
const driverType = by(etypes, 'code', 'shuttle_driver');
const mkDriver = async (name, phone, license) => {
  const old = emps.find((e) => e.full_name === name && e.employee_type_id === driverType.id);
  if (old) return old;
  return must(await admin.post('/admin/employees', {
    employee_type_id: driverType.id, full_name: name, phone_number: phone, email: null, address: null, license, license_expiry: '2030-01-01', hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null,
    station_ids: [stMD], primary_station_id: stMD, region_keys: [], reason: null,
  }), `tạo tài xế ${name}`);
};
const hai = await mkDriver('Trần Văn Hải', '0903555111', 'Bằng D');
const vinh = await mkDriver('Lê Quang Vinh', '0903555222', 'Bằng B2');
const thinh = await mkDriver('Phạm Đức Thịnh', '0903555333', 'Bằng D');
const veh = (plate) => by(vehicles, 'plate', plate);
for (const [plate, d] of [['51B-666.66', hai], ['51B-777.77', vinh], ['50H-888.88', vinh]]) {
  must(await admin.patch(`/admin/vehicles/${veh(plate).id}`, { default_driver_id: d.id }), `xe ${plate} mặc định ${d.full_name}`);
}
const v666 = veh('51B-666.66').id, v777 = veh('51B-777.77').id, v888 = veh('50H-888.88').id;

// ---------- phơi (mock TRIPS 1 và 7) ----------
const dirSG = by(dirs, 'label', 'Sài Gòn - An Giang');
const mkTrip = async (name, route, to, type, time, date) => {
  const body = { direction_id: dirSG.id, route_id: by(routes, 'label', route).id, from_station_id: stMD, to_station_id: to, depart_time: time, vehicle_type_id: by(vtypes, 'name', type).id, name, note: null, pickup_station_ids: [], depart_date: date, vehicle_id: null, driver_id: null, helper_id: null };
  return must(await admin.post('/admin/trips', body), `tạo phơi ${name} ${date}`);
};
const T1 = await mkTrip('Bến xe Miền Đông - Bến xe Long Xuyên (07:30)', 'Sài Gòn - Long Xuyên', sLX, 'Giường nằm 34 chỗ', '07:30', day(0));
const T7 = await mkTrip('Bến xe Miền Đông - Bến xe Tân Châu (19:30)', 'Sài Gòn - Tân Châu', sTC, 'Xe thường 36 giường', '19:30', day(-3));
const freeSeats = async (t, n) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j.seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, n).map((s) => s.seat_code);

// ---------- khách Rước liền ----------
const pickup = async (o) => must(await admin.post('/transship/pickups', { phone_extra: [], ticket_count: 1, pickup_date: day(0), dropoff_address: null, note: null, ...o }), `khách Rước liền ${o.customer_name}`).pickup_request_id;
const leg = (pid) => ({ ticket_id: null, pickup_request_id: pid, leg: 'pickup' });
const tgt = (id, l) => ({ ticket_id: id, pickup_request_id: null, leg: l });
const setLeg = async (items, driver, vehicle) => must(await admin.post('/transship/legs/update', { items, driver_id: driver?.id ?? null, vehicle_id: vehicle ?? null, clear_driver: false }), `gán tài xế ${driver?.full_name ?? ''}`);
const note = async (path, body) => must(await admin.patch(`/transship/legs/${path}`, body), `ghi chú ${path}`);

const pPhuoc = await pickup({ customer_name: 'Nguyễn Hữu Phước', phone: '0903111222', ticket_count: 2, from_station_id: s508, to_station_id: sLX, pickup_address: '25 Nguyễn Trãi, Q5', note: 'Đi 2 người, 1 vali' });
const pBich = await pickup({ customer_name: 'Lê Thị Bích', phone: '0987000111', from_station_id: stMD, to_station_id: sTC, pickup_address: '312 Quang Trung, Gò Vấp', dropoff_address: 'Chợ Tân Châu' });
await setLeg([leg(pBich)], hai, v666);
await note('office-note', { ...leg(pBich), office_note: 'Khách hẹn đón trước 9h' });
await note('driver-note', { ...leg(pBich), driver_note: 'Đã gọi khách' });
const pTuan = await pickup({ customer_name: 'Phan Minh Tuấn', phone: '0912666777', from_station_id: sBD, to_station_id: sLX, pickup_address: 'KCN Sóng Thần, Dĩ An' });
await setLeg([leg(pTuan)], vinh, v777);
await note('driver-note', { ...leg(pTuan), driver_note: 'Không đón được: điện thoại thuê bao' });
const pTu = await pickup({ customer_name: 'Võ Thị Cẩm Tú', phone: '0938222333', ticket_count: 3, pickup_date: day(1), from_station_id: s508, to_station_id: sCT, pickup_address: '77 Lý Thường Kiệt, Q10' });
// Khách đã chỉ định xe (hiện theo vé): Đặng Quốc Việt — vé sold + có tài xế → chặng đón Đã đón (TC-11).
const pViet = await pickup({ customer_name: 'Đặng Quốc Việt', phone: '0977123456', from_station_id: s508, to_station_id: sLX, pickup_address: '9 Điện Biên Phủ, Q3' });
await setLeg([leg(pViet)], thinh, v888);
const sold = must(await admin.post(`/transship/pickups/${pViet}/assign`, { trip_id: T1.id, seat_codes: await freeSeats(T1, 1), unit_price: 280000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', expect_ticket_id: null }), 'chỉ định xe cho Đặng Quốc Việt');

// ---------- vé Trung chuyển thường ----------
const ticket = (o) => ({ customer_name: '', phone: '', phone_extra: [], guest_type: 'Trung chuyển', from_station_id: stMD, to_station_id: sLX, first_stop: 'Bến xe Miền Đông', last_stop: 'Bến xe Long Xuyên', pickup_address: '', dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 270000, is_double_seat: false, zero_price_reason: null, ...o });
// Phạm Quốc Bảo: vé đặt (hold), có tài xế chặng đón → Đang trung chuyển.
const bao = must(await admin.post('/booking/tickets', { trip_id: T1.id, seat_codes: await freeSeats(T1, 1), ...ticket({ customer_name: 'Phạm Quốc Bảo', phone: '0987654321', pickup_address: '12 Lê Lợi, Q1', dropoff_address: '45 Trần Hưng Đạo, Long Xuyên' }), deposit: null, rebook: false }), 'đặt vé Phạm Quốc Bảo');
await setLeg([tgt(bao.ticket_id, 'pickup')], hai, v666);
await note('office-note', { ...tgt(bao.ticket_id, 'pickup'), office_note: 'Khách quen, gọi trước 15 phút' });
// Trần Thị Mai: vé đã bán phơi cách đây 3 ngày, đủ hai chặng.
const mai = must(await admin.post('/booking/tickets/sell', { trip_id: T7.id, seat_codes: await freeSeats(T7, 1), ...ticket({ customer_name: 'Trần Thị Mai', phone: '0912345678', phone_extra: ['0909000111'], to_station_id: sTC, from_station_id: s508, first_stop: '508 Kinh Dương Vương', last_stop: 'Bến xe Tân Châu', pickup_address: '88 Hậu Giang, Q6', dropoff_address: 'Chợ Tân Châu', unit_price: 320000 }), payment_method: 'Tiền mặt', rebook: false }), 'bán vé Trần Thị Mai');
await setLeg([tgt(mai.ticket_id, 'pickup')], hai, v666);
await setLeg([tgt(mai.ticket_id, 'dropoff')], vinh, v777);
await note('driver-note', { ...tgt(mai.ticket_id, 'dropoff'), driver_note: 'Trả tại chợ, gọi khách trước' });
await note('office-note', { ...tgt(mai.ticket_id, 'dropoff'), office_note: 'Đổi điểm trả sang cổng chợ' });
// Hồ Thanh Sơn: vé hủy khi chặng đón còn tài xế chưa xong → hiện nhãn "Vé đã hủy" (TC-16 b).
const sonSeat = await freeSeats(T1, 1);
const son = must(await admin.post('/booking/tickets', { trip_id: T1.id, seat_codes: sonSeat, ...ticket({ customer_name: 'Hồ Thanh Sơn', phone: '0969000888', pickup_address: 'Ngã tư Bình Phước, Thủ Đức' }), deposit: null, rebook: false }), 'đặt vé Hồ Thanh Sơn');
await setLeg([tgt(son.ticket_id, 'pickup')], vinh, v777);
must(await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: sonSeat, reason: 'Khách hủy chuyến', refund: null }), 'hủy vé Hồ Thanh Sơn');

// ---------- giờ In rước (mock batches: 1 giờ trước) ----------
must(await admin.post('/transship/print-batches', { label_time: vnHHMM(60) }), 'giờ In rước');

console.log('\nXong. Việc còn lại bằng SQL:');
console.log(`  UPDATE pickup_requests SET station_id = ${stMD} WHERE pickup_request_id IN (${[pPhuoc, pBich, pTuan, pTu, pViet].join(', ')});`);
console.log(JSON.stringify({ phuoc: pPhuoc, bich: pBich, tuan: pTuan, tu: pTu, viet: pViet, vietTicket: sold.ticket_id, bao: bao.ticket_id, mai: mai.ticket_id, son: son.ticket_id }));
