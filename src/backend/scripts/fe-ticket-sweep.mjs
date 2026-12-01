// Quét API theo các yêu cầu FE: thứ tự Zone 1 (phơi chìm xuống cuối), phơi có xe mới bán được, vé có biển số + mã NV đặt / bán, route_station_ids.
// Chạy: API=http://localhost:8080/api node scripts/fe-ticket-sweep.mjs  (cần backend + DB seed; tạo phơi HÔM NAY rồi hủy hết).
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 500) : '')); };
let cookie = '';
const call = async (method, path, body) => {
  const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
  return { s: res.status, j };
};
let r = await call('POST', '/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await call('POST', '/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'đăng nhập admin', r);
const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await call('GET', '/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir.to_region_id);
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const veh = ((await call('GET', '/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === type.id);
const reasonId = ((await call('GET', '/admin/cancel-reasons?applies_to=trip')).j ?? [])[0]?.id;
// Ngày + giờ VN hiện tại.
const vn = new Date(Date.now() + 7 * 3600_000);
const today = vn.toISOString().slice(0, 10);
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const nowMin = vn.getUTCHours() * 60 + vn.getUTCMinutes();
const sfx = Date.now().toString().slice(-6);
const tripBody = (name, time, withVehicle) => ({ direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: time, vehicle_type_id: type.id, name: `${name} ${sfx}`, note: null, pickup_station_ids: [], depart_date: today, vehicle_id: withVehicle ? veh.id : null, driver_id: null, helper_id: null });
const mk = (name, time, withVehicle) => call('POST', '/admin/trips', tripBody(name, time, withVehicle));
// 00:00 / 00:01 đã quá 2h khi bây giờ sau 02:01; 23:59 luôn còn bán.
const canOrder = nowMin > 130;
const sinkTime = '00:00', cancelTime = '00:01', liveTime = '23:59';
const sink = await mk('Chìm', sinkTime, true), live = await mk('Còn bán', liveTime, false), canc = await mk('Hủy', cancelTime, true);
ok([sink, live, canc].every((x) => x.s === 201), 'tạo 3 phơi hôm nay', [sink, live, canc].map((x) => x.j));
if (canc.s === 201) ok((await call('POST', `/admin/trips/${canc.j.id}/cancel`, { cancel_reason_id: reasonId, cancel_note: 'test' })).s === 200, 'hủy phơi test');

// ---- 1. Zone 1: thứ tự ----
r = await call('GET', `/booking/trips?date=${today}`);
const idx = (id) => r.j.findIndex((t) => t.id === id);
if (canOrder) {
  ok(idx(live.j.id) < idx(sink.j.id), 'phơi còn bán đứng TRƯỚC phơi quá giờ 2h', r.j.map((t) => [t.id, t.depart_time, t.status]));
  ok(idx(live.j.id) < idx(canc.j.id), 'phơi còn bán đứng TRƯỚC phơi đã hủy');
  ok(idx(sink.j.id) < idx(canc.j.id), 'trong nhóm chìm vẫn theo giờ chạy (00:00 trước 00:01)');
} else console.log('LƯU Ý: trước 02:10 sáng, bỏ qua kiểm thứ tự Zone 1');
const rowLive = r.j.find((t) => t.id === live.j.id);
ok(Array.isArray(rowLive.route_station_ids) && rowLive.route_station_ids[0] === rowLive.from_station_id && rowLive.route_station_ids.at(-1) === rowLive.to_station_id, 'phơi trả route_station_ids (trạm đi … trạm đến)', rowLive);

// ---- bán vé cần xe ----
const info = { customer_name: `Khách ${sfx}`, phone: `09${sfx}1`.slice(0, 10), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null };
r = await call('POST', '/booking/tickets/sell', { trip_id: live.j.id, seat_codes: ['A1'], ...info, payment_method: 'Tiền mặt' });
ok(r.s === 409 && r.j?.error?.code === 'NO_VEHICLE', 'bán vé phơi chưa có xe → 409 NO_VEHICLE', r);
r = await call('POST', '/booking/tickets', { trip_id: live.j.id, seat_codes: ['A2'], ...info, deposit: null, rebook: false });
ok(r.s === 200 || r.s === 201, 'đặt giữ chỗ (hold) phơi chưa có xe vẫn được', r);
const holdId = r.j?.ticket_id;
if (holdId) {
  r = await call('POST', `/booking/tickets/${holdId}/sell`, { seat_codes: ['A2'], payment_method: 'Tiền mặt', edit: null });
  ok(r.s === 409 && r.j?.error?.code === 'NO_VEHICLE', 'bán vé đang giữ chỗ của phơi chưa có xe → 409 NO_VEHICLE', r);
}
// Gán xe → bán được; vé có biển số phơi + mã NV đặt / bán.
r = await call('PATCH', `/admin/trips/${live.j.id}`, tripBody('Còn bán', liveTime, true));
ok(r.s === 200, 'gán xe cho phơi', r);
r = await call('POST', '/booking/tickets/sell', { trip_id: live.j.id, seat_codes: ['A1'], ...info, payment_method: 'Tiền mặt' });
ok(r.s === 200 || r.s === 201, 'phơi có xe → bán được', r);
const m = (await call('GET', `/booking/trips/${live.j.id}/seat-map`)).j;
ok(m.trip.plate === veh.plate, 'seat-map.trip.plate = biển số xe', m.trip.plate);
const t1 = m.tickets.find((x) => x.status === 'sold');
ok(t1 && 'booked_by_code' in t1 && 'sold_by_code' in t1 && 'booked_by_name' in t1 && 'sold_by_name' in t1, 'vé có booked_by_code / sold_by_code (admin gốc không có nhân viên → chuỗi rỗng)', t1);
ok(typeof m.seats.find((s) => s.seat_code === 'A1').qr_text === 'string', 'ghế đã bán có qr_text');


// ---- Zone 1 mở rộng: biên 2h tính theo giờ hiện tại, nhiều ngày, nhiều lần gọi cho kết quả ổn định ----
if (nowMin > 130 && nowMin < 1440 - 5) {
  const near = await mk('Gần mốc còn bán', hhmm(Math.max(0, nowMin - 110)), false); // quá giờ 1h50 → CHƯA chìm
  const past = await mk('Vừa chìm', hhmm(Math.max(0, nowMin - 130)), false); // quá 2h10 → chìm
  const gr = await call('GET', `/booking/trips?date=${today}`);
  const ix = (id) => gr.j.findIndex((t) => t.id === id);
  ok(near.s === 201 && past.s === 201 && ix(near.j.id) < ix(past.j.id), 'quá giờ 1h50 vẫn ở nhóm còn bán, quá 2h10 xuống nhóm chìm', gr.j.map((t) => [t.id, t.depart_time, t.status]));
  ok(ix(near.j.id) < ix(canc.j.id), 'phơi còn bán (quá giờ 1h50) đứng trước phơi hủy');
  const tail = gr.j.slice(gr.j.findIndex((t) => t.id === past.j.id));
  ok(tail.every((t) => t.status !== 'open' || t.depart_time <= hhmm(nowMin - 120)), 'từ phơi chìm đầu tiên trở xuống không còn phơi còn bán');
  const a = JSON.stringify((await call('GET', `/booking/trips?date=${today}`)).j.map((t) => t.id));
  ok(a === JSON.stringify(gr.j.map((t) => t.id)), 'gọi lại cho cùng thứ tự (ổn định)');
  for (const x of [near, past]) if (x.j?.id) await call('POST', `/admin/trips/${x.j.id}/cancel`, { cancel_reason_id: reasonId, cancel_note: 'dọn test' });
}
// Khoảng nhiều ngày: ngày sau (từ/đến) vẫn trả đủ, mỗi ngày theo nhóm; ngày không có phơi trả mảng rỗng.
const tomorrow = new Date(Date.now() + 7 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
r = await call('GET', `/booking/trips?date=${tomorrow}`);
ok(r.s === 200 && Array.isArray(r.j), 'ngày mai trả mảng', r);
r = await call('GET', '/booking/trips?date=2099-01-01');
ok(r.s === 200 && r.j.length === 0, 'ngày không có phơi → mảng rỗng', r);
r = await call('GET', '/booking/trips?date=2026-13-45');
ok(r.s === 422, 'ngày sai → 422', r);

// ---- dọn: hủy vé + phơi ----
for (const t of m.tickets) await call('POST', `/booking/trips/${live.j.id}/cancel-seats`, { seat_codes: t.seat_codes, reason: 'dọn test', refund: null });
for (const x of [sink, live]) if (x.j?.id) await call('POST', `/admin/trips/${x.j.id}/cancel`, { cancel_reason_id: reasonId, cancel_note: 'dọn test' });
console.log(`PASS ${pass} · FAIL ${fail}`);
process.exit(fail ? 1 : 0);
