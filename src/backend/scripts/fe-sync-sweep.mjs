// Quét API các điểm backend khớp frontend 11/2026: thứ tự lộ trình (seq) + route_stops, board/alight_station_ids, GET /booking/stations,
// timeline vé nối chuỗi (đặt → hủy → đặt lại), cancelled_by_code / restored_ticket_no, 409 ALREADY_RESTORED, pickup_stop_id / dropoff_stop_id ở Trung chuyển.
// Cần backend đang chạy + DB đã seed. Mỗi lần chạy tạo 1 phơi ở ngày xa rồi hủy vé + hủy phơi (phơi không xóa được).
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { c ? pass++ : (fail++, console.log('FAIL:', m, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : '')); };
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
const code = (r) => r.j?.error?.code;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);

const anon = new Client();
ok((await anon.get('/booking/stations')).s === 401, '401 GET /booking/stations khi chưa đăng nhập');
ok((await anon.get('/booking/tickets/1/timeline')).s === 401, '401 GET timeline khi chưa đăng nhập');
const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
// Tuyến có >= 2 trạm nhận thêm ngoài trạm đi / đến → thử thứ tự đảo.
let pick = null;
for (const route of routes.filter((x) => x.active)) {
  const dir = dirs.find((d) => d.id === route.direction_id && d.active);
  const from = route.from_station_ids[0], to = route.to_station_ids[0];
  const mid = route.pickup_station_ids.filter((x) => x !== from && x !== to && stations.find((s) => s.id === x)?.active);
  if (dir && mid.length >= 2) { pick = { route, dir, from, to, mid }; break; }
}
if (!(pick && type)) { console.log('thiếu dữ liệu: cần tuyến có >= 2 trạm nhận thêm'); process.exit(1); }
const { route, dir, from, to } = pick;
const mid = [...pick.mid].reverse(); // đảo thứ tự so với tăng dần theo mã trạm
const nameOf = (id) => stations.find((s) => s.id === id)?.name;

// ---------- thứ tự lộ trình của phơi ----------
const mk = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: from, to_station_id: to, depart_time: '06:30', vehicle_type_id: type.id, name: `FE sync ${sfx}`, note: null, pickup_station_ids: mid, depart_date: day(400 + Math.floor(Math.random() * 300)) });
ok(mk.s === 201, 'tạo phơi có trạm nhận thêm theo thứ tự đảo', mk);
const T = mk.j;
ok(JSON.stringify(T.pickup_station_ids) === JSON.stringify(mid), 'POST /admin/trips trả pickup_station_ids ĐÚNG thứ tự gửi (seq)', T.pickup_station_ids);
r = await admin.get(`/admin/trips?from=${T.depart_date}&to=${T.depart_date}`);
ok(JSON.stringify(r.j?.find?.((t) => t.id === T.id)?.pickup_station_ids) === JSON.stringify(mid), 'GET /admin/trips giữ thứ tự', r.j?.find?.((t) => t.id === T.id)?.pickup_station_ids);
const mid2 = [mid[1], mid[0], ...mid.slice(2)];
r = await admin.patch(`/admin/trips/${T.id}`, { direction_id: dir.id, route_id: route.id, from_station_id: from, to_station_id: to, depart_time: '06:30', vehicle_type_id: type.id, name: T.name, note: null, depart_date: T.depart_date, pickup_station_ids: mid2 });
ok(r.s === 200 && JSON.stringify(r.j.pickup_station_ids) === JSON.stringify(mid2), 'PATCH đổi thứ tự (▲▼) được lưu', r);

// ---------- seat-map: route_stops + board / alight ----------
let sm = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
const want = [from, ...mid2, to];
ok(JSON.stringify(sm.route_stops?.map((x) => x.station_id)) === JSON.stringify(want), 'seat-map.route_stops theo thứ tự đi: đi → nhận thêm (seq) → đến', sm.route_stops);
ok(sm.route_stops[0].kind === 'start' && sm.route_stops.at(-1).kind === 'end' && sm.route_stops.slice(1, -1).every((x) => x.kind === 'pickup' && x.name), 'route_stops có kind start / pickup / end và tên');
ok(sm.route_stops[0].name === nameOf(from), 'route_stops có tên trạm');
r = await admin.get(`/booking/trips?date=${T.depart_date}`);
const row = r.j.find((t) => t.id === T.id);
ok(row.from_station_id === from && row.to_station_id === to, 'trips[] có from_station_id / to_station_id', row);
ok(JSON.stringify(row.board_station_ids) === JSON.stringify([from, ...mid2]) && JSON.stringify(row.alight_station_ids) === JSON.stringify([...mid2, to]), 'trips[] có board_station_ids / alight_station_ids', row);

// ---------- /booking/stations ----------
r = await admin.get('/booking/stations');
ok(r.s === 200 && r.j.length > 0 && r.j.every((x) => typeof x.id === 'number' && x.name) && !r.j.some((x) => x.name === 'Admin'), 'GET /booking/stations: [{id, name}] trạm thật', r.j?.slice?.(0, 2));

// ---------- đặt → hủy → đặt lại → timeline nối chuỗi ----------
const info = { customer_name: `Khách FE ${sfx}`, phone: `09${sfx}1`.slice(0, 10), phone_extra: [], guest_type: 'Khách trạm', from_station_id: from, to_station_id: to, first_stop: nameOf(from), last_stop: nameOf(to), pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null };
const book = (seats) => admin.post('/booking/tickets', { trip_id: T.id, seat_codes: seats, ...info, unit_price: 250000, is_double_seat: false, zero_price_reason: null, deposit: null, rebook: false });
const free = sm.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra' && s.ticket_id == null).map((s) => s.seat_code);
const b1 = await book([free[0]]);
ok(b1.s === 201, 'đặt vé', b1);
r = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [free[0]], reason: 'test', refund: null });
ok(r.s === 200, 'hủy ghế', r);
sm = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
const c1 = sm.cancellations.find((c) => c.ticket_id === b1.j.ticket_id);
ok(c1 && c1.restored_ticket_no === null && typeof c1.cancelled_by_code === 'string', 'dòng hủy: restored_ticket_no null + cancelled_by_code', c1);
r = await admin.post(`/booking/cancellations/${c1.cancellation_id}/restore`, { to_trip_id: T.id, to_seat_code: free[0] });
ok(r.s === 201, 'đặt lại ghế hủy lần 1', r);
const R1 = r.j;
r = await admin.post(`/booking/cancellations/${c1.cancellation_id}/restore`, { to_trip_id: T.id, to_seat_code: free[1] });
ok(r.s === 409 && code(r) === 'ALREADY_RESTORED', 'đặt lại lần 2 → 409 ALREADY_RESTORED', r);
sm = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
ok(sm.cancellations.find((c) => c.cancellation_id === c1.cancellation_id).restored_ticket_no === R1.ticket_no, 'sau đặt lại: restored_ticket_no = mã vé mới');
ok(!sm.seats.find((s) => s.seat_code === free[1]).ticket_id, 'lần đặt lại bị từ chối không chiếm ghế');
r = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: [free[0]], reason: 'test lần 2', refund: null });
ok(r.s === 200, 'hủy lại vé đã đặt lại', r);
r = await admin.get(`/booking/tickets/${R1.ticket_id}/timeline`);
ok(r.s === 200 && Array.isArray(r.j), 'GET timeline', r);
const tl = r.j ?? [];
const events = tl.map((x) => `${x.ticket_no === b1.j.ticket_no ? 'old' : 'new'}:${x.event_type}:${x.status}`);
ok(events.includes('old:book:hold') && events.includes('old:cancel_seat:cancelled') && events.includes('new:restore:hold') && events.at(-1) === 'new:cancel_seat:cancelled', 'timeline nối vé cũ + vé mới: Đặt → Hủy → Đặt lại → Hủy', events);
ok(tl.every((x, i) => i === 0 || new Date(tl[i - 1].acted_at) <= new Date(x.acted_at)), 'timeline sắp acted_at tăng dần');
const e0 = tl[0];
ok(e0 && Array.isArray(e0.seat_codes) && typeof e0.changed_fields === 'string' && e0.acted_by_name && /^\d{4}-\d\d-\d\d$/.test(e0.depart_date) && /^\d\d:\d\d$/.test(e0.depart_time) && typeof e0.history_id === 'number', 'timeline: kiểu dữ liệu từng dòng khớp FE (seat_codes[], depart_date, depart_time...)', e0);
ok((await admin.get('/booking/tickets/999999999/timeline')).s === 404, 'timeline vé không tồn tại → 404');

// ---------- Trung chuyển: pickup_stop_id / dropoff_stop_id ----------
const stops = (await admin.get('/booking/stop-stations')).j;
const sp = stops.find((x) => x.station_id === from), sd = stops.find((x) => x.station_id === to);
if (sp && sd) {
  const mkReq = (o) => admin.post('/transship/pickups', { customer_name: `TC ${sfx}`, phone: `09${sfx}2`.slice(0, 10), ticket_count: 1, from_station_id: from, to_station_id: to, pickup_address: sp.name, dropoff_address: sd.name, ...o });
  r = await mkReq({ pickup_stop_id: sp.stop_station_id, dropoff_stop_id: sd.stop_station_id });
  ok(r.s === 201 && r.j.pickup_request_id, 'tạo yêu cầu Trung chuyển kèm pickup_stop_id / dropoff_stop_id', r);
  const wrong = stops.find((x) => x.station_id !== from);
  if (wrong) { r = await mkReq({ pickup_stop_id: wrong.stop_station_id }); ok(r.s === 422, 'pickup_stop_id không thuộc trạm đi → 422', r); }
  r = await mkReq({ pickup_stop_id: null, dropoff_stop_id: null });
  ok(r.s === 201, 'null = gõ tay vẫn được', r);
} else console.log('bỏ qua test điểm dừng: trạm đi / đến chưa có điểm dừng');

// ---------- vé: dropoff_stop_id + bộ lọc điểm dừng của /booking/trips ----------
if (sp && sd) {
  const withStops = (o) => admin.post('/booking/tickets', { trip_id: T.id, seat_codes: [free[2]], ...info, guest_type: 'Trung chuyển', pickup_address: sp.name, dropoff_address: sd.name, unit_price: 250000, is_double_seat: false, zero_price_reason: null, deposit: null, rebook: false, ...o });
  r = await withStops({ pickup_stop_id: sp.stop_station_id, dropoff_stop_id: sd.stop_station_id });
  ok(r.s === 201, 'đặt vé Trung chuyển kèm pickup_stop_id + dropoff_stop_id', r);
  sm = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
  const tk = sm.tickets.find((x) => x.ticket_id === r.j?.ticket_id);
  ok(tk?.pickup_stop_id === sp.stop_station_id && tk?.dropoff_stop_id === sd.stop_station_id, 'seat-map trả dropoff_stop_id (và pickup_stop_id) của vé', tk);
  r = await admin.get(`/booking/trips?date=${T.depart_date}&dropoff_stop_id=${sd.stop_station_id}`);
  ok(r.s === 200 && r.j.some((t) => t.id === T.id), 'lọc ?dropoff_stop_id= giữ phơi có vé trùng', r.j?.map?.((t) => t.id));
  r = await admin.get(`/booking/trips?date=${T.depart_date}&pickup_stop_id=${sp.stop_station_id}&dropoff_stop_id=${sd.stop_station_id}`);
  ok(r.s === 200 && r.j.some((t) => t.id === T.id), 'lọc cả 2 điểm dừng giữ phơi');
  const other = stops.find((x) => x.stop_station_id !== sd.stop_station_id);
  if (other) { r = await admin.get(`/booking/trips?date=${T.depart_date}&dropoff_stop_id=${other.stop_station_id}`); ok(r.s === 200 && !r.j.some((t) => t.id === T.id), 'lọc điểm dừng không trùng loại phơi ra'); }
  r = await admin.get(`/booking/trips?date=${T.depart_date}&dropoff_stop_id=abc`);
  ok(r.s === 422, 'dropoff_stop_id không phải số → 422', r.s);
  r = await withStops({ seat_codes: [free[3]], dropoff_stop_id: stops.find((x) => x.station_id !== to).stop_station_id });
  ok(r.s === 422, 'dropoff_stop_id không thuộc trạm đến → 422', r);
}

// ---------- Trạm đến bắt buộc khi đặt / bán vé ----------
const noTo = (o) => admin.post('/booking/tickets', { trip_id: T.id, seat_codes: [free[6]], ...info, unit_price: 250000, is_double_seat: false, zero_price_reason: null, deposit: null, rebook: false, ...o });
r = await noTo({ to_station_id: null });
ok(r.s === 422, 'đặt vé thiếu mã trạm đến (to_station_id null, last_stop gõ tay) → 422', r);
r = await noTo({ to_station_id: null, last_stop: '' });
ok(r.s === 422, 'đặt vé không có trạm đến (rỗng cả hai) → 422', r);
r = await noTo({ to_station_id: from });
ok(r.s === 422, 'trạm đến trùng trạm đi → 422', r);
ok(!(await admin.get(`/booking/trips/${T.id}/seat-map`)).j.seats.find((x) => x.seat_code === free[6]).ticket_id, 'các lần bị từ chối không chiếm ghế');

// ---------- Admin: thứ tự trạm của TUYẾN ----------
const rb = (o) => ({ direction_id: dir.id, label: `Tuyến FE ${sfx}`, abbr: null, vehicle_type: null, from_station_ids: [from], to_station_ids: [to], pickup_station_ids: mid, active: false, ...o });
r = await admin.post('/admin/routes', rb({}));
ok(r.s === 201, 'tạo tuyến với trạm nhận thêm theo thứ tự đảo', r);
if (r.s === 201) {
  const RID = r.j.id;
  ok(JSON.stringify(r.j.pickup_station_ids.filter((x) => mid.includes(x))) === JSON.stringify(mid), 'POST /admin/routes giữ thứ tự pickup_station_ids', r.j.pickup_station_ids);
  const again = (await admin.get('/admin/routes')).j.find((x) => x.id === RID);
  ok(JSON.stringify(again.pickup_station_ids.filter((x) => mid.includes(x))) === JSON.stringify(mid), 'GET /admin/routes giữ thứ tự', again.pickup_station_ids);
  r = await admin.patch(`/admin/routes/${RID}`, { pickup_station_ids: mid2 });
  ok(r.s === 200 && JSON.stringify(r.j.pickup_station_ids.filter((x) => mid2.includes(x))) === JSON.stringify(mid2), 'PATCH /admin/routes đổi thứ tự được lưu', r.j?.pickup_station_ids);
  r = await admin.patch(`/admin/routes/${RID}`, { label: `Tuyến FE ${sfx} b` });
  ok(r.s === 200 && JSON.stringify(r.j.pickup_station_ids.filter((x) => mid2.includes(x))) === JSON.stringify(mid2), 'sửa tên tuyến không làm xáo thứ tự trạm');
  await admin.call('DELETE', `/admin/routes/${RID}`);
}

// ---------- Bán vé cần phơi đã có xe (NO_VEHICLE) ----------
const hold = await book([free[4]]);
ok(hold.s === 201, 'đặt giữ chỗ (hold) KHÔNG cần xe', hold);
r = await admin.post(`/booking/tickets/${hold.j.ticket_id}/sell`, { seat_codes: null, payment_method: 'Tiền mặt', edit: null });
ok(r.s === 409 && code(r) === 'NO_VEHICLE', 'bán vé hold khi phơi chưa có xe → 409 NO_VEHICLE', r);
r = await admin.post('/booking/tickets/sell', { trip_id: T.id, seat_codes: [free[5]], ...info, unit_price: 250000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', rebook: false });
ok(r.s === 409 && code(r) === 'NO_VEHICLE', 'bán thẳng khi phơi chưa có xe → 409 NO_VEHICLE', r);
const veh = ((await admin.get('/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === type.id);
if (veh) {
  r = await admin.patch(`/admin/trips/${T.id}/crew`, { vehicle_id: veh.id });
  ok(r.s === 200, 'gán xe cho phơi', r);
  r = await admin.post(`/booking/tickets/${hold.j.ticket_id}/sell`, { seat_codes: null, payment_method: 'Tiền mặt', edit: null });
  ok(r.s === 201 || r.s === 200, 'có xe rồi → bán được', r);
  r = await admin.post('/booking/tickets/sell', { trip_id: T.id, seat_codes: [free[6]], ...info, to_station_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', rebook: false });
  ok(r.s === 422, 'bán thẳng không có mã trạm đến → 422', r);
} else console.log('bỏ qua: không có xe cùng loại để gán');

// ---------- Gợi ý khách theo SĐT (customer-suggest) ----------
r = await admin.get(`/booking/customer-suggest?q=${info.phone.slice(0, 6)}`);
ok(r.s === 200 && Array.isArray(r.j), 'GET customer-suggest', r);
const sg = r.j?.find?.((x) => x.phone === info.phone);
ok(sg && sg.customer_name === info.customer_name && sg.from_station_id === from && sg.to_station_id === to && sg.first_stop === info.first_stop && sg.last_stop === info.last_stop, 'gợi ý trả tên, SĐT, trạm đi / đến của khách quá khứ', r.j?.slice?.(0, 2));
ok(r.j.length <= 8 && r.j.filter((x) => x.phone === info.phone).length === 1, 'mỗi SĐT một dòng, tối đa 8');
ok((await admin.get('/booking/customer-suggest?q=09')).j.length === 0, 'gõ < 3 số → rỗng');
ok((await admin.get('/booking/customer-suggest?q=zzz')).j.length === 0, 'chuỗi không có số → rỗng');
ok((await anon.get('/booking/customer-suggest?q=0912345')).s === 401, '401 khi chưa đăng nhập');

// ---------- Kết ca: vé nhóm tính theo SỐ GHẾ (vé nhóm 4 ghế = 4 vé, không phải 1) ----------
const rep0 = (await admin.get('/closing/shift/report')).j;
const g4 = await admin.post('/booking/tickets/sell', { trip_id: T.id, seat_codes: free.slice(7, 11), ...info, unit_price: 250000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', rebook: false });
ok(g4.s === 201, 'bán 1 vé nhóm 4 ghế', g4);
const rep1 = (await admin.get('/closing/shift/report')).j;
ok(rep1.sold_ticket_count === rep0.sold_ticket_count + 4, 'báo cáo kết ca: vé đã bán +4 (không phải +1)', { before: rep0.sold_ticket_count, after: rep1.sold_ticket_count });
ok(rep1.booked_ticket_count === rep0.booked_ticket_count + 4, 'báo cáo kết ca: vé đã đặt +4', { before: rep0.booked_ticket_count, after: rep1.booked_ticket_count });
ok(rep1.cash_amount === rep0.cash_amount + 1000000, 'tiền mặt +1.000.000 (4 × 250.000) đúng', { before: rep0.cash_amount, after: rep1.cash_amount });
// 4 vé riêng, mỗi vé 1 ghế, cùng nhóm (đặt rồi đặt thêm cho nhóm) rồi bán hết
const h1 = await admin.post('/booking/tickets', { trip_id: T.id, seat_codes: [free[11]], ...info, unit_price: 250000, is_double_seat: false, zero_price_reason: null, deposit: null, rebook: false });
for (const c of free.slice(12, 15)) await admin.post(`/booking/tickets/${h1.j.ticket_id}/group-add`, { seat_codes: [c] });
const smG = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j;
const grp = smG.tickets.filter((x) => x.group_ticket_id != null && x.group_ticket_id === smG.tickets.find((y) => y.ticket_id === h1.j.ticket_id)?.group_ticket_id);
ok(grp.length === 4, 'nhóm có 4 vé riêng', grp.length);
for (const g of grp) await admin.post(`/booking/tickets/${g.ticket_id}/sell`, { seat_codes: null, payment_method: 'Tiền mặt', edit: null });
const rep2 = (await admin.get('/closing/shift/report')).j;
ok(rep2.sold_ticket_count === rep1.sold_ticket_count + 4, 'nhóm 4 vé riêng bán hết: +4', { before: rep1.sold_ticket_count, after: rep2.sold_ticket_count });
// Xác nhận kết ca: số đếm lưu đúng bằng báo cáo
r = await admin.post('/closing/shift', { actual_cash: rep2.cash_amount + (rep2.advances ?? []).reduce((n, x) => n + (x.kind === 'returned' ? x.amount : -x.amount), 0), actual_transfer: rep2.transfer_amount, expenses: [], note: null });
ok(r.s === 201 && r.j.sold_ticket_count === rep2.sold_ticket_count && r.j.booked_ticket_count === rep2.booked_ticket_count, 'kết ca lưu đúng số vé bán / đặt như báo cáo', r.j);
const hist = (await admin.get('/closing/shift/history')).j;
ok(hist[0]?.sold_ticket_count === rep2.sold_ticket_count, 'lịch sử kết ca hiện đúng số vé', hist[0]);

// ---------- dọn: hủy phơi test ----------
r = await admin.post(`/admin/trips/${T.id}/cancel`, {});
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
