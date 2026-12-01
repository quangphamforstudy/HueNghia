// Quét API cài đặt đặt vé + Admin > Danh sách vé / Khách hàng / dòng thời gian vé (Plan/ERD_DatVe B14, B16, B26, B29, B33).
// Cần backend đang chạy + DB đã seed (có vé mẫu của db:seed). Chạy: API=http://localhost:8091/api npm run test:ticket-admin (nên dùng DB TEST nhân bản).
// Test có sửa cài đặt (bắt buộc tên, kiểm quyền) nhưng luôn trả về giá trị ban đầu ở cuối bài.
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

// ---------- chưa đăng nhập / không đủ quyền ----------
const anon = new Client();
for (const p of ['ticket-settings', 'tickets', 'customers', 'tickets/1/timeline', 'customers/1']) ok((await anon.get('/admin/' + p)).s === 401, `401 khi chưa đăng nhập GET /admin/${p}`);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// nhân viên thường (loại tổng đài: chỉ book_ticket) → không có khóa xem, không sửa được cài đặt
const staff = new Client();
const NEW_PW = 'BookingTest9x';
r = await staff.post('/auth/login', { username: 'an.tongdai', password: NEW_PW });
let staffId = null;
if (r.s !== 200) {
  r = await staff.post('/auth/login', { username: 'an.tongdai', password: process.env.DEMO_PASSWORD ?? 'Demo12345' });
  if (r.s === 200 && r.j?.user?.must_change_password) {
    staffId = r.j.user.user_id;
    await staff.post('/auth/change-password', { current_password: process.env.DEMO_PASSWORD ?? 'Demo12345', new_password: NEW_PW });
    r = await staff.post('/auth/login', { username: 'an.tongdai', password: NEW_PW });
  }
}
if (r.s === 200 && !r.j?.user?.must_change_password) {
  staffId = r.j.user.user_id;
  for (const p of ['tickets', 'customers', 'tickets/1/timeline', 'customers/1']) ok((await staff.get('/admin/' + p)).s === 403, `nhân viên không có khóa xem → 403 GET /admin/${p}`);
  ok((await staff.get('/admin/ticket-settings')).s === 403, 'nhân viên thường không đọc được cài đặt đặt vé → 403');
  ok((await staff.patch('/admin/ticket-settings', { require_name: true })).s === 403, 'nhân viên thường không sửa được cài đặt đặt vé → 403');
}

// ---------- cài đặt ----------
r = await admin.get('/admin/ticket-settings');
ok(r.s === 200 && typeof r.j.require_phone === 'boolean' && typeof r.j.require_name === 'boolean' && typeof r.j.permission_enforced === 'boolean' && r.j.history_retention_years >= 3, 'GET ticket-settings: 4 giá trị', r);
const orig = r.j;
ok((await admin.patch('/admin/ticket-settings', { history_retention_years: 2 })).s === 422, 'giữ lịch sử < 3 năm → 422 (C23)');
ok((await admin.patch('/admin/ticket-settings', { history_retention_years: 'ba' })).s === 422, 'số năm sai kiểu → 422');
ok((await admin.patch('/admin/ticket-settings', { require_name: 'có' })).s === 422, 'cờ sai kiểu → 422');
r = await admin.patch('/admin/ticket-settings', {});
ok(r.s === 200 && r.j.require_name === orig.require_name, 'PATCH rỗng không đổi gì', r);
r = await admin.patch('/admin/ticket-settings', { history_retention_years: orig.history_retention_years + 1 });
ok(r.s === 200 && r.j.history_retention_years === orig.history_retention_years + 1, 'sửa số năm giữ lịch sử', r);
await admin.patch('/admin/ticket-settings', { history_retention_years: orig.history_retention_years });

// hiệu lực của cài đặt: bắt buộc tên (B29) → đặt vé thiếu tên bị từ chối
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);
const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
// Bán vé cần phơi đã có xe (NO_VEHICLE): xe cùng loại cho phơi test.
const tripVeh = ((await admin.get('/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === type.id);
if (!tripVeh) { console.log('thiếu xe cùng loại với loại xe test'); process.exit(1); }
const trip = (await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '05:00', vehicle_type_id: type.id, name: `Phơi admin vé ${sfx}`, note: null, pickup_station_ids: [], depart_date: day(40 + Math.floor(Math.random() * 300)), vehicle_id: tripVeh.id, driver_id: null, helper_id: null })).j;
const form = (o = {}) => ({
  customer_name: null, phone: `09${sfx}1`.slice(0, 10), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name,
  pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 200000, is_double_seat: false, zero_price_reason: null, ...o,
});
await admin.patch('/admin/ticket-settings', { require_name: true });
r = await admin.post('/booking/tickets', { trip_id: trip.id, seat_codes: ['A1'], ...form(), deposit: null, rebook: false });
ok(r.s === 422, 'bật bắt buộc tên → đặt vé thiếu tên bị từ chối (B29)', r);
await admin.patch('/admin/ticket-settings', { require_name: false });
r = await admin.post('/booking/tickets', { trip_id: trip.id, seat_codes: ['A1'], ...form(), deposit: null, rebook: false });
ok(r.s === 201, 'tắt bắt buộc tên → đặt được', r);
const T1 = r.j;
await admin.patch('/admin/ticket-settings', { require_phone: false });
r = await admin.post('/booking/tickets', { trip_id: trip.id, seat_codes: ['A2'], ...form({ phone: '' }), deposit: null, rebook: false });
const noPhone = r.j;
ok(r.s === 201, 'tắt bắt buộc SĐT → đặt vé không SĐT được; vé không tạo khách (B14)', r);
await admin.patch('/admin/ticket-settings', { require_phone: orig.require_phone });

// bật kiểm quyền có điều kiện (ERD F32): chỉ bật được khi đã có loại nhân viên có quyền đặt / bán vé; kiểm tra hiệu lực
r = await admin.patch('/admin/ticket-settings', { permission_enforced: true });
ok(r.s === 200 || (r.s === 409 && code(r) === 'NO_TICKET_PERMISSION'), 'bật kiểm quyền: được (đã có loại có quyền) hoặc 409 NO_TICKET_PERMISSION', r);
if (r.s === 200 && staffId) {
  const s2 = await staff.post('/booking/tickets/sell', { trip_id: trip.id, seat_codes: ['A3'], ...form({ customer_name: 'x' }), payment_method: 'Tiền mặt' });
  ok(s2.s === 403, 'kiểm quyền bật: nhân viên chỉ có book_ticket bán vé → 403', s2);
  // Giá chỉ bị khóa khi cặp trạm CÓ giá trong bảng giá (B16); phơi test dùng trạm có thể chưa có giá → giá 0đ luôn cần change_price.
  const s3 = await staff.post('/booking/tickets', { trip_id: trip.id, seat_codes: ['A3'], ...form({ customer_name: 'x', unit_price: 0, zero_price_reason: 'x' }), deposit: null, rebook: false });
  ok(s3.s === 403, 'kiểm quyền bật: giá 0đ không có change_price → 403', s3);
  if (s3.s === 201) await admin.post(`/booking/trips/${trip.id}/cancel-seats`, { seat_codes: ['A3'], reason: 'dọn', refund: null });
}
await admin.patch('/admin/ticket-settings', { permission_enforced: orig.permission_enforced });
r = await admin.get('/admin/ticket-settings');
ok(r.j.require_phone === orig.require_phone && r.j.require_name === orig.require_name && r.j.permission_enforced === orig.permission_enforced && r.j.history_retention_years === orig.history_retention_years, 'cài đặt đã trả về giá trị ban đầu', r.j);

// ---------- danh sách vé ----------
const tickets = (q = '') => admin.get(`/admin/tickets${q}`);
r = await tickets();
ok(r.s === 200 && Array.isArray(r.j.items) && r.j.total > 0, 'GET /admin/tickets: { items, total }', r);
const it = r.j.items[0];
ok(it.ticket_no && it.status && Array.isArray(it.seat_codes) && 'total_amount' in it && 'paid_amount' in it && 'remaining_amount' in it && it.trip_name && it.depart_date && it.booked_by_name && it.sold_by_name && it.booked_station_name && 'commission_amount' in it, 'mỗi vé: số tiền v_ticket, phơi, người đặt / bán, trạm, hoa hồng', it);
ok(r.j.items.every((x) => x.status === 'hold' || x.status === 'sold'), 'mặc định chỉ vé còn hiệu lực (hold, sold)');
r = await tickets('?status=cancelled');
ok(r.s === 200 && r.j.items.every((x) => x.status === 'cancelled'), 'lọc status = cancelled');
r = await tickets('?status=all');
ok(r.s === 200 && r.j.total >= (await tickets()).j.total, 'status = all gồm cả vé hủy / chuyển');
r = await tickets(`?trip_id=${trip.id}`);
ok(r.s === 200 && r.j.total === 2 && r.j.items.every((x) => x.trip_id === trip.id), 'lọc theo phơi', r);
r = await tickets(`?q=${T1.ticket_no}`);
ok(r.s === 200 && r.j.items.some((x) => x.ticket_no === T1.ticket_no), 'tìm theo mã vé');
r = await tickets(`?q=${encodeURIComponent('tran thi mai')}`);
ok(r.s === 200 && r.j.items.length > 0 && r.j.items.every((x) => (x.customer_name ?? '').includes('Mai')), 'tìm tên KHÔNG DẤU', r.j.items?.map((x) => x.customer_name));
r = await tickets('?q=0912345678');
ok(r.s === 200 && r.j.items.length > 0, 'tìm theo SĐT');
r = await tickets('?guest_type=' + encodeURIComponent('Rước đường'));
ok(r.s === 200 && r.j.items.length > 0 && r.j.items.every((x) => x.guest_type === 'Rước đường'), 'lọc loại khách');
ok((await tickets('?guest_type=La')).s === 422, 'loại khách lạ → 422');
r = await tickets('?agent_id=1');
ok(r.s === 200, 'lọc đại lý');
const withAgent = (await tickets('?status=all&page_size=100')).j.items.find((x) => x.agent_id);
if (withAgent) ok(withAgent.commission_amount === (withAgent.status === 'hold' || withAgent.status === 'sold' ? Math.round((withAgent.total_amount * (withAgent.agent_commission_rate ?? 0)) / 100) : 0), 'hoa hồng = round(tổng tiền vé × tỷ lệ chụp / 100), chỉ vé còn hiệu lực (quyết định 19)', withAgent);
r = await tickets(`?date_from=${trip.depart_date}&date_to=${trip.depart_date}`);
ok(r.s === 200 && r.j.items.length > 0 && r.j.items.every((x) => x.depart_date === trip.depart_date), 'lọc theo ngày đi');
ok((await tickets('?date_from=abc')).s === 422, 'ngày sai → 422');
ok((await tickets('?staff_id=khong-uuid')).s === 422, 'nhân viên sai → 422');
ok((await tickets('?station_id=0')).s === 422, 'trạm sai → 422');
r = await tickets('?page=2&page_size=3');
ok(r.s === 200 && r.j.items.length <= 3, 'phân trang');
const noPhoneRow = (await tickets(`?trip_id=${trip.id}`)).j.items.find((x) => x.ticket_id === noPhone.ticket_id);
ok(noPhoneRow && noPhoneRow.customer_id === null && noPhoneRow.customer_code === null, 'vé không SĐT: customer_id NULL, không tạo khách (B14)', noPhoneRow);
const t1Row = (await tickets(`?trip_id=${trip.id}`)).j.items.find((x) => x.ticket_id === T1.ticket_id);
ok(t1Row && t1Row.customer_code && /^KH\d{4,}$/.test(t1Row.customer_code), 'vé có SĐT: gắn mã khách KHxxxx', t1Row);

// ---------- dòng thời gian của vé ----------
await admin.patch(`/booking/tickets/${T1.ticket_id}`, { ...form({ customer_name: 'Đổi tên lần 1', note: 'sửa' }), deposit_amount: 50000, deposit_method: 'Tiền mặt' });
await admin.post(`/booking/tickets/${T1.ticket_id}/sell`, { payment_method: 'Chuyển khoản' });
r = await admin.get(`/admin/tickets/${T1.ticket_id}/timeline`);
ok(r.s === 200 && r.j.versions.length === 3, 'timeline: book → edit → sell = 3 phiên bản', r.j?.versions?.map((v) => v.event_type));
const ev = r.j.versions.map((v) => v.event_type);
ok(ev.join() === 'book,edit,sell' && r.j.versions.map((v) => v.version_no).join() === '1,2,3', 'timeline đúng thứ tự version_no', ev);
const v2 = r.j.versions[1];
ok(v2.changed_fields.includes('customer_name') && v2.changed_fields.includes('note') && v2.customer_name === 'Đổi tên lần 1' && v2.acted_by_name && v2.acted_station_name, 'phiên bản sửa: changed_fields, tên mới, người / trạm thao tác', v2);
ok(r.j.versions[0].customer_name === null && r.j.versions[0].payment_kind === null, 'phiên bản đầu giữ tên cũ (rỗng)');
ok(r.j.versions[1].payment_kind === 'deposit' && r.j.versions[1].payment_amount === 50000, 'phiên bản sửa cọc: khoản deposit gây ra', r.j.versions[1]);
ok(r.j.versions[2].status === 'sold' && r.j.versions[2].paid_amount === r.j.versions[2].total_amount && r.j.versions[2].payment_kind === 'payment', 'phiên bản bán: sold, thu đủ, khoản payment', r.j.versions[2]);
ok((await admin.get('/admin/tickets/99999999/timeline')).s === 404, 'timeline vé không có → 404');
await admin.post(`/booking/trips/${trip.id}/cancel-seats`, { seat_codes: ['A1'], reason: 'Hủy để xem lịch sử', refund: { amount: 100000, method: 'Tiền mặt' } });
r = await admin.get(`/admin/tickets/${T1.ticket_id}/timeline`);
const last = r.j.versions.at(-1);
ok(last.event_type === 'cancel_seat' && last.status === 'cancelled' && last.cancelled_seat === 'A1' && last.cancel_reason === 'Hủy để xem lịch sử' && last.payment_kind === 'refund', 'phiên bản hủy: ghế hủy + lý do + refund', last);

// ---------- khách hàng ----------
r = await admin.get('/admin/customers?q=' + encodeURIComponent(t1Row.phone));
ok(r.s === 200 && Array.isArray(r.j.items) && r.j.total > 0, 'GET /admin/customers: { items, total }', r);
const c0 = r.j.items.find((x) => x.customer_code === t1Row.customer_code);
ok(c0 && c0.phone === t1Row.phone && 'tickets_count' in c0 && 'trips_count' in c0 && 'seats_count' in c0 && 'total_amount' in c0 && 'first_trip_date' in c0 && 'last_trip_date' in c0 && 'top_route' in c0, 'mỗi khách: số vé / chuyến / ghế, lần đầu / cuối, tuyến hay đi (dựng từ vé)', c0);
r = await admin.get('/admin/customers?q=' + encodeURIComponent('tran thi mai'));
const mai = r.j.items.find((x) => x.phone === '0912345678');
ok(r.s === 200 && mai && mai.tickets_count >= 2 && mai.seats_count >= 3 && mai.trips_count >= 1 && mai.top_route, 'tìm khách theo tên không dấu; Trần Thị Mai có 2 vé / 3 ghế', r.j.items);
r = await admin.get('/admin/customers?q=0912345678');
ok(r.s === 200 && r.j.items.length >= 1, 'tìm khách theo SĐT');
r = await admin.get(`/admin/customers/${mai.customer_id}`);
ok(r.s === 200 && r.j.customer_code === mai.customer_code && Array.isArray(r.j.tickets) && r.j.tickets.length >= 2 && r.j.tickets.every((x) => x.customer_id === mai.customer_id), 'GET /admin/customers/:id: khách + các vé', r.j?.tickets?.length);
ok((await admin.get('/admin/customers/99999999')).s === 404, 'khách không có → 404');
const cancelledOnly = (await admin.get(`/admin/customers/${t1Row.customer_id}`)).j;
ok(cancelledOnly.tickets_count === 0 && cancelledOnly.tickets.some((x) => x.status === 'cancelled'), 'vé hủy hết: không tính vào số vé của khách nhưng vẫn liệt kê trong chi tiết', cancelledOnly);

// ---------- dọn: hủy hết vé + phơi test; trả mật khẩu demo ----------
const m = (await admin.get(`/booking/trips/${trip.id}/seat-map`)).j;
const left = m.seats.filter((s) => s.ticket_id != null).map((s) => s.seat_code);
if (left.length) await admin.post(`/booking/trips/${trip.id}/cancel-seats`, { seat_codes: left, reason: 'Dọn test', refund: null });
ok((await admin.post(`/admin/trips/${trip.id}/cancel`, { cancel_reason_id: 4, cancel_note: 'dọn test' })).s === 200, 'hủy phơi test sau khi hết vé');
if (staffId) ok((await admin.patch(`/admin/users/${staffId}`, { password: process.env.DEMO_PASSWORD ?? 'Demo12345' })).s === 200, 'đặt lại mật khẩu tài khoản demo về trạng thái seed');

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
