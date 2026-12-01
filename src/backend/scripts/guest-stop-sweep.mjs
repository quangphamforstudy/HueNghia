// Quét: (1) màn Trung chuyển hiện vé có địa chỉ trả của MỌI loại khách (Rước đường…) + trả guest_type; (2) ERD_DatVe C29 pickup_stop_id; (3) /admin/customers/pickup-areas + hợp đồng /admin/customers.
// CHỈ chạy trên DB test nhân bản. API=http://localhost:8091/api node scripts/guest-stop-sweep.mjs
const B = process.env.API ?? 'http://localhost:8091/api';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 400) : '')); };
let cookie = '';
const call = async (method, path, body) => {
  const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
  return { s: res.status, j };
};
const sfx = Date.now().toString().slice(-6); let seq = 0;
const phone = () => `09${sfx}${String(++seq).padStart(2, '0')}`.slice(0, 10).padEnd(10, '0');
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
let r = await call('POST', '/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await call('POST', '/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập', r);

const [dirs, routes, stations, vtypes, stops] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'stop-stations'].map(async (p) => (await call('GET', '/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir.to_region_id);
const lineType = vtypes.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const stop = stops.find((s) => s.active && s.station_id === stFrom.id) ?? (await call('POST', '/admin/stop-stations', { station_id: stFrom.id, name: `Điểm GS ${sfx}`, address: null, hotline: null, active: true })).j;
const otherStop = stops.find((s) => s.active && s.station_id !== stFrom.id) ?? (await call('POST', '/admin/stop-stations', { station_id: stTo.id, name: `Điểm GS2 ${sfx}`, address: null, hotline: null, active: true })).j;
const off = stops.find((s) => !s.active);
ok(dir && route && stFrom && stTo && lineType && stop && otherStop, 'đủ dữ liệu tham chiếu', { stop: !!stop, otherStop: !!otherStop });

// Bán vé cần phơi đã có xe (NO_VEHICLE): xe cùng loại cho phơi test.
const tripVeh = ((await call('GET', '/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === lineType.id);
if (!tripVeh) { console.log('thiếu xe cùng loại với loại xe test'); process.exit(1); }
const date = day(30 + Math.floor(Math.random() * 500));
const t = (await call('POST', '/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '06:00', vehicle_type_id: lineType.id, name: `Phơi GS ${sfx}`, note: null, pickup_station_ids: [], depart_date: date, vehicle_id: tripVeh.id })).j;
ok(t?.id, 'tạo phơi', t);
const seats = (await call('GET', `/booking/trips/${t.id}/seat-map`)).j.seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, 6).map((s) => s.seat_code);
const info = (o = {}) => ({ customer_name: `Khách GS ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Rước đường', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: 'Ngã tư X', pickup_stop_id: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 100000, is_double_seat: false, zero_price_reason: null, ...o });
const sell = (s, o) => call('POST', '/booking/tickets/sell', { trip_id: t.id, seat_codes: [s], ...info(o), payment_method: 'Tiền mặt', rebook: false });
const tkOfSeat = async (seat) => (await call('GET', `/booking/trips/${t.id}/seat-map`)).j.tickets.find((x) => x.seat_codes.includes(seat));
const allRows = async () => (await call('GET', '/transship/rows?date=all')).j ?? [];

// --- 1. Rước đường CÓ địa chỉ trả hiện ở màn Trung chuyển; không có địa chỉ trả thì không ---
const sells = [
  await sell(seats[0], { dropoff_address: 'Chợ Tân Châu' }),
  await sell(seats[1], { dropoff_address: null }),
  await sell(seats[2], { guest_type: 'Khách trạm', pickup_address: null, dropoff_address: '12 Hậu Giang' }),
  await sell(seats[3], { guest_type: 'Trung chuyển', pickup_address: '88 Hậu Giang', dropoff_address: 'Chợ B' }),
];
ok(sells.every((x) => x.s === 201 || x.s === 200), 'bán 4 vé', sells.map((x) => [x.s, x.j]));
const ids = [];
for (let i = 0; i < 4; i++) ids.push((await tkOfSeat(seats[i]))?.ticket_id);
const rs = await allRows();
const by = (id) => rs.find((x) => x.ticket_id === id);
ok(by(ids[0]), 'Rước đường + địa chỉ trả HIỆN trong rows', ids);
ok(by(ids[0])?.guest_type === 'Rước đường', 'rows trả guest_type = Rước đường', by(ids[0]));
ok(!by(ids[1]), 'Rước đường không địa chỉ trả KHÔNG hiện');
ok(by(ids[2])?.guest_type === 'Khách trạm', 'Khách trạm có địa chỉ trả hiện, guest_type đúng');
ok(by(ids[3])?.guest_type === 'Trung chuyển' && by(ids[3])?.pickup_day !== '', 'Trung chuyển vẫn có chặng đón');
ok(by(ids[0])?.pickup_day === '' && by(ids[0])?.dropoff_day !== '', 'Rước đường: chỉ có ngày chặng trả', { p: by(ids[0])?.pickup_day, d: by(ids[0])?.dropoff_day });
const dayRows = (await call('GET', `/transship/rows?date=${date}`)).j ?? [];
ok(dayRows.some((x) => x.ticket_id === ids[0]), 'lọc theo ngày chạy vẫn thấy vé Rước đường (chặng trả)');
const note = (leg, tid, text) => call('PATCH', '/transship/legs/office-note', { ticket_id: tid, pickup_request_id: null, leg, office_note: text });
ok((await note('dropoff', ids[0], 'ghi chú trả')).s === 200, 'ghi chú chặng trả vé Rước đường được');
ok((await note('pickup', ids[0], 'x')).s === 422, 'chặng đón của vé Rước đường bị từ chối 422');
ok((await note('dropoff', ids[1], 'x')).s === 422, 'vé Rước đường không địa chỉ trả → 422');

// --- 2. pickup_stop_id (C29) ---
const good = await sell(seats[4], { pickup_stop_id: Number(stop.id), pickup_address: stop.name });
ok(good.s === 201 || good.s === 200, 'chọn điểm dừng đúng trạm đi → bán được', good);
ok((await tkOfSeat(seats[4]))?.pickup_stop_id === Number(stop.id), 'seat-map trả pickup_stop_id', await tkOfSeat(seats[4]));
ok((await sell(seats[5], { pickup_stop_id: Number(otherStop.id) })).s === 422, 'điểm dừng thuộc trạm khác → 422');
ok((await sell(seats[5], { pickup_stop_id: 99999999 })).s === 422, 'điểm dừng không tồn tại → 422');
if (off) ok((await sell(seats[5], { pickup_stop_id: Number(off.id) })).s === 422, 'điểm dừng ngừng hoạt động → 422');
const kt = await sell(seats[5], { guest_type: 'Khách trạm', pickup_address: null, pickup_stop_id: Number(stop.id) });
ok(kt.s === 201 || kt.s === 200, 'Khách trạm kèm pickup_stop_id: bỏ qua, vẫn bán', kt);
ok((await tkOfSeat(seats[5]))?.pickup_stop_id == null, 'Khách trạm → pickup_stop_id NULL');

// --- 3. thống kê khu vực rước + hợp đồng khách hàng ---
const pa = await call('GET', `/admin/customers/pickup-areas?from=${date}&to=${date}`);
ok(pa.s === 200 && Array.isArray(pa.j?.matched) && Array.isArray(pa.j?.unmatched), 'pickup-areas đúng khuôn', pa);
ok(pa.j.matched.some((m) => m.stop_name === stop.name && m.pickups >= 1), 'matched có điểm dừng vừa chọn', pa.j.matched);
ok(pa.j.unmatched.some((u) => u.text === 'Ngã tư X' && u.pickups >= 1), 'unmatched gom chữ gõ tay', pa.j.unmatched);
ok((await call('GET', '/admin/customers/pickup-areas?from=2026-13-45')).s === 422, 'ngày sai → 422');
const cs = (await call('GET', '/admin/customers?sort=trips&limit=5&offset=0')).j;
ok(cs.items.length > 0 && cs.items.length <= 5 && 'trip_count' in cs.items[0] && 'first_stop' in cs.items[0] && 'first_seen_at' in cs.items[0], 'customers theo hợp đồng frontend', cs.items[0]);
ok(cs.items.every((x, i, a) => i === 0 || a[i - 1].trip_count >= x.trip_count), 'sort=trips giảm dần');
const c3 = (await call('GET', '/admin/customers?sort=trips&min_trips=3')).j;
ok(c3.items.every((x) => x.trip_count >= 3), 'min_trips lọc đúng');

// --- 4. ghế đôi theo bảng giá của loại xe (loại xe không có giá ghế đôi thì không bán ghế đôi, không tự nhân đôi giá đơn) ---
const { execSync } = await import('node:child_process');
const psql = (q) => execSync(`docker exec -i ${process.env.PG_CONTAINER ?? 'huenghia-db-1'} psql -U huenghia -d ${process.env.TEST_DB ?? 'huenghia_t2_test'} -v ON_ERROR_STOP=1 -tA`, { input: q, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const pairWhere = `from_station_id = ${stFrom.id} AND to_station_id = ${stTo.id} AND vehicle_type_id = ${lineType.id}`;
const old = psql(`SELECT price || ',' || double_seat_price FROM station_prices WHERE ${pairWhere}`);
if (old) {
  const seatsFree = (await call('GET', `/booking/trips/${t.id}/seat-map`)).j.seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, 4).map((s) => s.seat_code);
  const dbl = (seat, price) => call('POST', '/booking/tickets/sell', { trip_id: t.id, seat_codes: [seat], ...info({ guest_type: 'Khách trạm', pickup_address: null, is_double_seat: true, unit_price: price }), payment_method: 'Tiền mặt', rebook: false });
  psql(`UPDATE station_prices SET double_seat_price = 0 WHERE ${pairWhere}`);
  r = await dbl(seatsFree[0], 460000);
  ok(r.s === 422 && /ghế đôi/.test(r.j?.error?.message ?? ''), 'giá ghế đôi = 0 → KHÔNG bán ghế đôi (422), không tự nhân đôi giá đơn', r);
  const fares = (await call('GET', `/booking/trips/${t.id}/seat-map`)).j.fares;
  ok(fares.find((x) => x.from_station_id === stFrom.id && x.to_station_id === stTo.id)?.double_seat_price === 0, 'seat-map trả giá ghế đôi 0 cho loại xe không có ghế đôi');
  psql(`UPDATE station_prices SET double_seat_price = 777000 WHERE ${pairWhere}`);
  r = await dbl(seatsFree[1], 777000);
  ok(r.s === 201 || r.s === 200, 'loại xe có giá ghế đôi → bán ghế đôi được', r);
  psql(`UPDATE station_prices SET price = ${old.split(',')[0]}, double_seat_price = ${old.split(',')[1]} WHERE ${pairWhere}`);
}

// --- 5. chỉ định xe KHÁC loại khi chưa khởi hành: phơi đổi loại xe, sơ đồ ghế dựng lại, vé giữ nguyên ---
const [allVeh, allTypes] = await Promise.all(['vehicles', 'vehicle-types'].map(async (p) => (await call('GET', '/admin/' + p)).j));
const other = allVeh.find((v) => v.is_active && v.vehicle_type_id !== lineType.id && allTypes.find((x) => x.id === v.vehicle_type_id && x.scope === 'line' && x.is_passenger && x.default_layout_id != null && x.is_active && !x.deleted_at));
const emp = (await call('GET', '/admin/employees')).j.find((e) => e.license && e.status_code === 'working');
if (other && emp) {
  const T2 = (await call('POST', '/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '07:00', vehicle_type_id: lineType.id, name: `Phơi đổi xe ${sfx}`, note: null, pickup_station_ids: [], depart_date: day(31 + Math.floor(Math.random() * 500)), vehicle_id: tripVeh.id })).j;
  const s2 = (await call('GET', `/booking/trips/${T2.id}/seat-map`)).j.seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').map((s) => s.seat_code);
  ok([200, 201].includes((await call('POST', '/booking/tickets/sell', { trip_id: T2.id, seat_codes: [s2[0]], ...info({ guest_type: 'Khách trạm', pickup_address: null }), payment_method: 'Tiền mặt', rebook: false })).s), 'bán vé phơi trước khi đổi xe');
  r = await call('PATCH', `/admin/trips/${T2.id}/crew`, { vehicle_id: other.id, driver_id: emp.id, helper_id: null });
  ok(r.s === 200 && r.j.vehicle_type_id === other.vehicle_type_id && r.j.vehicle_id === other.id, 'chỉ định xe khác loại → phơi đổi sang loại xe đó', r);
  const m2 = (await call('GET', `/booking/trips/${T2.id}/seat-map`)).j;
  const newLayout = psql(`SELECT count(*) FROM layout_seats ls JOIN vehicle_types vt ON vt.default_layout_id = ls.layout_id WHERE vt.id = ${other.vehicle_type_id}`);
  ok(m2.seats.filter((s) => s.floor_type !== 'sub').length >= Number(newLayout), 'sơ đồ ghế dựng lại theo loại xe mới', { seats: m2.seats.length, newLayout });
  ok(m2.tickets.some((x) => x.seat_codes.includes(s2[0])), 'vé đã bán vẫn còn sau khi đổi loại xe (ghế được giữ)');
  ok(m2.trip.vehicle_type_name === allTypes.find((x) => x.id === other.vehicle_type_id).name, 'seat-map trả đúng tên loại xe mới', m2.trip);
  // phơi đã khởi hành: không đổi sang xe khác loại
  await call('POST', `/closing/trips/${T2.id}/depart`, { advance_amount: 0 });
  const orig = allVeh.find((v) => v.is_active && v.vehicle_type_id === lineType.id);
  r = await call('PATCH', `/admin/trips/${T2.id}/crew`, { vehicle_id: orig?.id ?? null, driver_id: emp.id, helper_id: null });
  ok(r.s === 409 || r.s === 422, 'phơi đã khởi hành: không đổi sang xe khác loại', r);
} else console.log('bỏ qua đổi loại xe: thiếu xe loại khác');

// --- 6. trạm nhận thêm của phơi nằm trên lộ trình của hướng (tuyến tự chọn trạm nhận) ---
const dirFull = dirs.find((d) => d.id === dir.id);
const viaStation = stations.find((s) => s.active && (dirFull.via_region_ids ?? []).includes(s.region_id));
if (viaStation) {
  r = await call('POST', '/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '08:00', vehicle_type_id: lineType.id, name: `Phơi nhận qua ${sfx}`, note: null, pickup_station_ids: [viaStation.id], depart_date: day(32 + Math.floor(Math.random() * 400)), vehicle_id: tripVeh.id });
  ok(r.s === 201 && r.j.pickup_station_ids.includes(viaStation.id), 'trạm nhận thêm ở tỉnh nằm giữa lộ trình → hợp lệ', r);
}

// dọn: hủy hết vé của phơi test rồi hủy phơi
await call('POST', `/booking/trips/${t.id}/cancel-seats`, { seat_codes: seats, reason: 'dọn test', refund: null });
await call('POST', `/admin/trips/${t.id}/cancel`, { reason: 'dọn test' });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
