// Quét API Đặt vé end-to-end theo hợp đồng ở src/frontend/entities/ticket/api/ticketApi.ts (dữ liệu theo Plan/ERD_DatVe).
// Cần backend đang chạy + DB đã seed (admin, mạng lưới, thiết lập vận tải, phơi, vé mẫu). Mật khẩu admin: thử Admin12345 rồi ChangeMe123.
// Chạy trên DB TEST nhân bản (xem README): API=http://localhost:8091/api npm run test:booking. Mỗi lần chạy tạo 2 phơi ở ngày xa, hủy hết vé rồi hủy phơi; phơi không xóa được.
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
const phone = (n) => `09${sfx}${n}`.slice(0, 10);

// ---------- đăng nhập ----------
const anon = new Client();
for (const p of ['trips', 'agents', 'settings', 'search?q=ab', 'history', 'history/filters']) ok((await anon.get('/booking/' + p)).s === 401, `401 khi chưa đăng nhập GET /booking/${p}`);
ok((await anon.post('/booking/tickets', {})).s === 401, '401 khi chưa đăng nhập POST /booking/tickets');

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// ---------- dữ liệu tham chiếu + phơi test ----------
const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
ok(!stations.some((s) => s.name === 'Admin'), 'trạm hệ thống "Admin" không hiện ở Mạng lưới');
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
if (!(dir && route && stFrom && stTo && type)) { console.log('thiếu dữ liệu tham chiếu'); process.exit(1); }
// Bán vé cần phơi đã có xe (NO_VEHICLE): gán một xe cùng loại cho phơi test.
const lineVeh = ((await admin.get('/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === type.id);
if (!lineVeh) { console.log('thiếu xe cùng loại với loại xe test'); process.exit(1); }
const mkTrip = async (n, time) => {
  const d = day(40 + Math.floor(Math.random() * 300));
  const x = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: time, vehicle_type_id: type.id, name: `Phơi đặt vé ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: d, vehicle_id: lineVeh.id, driver_id: null, helper_id: null });
  ok(x.s === 201, `tạo phơi test ${n}`, x);
  return x.j;
};
const T1 = await mkTrip(1, '06:00');
const T2 = await mkTrip(2, '07:00');

const info = (o = {}) => ({
  customer_name: `Khách ${sfx}`, phone: phone(1), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name,
  pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, ...o,
});
const form = (o = {}) => ({ ...info(), unit_price: 250000, is_double_seat: false, zero_price_reason: null, ...o });
const book = (trip, seats, o = {}, deposit = null) => admin.post('/booking/tickets', { trip_id: trip.id, seat_codes: seats, ...form(o), deposit, rebook: false });
const map = async (t) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j;
const tk = (m, id) => m.tickets.find((x) => x.ticket_id === id);
const seatOf = (m, c) => m.seats.find((s) => s.seat_code === c);

// ---------- đọc ----------
r = await admin.get(`/booking/trips?date=${T1.depart_date}`);
ok(r.s === 200 && r.j.some((t) => t.id === T1.id), 'GET /booking/trips theo ngày có phơi vừa tạo', r);
const row = r.j.find((t) => t.id === T1.id);
ok(row.status === 'open' && row.sell_locked === false && row.seat_booked === 0 && row.seat_total > 0 && row.code && row.direction_label && row.route_label, 'phơi: trạng thái, sell_locked, số ghế, nhãn hướng / tuyến', row);
ok((await admin.get('/booking/trips?date=abc')).s === 422, 'ngày sai → 422');
r = await admin.get('/booking/settings');
ok(r.s === 200 && r.j.require_phone === true && r.j.require_name === false, 'settings mặc định: bắt buộc SĐT, không bắt buộc tên', r);
r = await admin.get('/booking/agents');
ok(r.s === 200 && r.j.length >= 2 && r.j[0].code && typeof r.j[0].commission_rate === 'number', 'agents', r);
const agent = r.j[0];
let m = await map(T1);
ok(m.seats.length > 0 && m.tickets.length === 0 && m.cols_per_row >= 2 && m.fares && m.from_stations.length > 0 && m.to_stations.length > 0, 'seat-map phơi trống: ghế, trạm gợi ý', { seats: m.seats.length });
ok(!m.from_stations.concat(m.to_stations).some((s) => s.name === 'Admin'), 'gợi ý trạm không có trạm hệ thống');
ok((await admin.get('/booking/trips/999999999/seat-map')).s === 404, 'seat-map phơi không có → 404');

// ---------- đặt vé (hold) ----------
let bad = await book(T1, ['A1'], { phone: '' });
ok(bad.s === 422 && code(bad) === 'VALIDATION_ERROR', 'thiếu SĐT → 422 (B29)', bad);
bad = await book(T1, ['A1'], { phone: '123' });
ok(bad.s === 422, 'SĐT sai định dạng → 422');
bad = await book(T1, ['A1'], { last_stop: ' ' });
ok(bad.s === 422, 'thiếu trạm đến → 422');
bad = await book(T1, ['A1'], { guest_type: 'Trung chuyển' });
ok(bad.s === 422, 'Trung chuyển thiếu điểm đón → 422');
bad = await book(T1, ['A1'], { guest_type: 'Rước đường', pickup_address: 'x', first_stop: '' });
ok(bad.s === 422, 'Rước đường thiếu trạm đi → 422');
bad = await book(T1, ['A1'], { unit_price: 0, zero_price_reason: '' });
ok(bad.s === 422, 'giá 0đ thiếu lý do → 422');
bad = await book(T1, ['A1'], { agent_id: 99999999 });
ok(bad.s === 422, 'đại lý không có → 422');
bad = await book(T1, ['A1'], { from_station_id: stFrom.id, to_station_id: stFrom.id });
ok(bad.s === 422, 'trạm đi = trạm đến → 422');
bad = await book(T1, ['A1'], {}, { amount: 250001, method: 'Tiền mặt' });
ok(bad.s === 422, 'cọc vượt tiền vé → 422');
bad = await book(T1, ['ZZ99']);
ok(bad.s === 422, 'ghế không tồn tại → 422');
bad = await admin.post('/booking/tickets', { trip_id: T1.id, seat_codes: ['A1'], ...form(), deposit: { amount: 1000, method: 'Vàng' } });
ok(bad.s === 422, 'phương thức thanh toán lạ → 422');
bad = await admin.post('/booking/tickets', { trip_id: 999999999, seat_codes: ['A1'], ...form() });
ok(bad.s === 404, 'phơi không có → 404');

r = await book(T1, ['A1', 'A2'], { phone: '+84 ' + phone(1).slice(1), has_luggage: true, luggage_note: '1 vali' }, { amount: 100000, method: 'Chuyển khoản' });
ok(r.s === 201 && /^SGCD-\d{4,}$/.test(r.j?.ticket_no), 'đặt vé 2 ghế + cọc → 201 + mã SGCD', r);
ok(r.j?.tickets?.length === 2 && r.j.tickets[0].ticket_id === r.j.ticket_id && r.j.tickets[0].seat_codes.join() === 'A1' && r.j.tickets[1].seat_codes.join() === 'A2', 'C16: 2 ghế → 2 vé (mỗi ghế một vé), vé đầu = ticket_id', r.j);
const H = r.j;
const H2 = r.j.tickets[1];
m = await map(T1);
let t = tk(m, H.ticket_id);
ok(t && t.status === 'hold' && t.seat_codes.join() === 'A1' && t.total_amount === 250000 && t.deposit_amount === 50000 && t.paid_amount === 50000 && t.remaining_amount === 200000, 'sơ đồ: vé hold 1 ghế, tổng / cọc (chia đều 100000 → 50000) / còn nợ đúng (B1, C16)', t);
const tH2 = tk(m, H2.ticket_id);
ok(tH2 && tH2.group_ticket_id === H.ticket_id && t.group_ticket_id === H.ticket_id && tH2.deposit_amount === 50000 && tH2.seat_codes.join() === 'A2', 'C16: hai vé cùng group_ticket_id, cọc chia đều', { t, tH2 });
ok(t.phone === phone(1) && t.deposit_method === 'Chuyển khoản' && t.agent_id === null && t.has_luggage, 'SĐT chuẩn hoá +84 → 0, đại lý, hành lý, phương thức cọc', t);
ok(seatOf(m, 'A1').ticket_id === H.ticket_id && seatOf(m, 'A2').ticket_id === H2.ticket_id, 'trip_seat.ticket_id gán đúng');
ok(t.booked_by_name && t.sold_by_name === '', 'hold: có người đặt, chưa có người bán (B34)', t);

bad = await book(T1, ['A2']);
ok(bad.s === 409 && code(bad) === 'SEAT_TAKEN', 'đặt ghế đã có người → 409 SEAT_TAKEN (B19)', bad);
// đua: 3 yêu cầu cùng lúc cho 1 ghế → đúng 1 thành công
const race = await Promise.all([book(T1, ['A9'], { phone: phone(2) }), book(T1, ['A9'], { phone: phone(3) }), book(T1, ['A9'], { phone: phone(4) })]);
ok(race.filter((x) => x.s === 201).length === 1 && race.filter((x) => x.s === 409).length === 2, 'đua 3 yêu cầu cùng ghế: 1 thành công, 2 SEAT_TAKEN', race.map((x) => x.s));

// ---------- sửa vé hold ----------
const edit = (id, o = {}, dep = { deposit_amount: 100000, deposit_method: 'Tiền mặt' }) => admin.patch(`/booking/tickets/${id}`, { ...form({ has_luggage: true, luggage_note: '1 vali' }), ...o, ...dep });
r = await edit(H.ticket_id, { customer_name: 'Tên mới', note: 'ghi chú mới' });
ok(r.s === 200, 'sửa tên + ghi chú', r);
t = tk(await map(T1), H.ticket_id);
ok(t.customer_name === 'Tên mới' && t.note === 'ghi chú mới' && t.deposit_amount === 100000, 'sửa vé lưu đúng, cọc giữ nguyên');
r = await edit(H.ticket_id, {}, { deposit_amount: 200000, deposit_method: 'Tiền mặt' });
t = tk(await map(T1), H.ticket_id);
ok(r.s === 200 && t.deposit_amount === 200000 && t.paid_amount === 200000 && t.deposit_method === 'Tiền mặt', 'tăng cọc → thêm dòng deposit (B4)', t);
r = await edit(H.ticket_id, {}, { deposit_amount: 50000, deposit_method: 'Tiền mặt' });
t = tk(await map(T1), H.ticket_id);
ok(r.s === 200 && t.paid_amount === 50000, 'giảm cọc → ghi refund "Điều chỉnh cọc khi sửa vé"', t);
r = await edit(H.ticket_id, {}, { deposit_amount: 300000, deposit_method: 'Tiền mặt' });
ok(r.s === 422, 'cọc vượt tiền vé khi sửa → 422', r);
r = await edit(H.ticket_id, { unit_price: 10000 }, { deposit_amount: 50000, deposit_method: 'Tiền mặt' });
ok(r.s === 422, 'hạ giá làm tiền vé < đã thu → 422', r);
r = await edit(H.ticket_id, { phone: '' });
ok(r.s === 422, 'sửa vé cũ có SĐT mà xóa SĐT → 422 (B29)', r);
r = await edit(99999999);
ok(r.s === 404, 'sửa vé không có → 404');

// ---------- nhóm: đặt thêm, sửa chung, giá nhóm ----------
r = await admin.post(`/booking/tickets/${H.ticket_id}/group-add`, { seat_codes: ['A3'] });
ok(r.s === 201 && r.j.ticket_no !== H.ticket_no, 'đặt thêm cho nhóm: vé MỚI, mã mới (B8)', r);
const G = r.j;
m = await map(T1);
t = tk(m, H.ticket_id);
const g = tk(m, G.ticket_id);
ok(t.group_ticket_id === H.ticket_id && g.group_ticket_id === H.ticket_id, 'cả hai vé cùng group_ticket_id = vé đầu nhóm (B30)', { t: t.group_ticket_id, g: g.group_ticket_id });
ok(g.status === 'hold' && g.paid_amount === 0 && g.unit_price === t.unit_price && g.agent_id === null && g.customer_name === t.customer_name, 'vé mới: hold, chưa có tiền, chép khách / giá / đại lý', g);
r = await edit(H.ticket_id, { customer_name: 'Tên chung', note: 'chung' }, { deposit_amount: 50000, deposit_method: 'Tiền mặt' });
const g2 = tk(await map(T1), G.ticket_id);
ok(r.s === 200 && g2.customer_name === 'Tên chung' && g2.note === 'chung', 'sửa thông tin chung áp cho vé hold cùng nhóm (B30)', g2);
r = await edit(H.ticket_id, { unit_price: 260000 }, { deposit_amount: 50000, deposit_method: 'Tiền mặt' });
ok(r.s === 200 && tk(await map(T1), G.ticket_id).unit_price === 250000, 'đổi giá "chỉ vé này" không đụng vé khác trong nhóm');
r = await admin.patch(`/booking/tickets/${H.ticket_id}`, { ...form({ has_luggage: true, luggage_note: '1 vali', unit_price: 270000 }), deposit_amount: 50000, deposit_method: 'Tiền mặt', price_scope: 'group' });
ok(r.s === 200 && tk(await map(T1), G.ticket_id).unit_price === 270000, 'phạm vi giá "cả nhóm chưa bán" áp giá cho vé khác', r);

// ---------- bán vé hold ----------
r = await admin.post(`/booking/tickets/${H.ticket_id}/sell`, { seat_codes: ['A1'], payment_method: 'Tiền mặt', edit: null });
ok(r.s === 200 && r.j.ticket_id === H.ticket_id, 'bán vé hold 1 ghế (C16: mỗi ghế một vé) → không tách vé', r);
const S = r.j;
m = await map(T1);
const part = tk(m, S.ticket_id);
ok(part.status === 'sold' && part.seat_codes.join() === 'A1' && part.total_amount === 270000 && part.paid_amount === 270000 && part.remaining_amount === 0, 'vé bán: sold, thu đủ tiền vé', part);
ok(tk(m, H2.ticket_id).status === 'hold', 'C16: vé còn lại của nhóm vẫn hold (bán riêng từng ghế)', tk(m, H2.ticket_id));
ok(part.group_ticket_id === H.ticket_id && part.sold_by_name, 'vé bán vẫn trong nhóm, có người bán', part);
bad = await edit(S.ticket_id);
ok(bad.s === 409 && code(bad) === 'TICKET_SOLD', 'sửa vé đã bán → 409 TICKET_SOLD (quyết định 20)', bad);
bad = await admin.post(`/booking/tickets/${S.ticket_id}/sell`, { payment_method: 'Tiền mặt' });
ok(bad.s === 409, 'bán lại vé đã bán → 409');
r = await admin.post(`/booking/tickets/${H2.ticket_id}/sell`, { payment_method: 'Chuyển khoản', edit: form({ customer_name: 'Sửa khi bán' }) });
t = tk(await map(T1), H2.ticket_id);
ok(r.s === 200 && t.status === 'sold' && t.customer_name === 'Sửa khi bán' && t.paid_amount === t.total_amount, 'bán đủ vé kèm sửa: sold, thu phần còn lại', t);

// ---------- bán thẳng ----------
r = await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: ['B1'], ...form({ phone: phone(5) }), payment_method: 'Tiền mặt', rebook: false });
t = tk(await map(T1), r.j?.ticket_id);
ok(r.s === 201 && t?.status === 'sold' && t.paid_amount === 250000 && t.sold_by_name, 'bán thẳng: sold + thu đủ', r);
r = await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: ['B2'], ...form({ phone: phone(6), unit_price: 0, zero_price_reason: 'Vé mời' }), payment_method: 'Tiền mặt', rebook: false });
ok(r.s === 201 && tk(await map(T1), r.j.ticket_id).paid_amount === 0, 'bán giá 0đ có lý do: không cần dòng thu tiền', r);
r = await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: ['B3'], ...form({ phone: phone(7) }), payment_method: 'Tiền mặt', rebook: true });
ok(r.s === 201, 'đặt lại vé (rebook) → vé mới độc lập', r);

// ---------- ghế phụ ----------
r = await admin.post(`/booking/trips/${T1.id}/sub-seats`);
ok(r.s === 201 && r.j.seat_code === 'S1', 'thêm ghế phụ → S1 (B35)', r);
r = await admin.post(`/booking/trips/${T1.id}/sub-seats`);
ok(r.s === 201 && r.j.seat_code === 'S2', 'ghế phụ tiếp theo S2', r);
m = await map(T1);
ok(seatOf(m, 'S1')?.floor_type === 'sub' && seatOf(m, 'S1').price === 280000, 'ghế phụ: floor_type sub, giá mặc định 280000');
r = await book(T1, ['S1', 'A4'], { phone: phone(8) }, { amount: 100000, method: 'Tiền mặt' });
ok(r.s === 201, 'ghế phụ giữ chỗ + cọc như ghế thường (C28)', r);
const SUB = r.j;

// ---------- hủy ghế ----------
bad = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: ['A4'], reason: '  ', refund: null });
ok(bad.s === 422, 'hủy thiếu lý do → 422', bad);
bad = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: ['B9'], reason: 'x', refund: null });
ok(bad.s === 422, 'hủy ghế trống → 422', bad);
bad = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: ['A4'], reason: 'x', refund: { amount: 99999999, method: 'Tiền mặt' } });
ok(bad.s === 422, 'hoàn vượt mức có thể hoàn → 422 (B9)', bad);
r = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: ['A4'], reason: 'Khách đổi ý', refund: null });
m = await map(T1);
t = tk(m, SUB.ticket_id);
ok(r.s === 200 && t.seat_codes.join() === 'S1' && t.status === 'hold' && seatOf(m, 'A4').ticket_id === null, 'hủy 1 ghế của vé 2 ghế: vé còn ghế khác giữ hold, ghế về trống', t);
const c1 = m.cancellations.find((c) => c.seat_code === 'A4');
ok(c1 && c1.prev_status === 'hold' && c1.reason === 'Khách đổi ý' && c1.cancelled_by_name && c1.refund_amount === 0 && c1.customer_name, 'seat_cancellation: prev_status, lý do, người hủy, bản chụp khách', c1);
r = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: ['S1'], reason: 'Hủy hẳn', refund: { amount: 100000, method: 'Chuyển khoản' } });
m = await map(T1);
const c2 = m.cancellations.find((c) => c.seat_code === 'S1');
ok(r.s === 200 && !tk(m, SUB.ticket_id) && c2?.refund_amount === 100000, 'hủy hẳn: vé rời sơ đồ, hoàn tiền ghi nhận trên dòng hủy', c2);
ok(seatOf(m, 'S1') && seatOf(m, 'S1').ticket_id === null, 'ghế phụ KHÔNG xóa khi hết khách (B1)');
// hủy hẳn vé trong nhóm → cọc dồn sang vé còn nợ
r = await book(T1, ['B5'], { phone: phone(9) }, { amount: 100000, method: 'Tiền mặt' });
const GH = r.j;
r = await admin.post(`/booking/tickets/${GH.ticket_id}/group-add`, { seat_codes: ['B6'] });
const GM = r.j;
r = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: ['B5'], reason: 'Hủy vé đầu nhóm', refund: null });
m = await map(T1);
ok(r.s === 200 && tk(m, GM.ticket_id)?.paid_amount === 100000, 'hủy hẳn vé trong nhóm: cọc CHUYỂN sang vé còn nợ cùng nhóm (B9 mục 4)', tk(m, GM.ticket_id));
// hủy vé sold có hoàn
r = await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: ['B1'], reason: 'Khách trả vé', refund: { amount: 200000, method: 'Tiền mặt' } });
m = await map(T1);
ok(r.s === 200 && m.cancellations.find((c) => c.seat_code === 'B1')?.refund_amount === 200000 && m.cancellations.find((c) => c.seat_code === 'B1').prev_status === 'sold', 'hủy vé đã bán có hoàn (nhân viên tự nhập số hoàn)');

// ---------- Bộ lọc nâng cao: trung chuyển đi / đến phải khác trạm ----------
const stopsAll = (await admin.get('/admin/stop-stations')).j.filter((x) => x.active);
const sameSt = stopsAll.find((x) => stopsAll.filter((y) => y.station_id === x.station_id).length >= 2);
if (sameSt) {
  const other = stopsAll.find((y) => y.station_id === sameSt.station_id && y.id !== sameSt.id);
  bad = await admin.get(`/booking/trips?date=${day(1)}&pickup_stop_id=${sameSt.id}&dropoff_stop_id=${other.id}`);
  ok(bad.s === 422, 'bộ lọc nâng cao: hai điểm trung chuyển cùng một trạm → 422', bad);
}
const diffSt = stopsAll.find((y) => sameSt && y.station_id !== sameSt.station_id);
if (sameSt && diffSt) { bad = await admin.get(`/booking/trips?date=${day(1)}&pickup_stop_id=${sameSt.id}&dropoff_stop_id=${diffSt.id}`); ok(bad.s === 200, 'bộ lọc nâng cao: hai trạm khác nhau → 200', bad); }

// ---------- đặt lại ghế hủy ----------
const hc = m.cancellations.find((c) => c.seat_code === 'A4');
bad = await admin.post(`/booking/cancellations/${m.cancellations.find((c) => c.seat_code === 'B1').cancellation_id}/restore`, { to_trip_id: T1.id, to_seat_code: 'B1' });
ok(bad.s === 201 && bad.j?.ticket_id, 'C24: admin (có cancel_sold_ticket) đặt lại được ghế hủy của vé ĐÃ BÁN → vé mới', bad);
r = await admin.post(`/booking/cancellations/${hc.cancellation_id}/restore`, { to_trip_id: T1.id, to_seat_code: 'A4' });
ok(r.s === 201 && r.j.ticket_no !== SUB.ticket_no, 'đặt lại ghế hủy → vé hold MỚI, mã mới (quyết định 27)', r);
const R1 = r.j;
r = await admin.post(`/booking/cancellations/${hc.cancellation_id}/restore`, { to_trip_id: T1.id, to_seat_code: 'A5' });
ok(r.s === 409 && code(r) === 'ALREADY_RESTORED', 'mỗi dòng hủy chỉ đặt lại MỘT lần → 409 ALREADY_RESTORED', r);
m = await map(T1);
const hcNow = m.cancellations.find((c) => c.cancellation_id === hc.cancellation_id);
ok(hcNow && hcNow.restored_ticket_no === R1.ticket_no, 'dòng hủy vẫn còn trong danh sách, restored_ticket_no = mã vé mới');
ok(typeof hcNow.cancelled_by_code === 'string', 'dòng hủy có cancelled_by_code');
t = tk(m, R1.ticket_id);
ok(t.paid_amount === 0 && t.customer_name && t.status === 'hold', 'vé đặt lại không mang tiền, chép khách', t);
const hc2 = m.cancellations.find((c) => c.prev_status === 'hold' && c.restored_ticket_no == null);
r = await admin.post(`/booking/cancellations/${hc2.cancellation_id}/restore`, { to_trip_id: T2.id, to_seat_code: 'A1' });
const t2 = tk(await map(T2), r.j?.ticket_id);
ok(r.s === 201 && t2 && t2.group_ticket_id === null, 'đặt lại sang phơi KHÁC: vé đứng riêng, không nhóm (quyết định 27c)', t2);

// ---------- chuyển ghế ----------
bad = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: ['A4'], to_trip_id: T2.id, to_seat_codes: ['A2', 'A3'] });
ok(bad.s === 422, 'số ghế đích ≠ số ghế nguồn → 422', bad);
bad = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: ['A4'], to_trip_id: T2.id, to_seat_codes: ['A1'] });
ok(bad.s === 409 && code(bad) === 'SEAT_TAKEN', 'chuyển vào ghế đích đã có người → 409', bad);
r = await book(T1, ['A10', 'A11'], { phone: phone(10) }, { amount: 200000, method: 'Tiền mặt' });
const TR = r.j;
const TR2 = r.j.tickets[1];
r = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: ['A10'], to_trip_id: T2.id, to_seat_codes: ['A2'] });
m = await map(T1);
const m2 = await map(T2);
const srcLeft = tk(m, TR2.ticket_id);
const moved = m2.tickets.find((x) => x.seat_codes.join() === 'A2');
ok(r.s === 200 && srcLeft.seat_codes.length === 1 && moved && moved.ticket_no !== TR.ticket_no && moved.status === 'hold', 'chuyển 1/2 vé (C16: mỗi ghế một vé) sang phơi khác: vé mới mã mới, vé kia còn lại', { srcLeft, moved });
ok(moved.paid_amount === 100000 && srcLeft.paid_amount === 100000, 'cọc chia theo tỷ lệ ghế bằng cặp transfer (B6): 200000 → 100000 + 100000', { moved: moved?.paid_amount, src: srcLeft.paid_amount });
r = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: ['A11'], to_trip_id: T2.id, to_seat_codes: ['A3'] });
m = await map(T1);
ok(r.s === 200 && !tk(m, TR2.ticket_id) && !tk(m, TR.ticket_id), 'chuyển hết ghế: vé gốc rời sơ đồ (transferred)', r);
// chuyển 3 ghế của một nhóm sang phơi khác bằng chọn ghế lẻ (scope ticket): 3 vé mới vẫn một nhóm
r = await book(T1, ['B4', 'B7', 'B8'], { phone: phone(12) });
r = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: ['B4', 'B7', 'B8'], to_trip_id: T2.id, to_seat_codes: ['A7', 'A8', 'A9'] });
const m2c = await map(T2);
const gs = ['A7', 'A8', 'A9'].map((c) => m2c.tickets.find((x) => x.seat_codes.join() === c));
ok(r.s === 200 && gs.every(Boolean) && gs[0].group_ticket_id != null && gs.every((x) => x.group_ticket_id === gs[0].group_ticket_id), 'chuyển 3 ghế của nhóm sang phơi khác (scope ticket): cả 3 vé mới vẫn cùng một nhóm', { r, gs: gs.map((x) => x && [x.ticket_no, x.group_ticket_id]) });
// chuyển vé đã bán: tiền theo
r = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: ['B3'], to_trip_id: T2.id, to_seat_codes: ['A4'], reason: 'Khách đổi chuyến' });
const sm = (await map(T2)).tickets.find((x) => x.seat_codes.join() === 'A4');
ok(r.s === 200 && sm?.status === 'sold' && sm.paid_amount === 250000 && sm.sold_by_name, 'chuyển vé SOLD sang phơi khác: giữ sold + chuyển đã thu ròng + giữ người bán (B6, B10)', sm);
// chuyển cả nhóm
r = await book(T1, ['B10'], { phone: phone(11) });
const NG1 = r.j;
await admin.post(`/booking/tickets/${NG1.ticket_id}/group-add`, { seat_codes: ['B11'] });
r = await admin.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: ['B10'], to_trip_id: T2.id, to_seat_codes: ['A5', 'A6'], scope: 'group' });
const m2b = await map(T2);
const n1 = m2b.tickets.find((x) => x.seat_codes.join() === 'A5');
const n2 = m2b.tickets.find((x) => x.seat_codes.join() === 'A6');
ok(r.s === 200 && n1 && n2 && n1.group_ticket_id != null && n1.group_ticket_id === n2.group_ticket_id, 'chuyển CẢ NHÓM sang phơi khác: các vé mới lập MỘT nhóm mới (C8)', { n1, n2 });

// ---------- tìm kiếm ----------
r = await admin.get(`/booking/search?q=${encodeURIComponent('sửa khi bán')}`);
ok(r.s === 200 && r.j.length > 0 && r.j[0].ticket_no && Array.isArray(r.j[0].seat_codes), 'search theo tên có dấu / không phân biệt hoa thường', r);
r = await admin.get(`/booking/search?q=${encodeURIComponent('sua khi ban')}`);
ok(r.s === 200 && r.j.length > 0, 'search theo tên KHÔNG DẤU (B14)', r);
r = await admin.get(`/booking/search?q=${phone(1).slice(2, 9)}`);
ok(r.s === 200 && r.j.length > 0, 'search theo SĐT', r);
r = await admin.get(`/booking/search?q=${H.ticket_no}`);
ok(r.s === 200 && r.j.some((x) => x.ticket_no === H.ticket_no), 'search theo mã vé', r);
ok((await admin.get('/booking/search?q=a')).j.length === 0, 'search < 2 ký tự → rỗng');

// ---------- lịch sử (B33, B34) ----------
const hq = (q = '') => admin.get(`/booking/history?page=1&page_size=15${q}`);
r = await hq();
ok(r.s === 200 && Array.isArray(r.j.items) && typeof r.j.total === 'number' && r.j.total > 0, 'history: { items, total }', r);
const it = r.j.items[0];
ok(it.ticket_no && it.trip_name && it.depart_date && it.booked_by_name && Array.isArray(it.seat_codes) && 'sold_by_name' in it && 'acted_at' in it, 'history: cột bản chụp + phơi hiện tại + người đặt / bán', it);
ok(r.j.items.every((x) => x.status === 'hold' || x.status === 'sold'), 'history chỉ có vé hold / sold (C22)');
const times = r.j.items.map((x) => Date.parse(x.acted_at));
ok(times.every((v, i) => i === 0 || times[i - 1] >= v), 'history sắp acted_at giảm dần');
ok(r.j.items.filter((x) => x.status === 'hold').every((x) => !x.sold_by_name), 'vé hold: người bán trống (B34)');
r = await hq(`&q=${encodeURIComponent('sua khi ban')}`);
ok(r.s === 200 && r.j.items.length > 0 && r.j.items.every((x) => /s[uư]a khi b/i.test((x.customer_name ?? '').normalize('NFD').replace(/[̀-ͯ]/g, ''))), 'history lọc tên không dấu', r.j.items?.map((x) => x.customer_name));
r = await hq(`&date=${T1.depart_date}`);
ok(r.s === 200 && r.j.items.length > 0 && r.j.items.every((x) => x.depart_date === T1.depart_date), 'history lọc theo ngày đi', r);
r = await hq(`&route_id=${route.id}&direction_id=${dir.id}`);
ok(r.s === 200, 'history lọc hướng / tuyến');
r = await hq('&hour=morning');
ok(r.s === 200 && r.j.items.every((x) => Number(x.depart_time.slice(0, 2)) < 12), 'history lọc khung giờ sáng', r.j.items?.map((x) => x.depart_time));
r = await hq('&hour=evening');
ok(r.s === 200 && r.j.items.every((x) => Number(x.depart_time.slice(0, 2)) >= 18), 'history lọc khung giờ tối');
r = await hq('&staff_id=khong-phai-uuid');
ok(r.s === 422, 'staff_id sai → 422');
const f = (await admin.get('/booking/history/filters')).j;
ok(f.directions.length > 0 && f.routes.length > 0 && Array.isArray(f.staff) && f.staff.length > 0 && f.stations.length > 0 && !f.stations.some((s) => s.name === 'Admin'), 'history/filters', f);
r = await hq(`&staff_id=${f.staff[0].id}`);
ok(r.s === 200 && r.j.total > 0, 'history lọc theo nhân viên (khớp người đặt HOẶC bán)', r);
r = await hq(`&station_id=${f.stations[0].id}`);
ok(r.s === 200, 'history lọc theo trạm');
r = await admin.get('/booking/history?page=2&page_size=2');
ok(r.s === 200 && r.j.items.length <= 2, 'history phân trang');
r = await admin.get('/booking/history/cancellations?page=1&page_size=10');
ok(r.s === 200 && r.j.total > 0 && r.j.items[0].seat_code && r.j.items[0].reason && r.j.items[0].cancelled_by_name && r.j.items[0].trip_name && 'ticket_no' in r.j.items[0], 'history/cancellations (ghế hủy mọi phơi)', r.j.items?.[0]);
r = await admin.get('/booking/history/cancellations?q=' + encodeURIComponent('Tên chung'));
ok(r.s === 200, 'ghế hủy lọc theo chữ');

// ---------- nối với Phơi xe (ERD_Phoi quy tắc 3, 9) ----------
const adminTrips = (await admin.get(`/admin/trips?from=${T1.depart_date}&to=${T1.depart_date}`)).j;
const at1 = adminTrips.find((x) => x.id === T1.id);
ok(at1.seat_total > 0 && at1.seat_empty < at1.seat_total, 'Phơi xe: seat_empty trừ ghế đã có vé', { total: at1.seat_total, empty: at1.seat_empty });
r = await admin.post(`/admin/trips/${T1.id}/cancel`, { cancel_reason_id: 4, cancel_note: null });
ok(r.s === 409 && code(r) === 'TRIP_HAS_TICKETS', 'hủy phơi còn vé → 409 TRIP_HAS_TICKETS', r);

// ---------- khóa sau khởi hành (B12): sau khởi hành chỉ ghi được TRONG Re-open, KỂ CẢ admin (ERD_KetPhoi); phơi hủy: ai cũng bị khóa (quyết định 23) ----------
const dep0 = (await admin.get(`/booking/trips?date=${day(-1)}`)).j.find((x) => x.status === 'departed');
if (dep0) ok(dep0.sell_locked === true, 'admin gốc cũng bị khóa sau khởi hành chưa Re-open (sell_locked = true)', dep0);
const cancelledTrip = (await admin.get(`/booking/trips?date=${day(1)}`)).j.find((x) => x.status === 'cancelled');
if (cancelledTrip) {
  ok(cancelledTrip.sell_locked === true, 'phơi hủy: sell_locked = true kể cả admin', cancelledTrip);
  bad = await book(cancelledTrip, ['A1']);
  ok(bad.s === 409 && code(bad) === 'TRIP_LOCKED', 'đặt vé vào phơi hủy → 409 TRIP_LOCKED (quyết định 23)', bad);
}

// ---------- nhân viên thường: khóa sau khởi hành, trạm ----------
const staff = new Client();
// Tài khoản demo mới seed bị bắt đổi mật khẩu: đổi một lần (chỉ chạy trên DB TEST nhân bản) rồi dùng mật khẩu mới.
const NEW_PW = 'BookingTest9x';
r = await staff.post('/auth/login', { username: 'an.tongdai', password: NEW_PW });
if (r.s !== 200) {
  r = await staff.post('/auth/login', { username: 'an.tongdai', password: process.env.DEMO_PASSWORD ?? 'Demo12345' });
  if (r.s === 200 && r.j?.user?.must_change_password) {
    await staff.post('/auth/change-password', { current_password: process.env.DEMO_PASSWORD ?? 'Demo12345', new_password: NEW_PW });
    r = await staff.post('/auth/login', { username: 'an.tongdai', password: NEW_PW });
  }
}
const staffLogin = r;
if (r.s === 200 && !r.j?.user?.must_change_password) {
  ok((await staff.get('/booking/settings')).s === 200, 'nhân viên thường đọc được settings');
  const sTrips = (await staff.get(`/booking/trips?date=${day(-1)}`)).j ?? [];
  const dep = sTrips.find((x) => x.status === 'departed');
  if (dep) {
    ok(dep.sell_locked === true, 'nhân viên thường: phơi đã khởi hành chưa Re-open → sell_locked (B12)', dep);
    bad = await staff.post('/booking/tickets', { trip_id: dep.id, seat_codes: ['A17'], ...form({ phone: phone(12) }), deposit: null, rebook: false });
    ok(bad.s === 409 && code(bad) === 'TRIP_LOCKED', 'nhân viên thường đặt vé phơi đã khởi hành → 409 TRIP_LOCKED', bad);
  }
  const reo = sTrips.find((x) => x.status === 'reopened');
  if (reo) {
    ok(reo.sell_locked === false, 'phơi đang Re-open: cho ghi vé (B12)', reo);
    const free = (await staff.get(`/booking/trips/${reo.id}/seat-map`)).j.seats.find((s) => !s.is_hidden && s.ticket_id == null);
    r = await staff.post('/booking/tickets', { trip_id: reo.id, seat_codes: [free.seat_code], ...form({ phone: phone(13) }), deposit: null, rebook: false });
    ok(r.s === 201, 'đặt vé phơi đang Re-open', r);
    const nm = (await staff.get(`/booking/trips/${reo.id}/seat-map`)).j;
    ok(nm.tickets.find((x) => x.ticket_id === r.j?.ticket_id), 'vé tạo lúc Re-open hiện trên sơ đồ');
    if (r.s === 201) await staff.post(`/booking/trips/${reo.id}/cancel-seats`, { seat_codes: [free.seat_code], reason: 'Dọn test', refund: null });
  }
  const hist = (await staff.get('/booking/history?page=1&page_size=5')).j;
  ok(hist.items.length > 0 && hist.items.every((x) => x.booked_station_name), 'history của nhân viên thường: giới hạn theo trạm, có vé của trạm mình', hist.items.length);
  bad = await staff.get('/booking/history?station_id=99999999');
  ok(bad.s === 403, 'lọc trạm ngoài phạm vi → 403', bad);
  // Trả tài khoản demo về trạng thái seed (admin đặt lại mật khẩu → bị bắt đổi mật khẩu) để các sweep khác (hr-sweep) không lệch.
  const uid = staffLogin.j.user.user_id;
  const rs = await admin.patch(`/admin/users/${uid}`, { password: process.env.DEMO_PASSWORD ?? 'Demo12345' });
  ok(rs.s === 200, 'đặt lại mật khẩu tài khoản demo về trạng thái seed', rs);
} else console.log('(bỏ qua phần nhân viên thường: không đăng nhập được an.tongdai —', r.s, JSON.stringify(r.j)?.slice(0, 120), ')');

// ---------- dọn: hủy hết vé còn lại để phơi test không còn vé ----------
for (const T of [T1, T2]) {
  const mm = await map(T);
  const left = mm.seats.filter((s) => s.ticket_id != null).map((s) => s.seat_code);
  if (left.length) {
    const cr = await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: left, reason: 'Dọn test', refund: null });
    ok(cr.s === 200, `dọn vé phơi test ${T.id}`, cr);
  }
  const cc = await admin.post(`/admin/trips/${T.id}/cancel`, { cancel_reason_id: 4, cancel_note: 'dọn test' });
  ok(cc.s === 200, `hủy phơi test ${T.id} sau khi hết vé`, cc);
}

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
