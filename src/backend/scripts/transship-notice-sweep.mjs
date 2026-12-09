// Quét riêng THÔNG BÁO Phòng vé của Trung chuyển (ERD_Trungchuyen TC-20): ai tạo, ai thấy, đóng theo từng người, phạm vi trạm, chặng trả, chuỗi chuyển / đổi chỉ định / hủy vé,
// bản chụp nội dung không đổi, thứ tự, quyền. Bổ sung cho transship-sweep.mjs / transship-edge-sweep.mjs. Chạy trên DB TEST nhân bản:
//   API=http://localhost:8091/api npm run test:transship-notice
const B = process.env.API ?? 'http://localhost:8091/api';
if (/:8080/.test(B)) { console.log('Từ chối chạy trên cổng 8080 (DB thật).'); process.exit(1); }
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
}
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6);
let ph = 0;
const phone = () => `09${sfx}${String(++ph).padStart(2, '0')}`.slice(0, 10);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

// ---------- tham chiếu ----------
const [dirs, routes, stations, vtypes, etypes] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'employee-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const stOther = stations.find((s) => s.active && s.id !== stFrom?.id && s.id !== stTo?.id);
const type = vtypes.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const driverType = etypes.find((t) => t.code === 'shuttle_driver');
// Bán vé cần phơi đã có xe (NO_VEHICLE): xe cùng loại cho phơi test.
const tripVeh = ((await admin.get('/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === type.id);
if (!tripVeh) { console.log('thiếu xe cùng loại với loại xe test'); process.exit(1); }
const mkTrip = async (n) => (await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '06:00', vehicle_type_id: type.id, name: `Phơi thông báo ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: day(40 + Math.floor(Math.random() * 600)), vehicle_id: tripVeh.id, driver_id: null, helper_id: null })).j;
const [T1, T2, T3] = [await mkTrip(1), await mkTrip(2), await mkTrip(3)];
const freeSeats = async (t, n) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j.seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, n).map((s) => s.seat_code);

// ---------- tài khoản: tổng đài (không assign) tại stFrom; hai điều hành tại stFrom; một điều hành tại stOther ----------
const emp = (typeId, name, st) => ({ employee_type_id: typeId, full_name: `${name} ${sfx}`, phone_number: '0909111222', email: null, address: null, license: null, license_expiry: null, hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [st.id], primary_station_id: st.id, region_keys: [], reason: null });
const mkType = async (name, permissions) => (await admin.post('/admin/employee-types', { name: `${name} ${sfx}`, requires_license: false, is_active: true, note: null, permissions, grantable_permissions: [] })).j;
const tCall = await mkType('tb_goi', ['transship_pickup', 'sell_ticket', 'cancel_sold_ticket']);
const tDisp = await mkType('tb_dieuhanh', ['transship_assign']);
const mkUser = async (label, typeId, st) => {
  const e = (await admin.post('/admin/employees', emp(typeId, label, st))).j;
  const username = `${label}${sfx}`.toLowerCase().slice(0, 20);
  ok((await admin.post('/admin/users', { employee_id: e.id, username, password: 'Pass12345' })).s === 201, `tạo tài khoản ${label}`);
  const c = new Client();
  await c.post('/auth/login', { username, password: 'Pass12345' });
  await c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
  await c.post('/auth/logout', {}); // một tài khoản một phiên: đăng xuất trước khi đăng nhập lại bằng mật khẩu mới
  ok((await c.post('/auth/login', { username, password: 'Pass54321' })).s === 200, `đăng nhập ${label}`);
  c.relogin = async () => { await c.post('/auth/login', { username, password: 'Pass54321' }); return c; }; // cùng thiết bị (còn cookie) đăng nhập lại được; thiết bị khác sẽ bị 409 vì một tài khoản một phiên
  return c;
};
const call = await mkUser('tongdai', tCall.id, stFrom);
const dA1 = await mkUser('dieuhanha1', tDisp.id, stFrom);
const dA2 = await mkUser('dieuhanha2', tDisp.id, stFrom);
const dB = await mkUser('dieuhanhb', tDisp.id, stOther);

const notices = async (c) => (await c.get('/transship/notices')).j ?? [];
const T0 = Date.now() - 5000; // chỉ tính thông báo do LẦN CHẠY NÀY tạo (lần chạy trước để lại thông báo cùng nội dung chưa đóng)
const mine = (list, text) => list.filter((n) => n.note_snapshot === text && Date.parse(n.created_at) >= T0);
const tgtP = (pid, leg = 'pickup') => ({ ticket_id: null, pickup_request_id: pid, leg });
const tgtT = (id, leg) => ({ ticket_id: id, pickup_request_id: null, leg });
const note = (c, t, text) => c.patch('/transship/legs/office-note', { ...t, office_note: text });
const info = (o = {}) => ({ customer_name: `Khách TB ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Trung chuyển', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: '88 Hậu Giang, Q6', dropoff_address: 'Chợ Tân Châu', has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 270000, is_double_seat: false, zero_price_reason: null, ...o });

// =====================================================================================================================
console.log('\n== N1. ai thấy thông báo (quyền + phạm vi trạm)');
const P = (await call.post('/transship/pickups', { customer_name: `Khách TB ${sfx}`, phone: phone(), phone_extra: [], ticket_count: 1, pickup_date: day(0), from_station_id: stFrom.id, pickup_address: '12 Lê Lợi, Q1', to_station_id: stTo.id, dropoff_address: null, note: null })).j.pickup_request_id;
ok((await note(call, tgtP(P), 'N1 v1')).s === 200, 'tổng đài ghi ghi chú Phòng vé');
for (const [label, c, want] of [['điều hành cùng trạm A1', dA1, true], ['điều hành cùng trạm A2', dA2, true], ['điều hành TRẠM KHÁC', dB, false], ['admin (mọi trạm)', admin, true], ['tổng đài (không có transship_assign)', call, false]]) {
  ok((mine(await notices(c), 'N1 v1').length === 1) === want, `${label}: ${want ? 'thấy' : 'KHÔNG thấy'} thông báo`, await notices(c));
}
ok((await note(dA1, tgtP(P), 'điều hành tự ghi')).s === 200 && mine(await notices(dA2), 'điều hành tự ghi').length === 0, 'điều hành ghi ghi chú → KHÔNG sinh thông báo (TC-20 dạng 2)');
ok((await call.post(`/transship/notices/${(await notices(dA1))[0]?.notice_id ?? 1}/dismiss`)).s === 403, 'tổng đài (không có transship_assign) đóng thông báo → 403');

console.log('\n== N2. đóng theo TỪNG NGƯỜI');
const n1 = mine(await notices(dA1), 'N1 v1')[0];
ok((await dA1.post(`/transship/notices/${n1.notice_id}/dismiss`)).s === 200, 'A1 đóng thông báo');
ok(mine(await notices(dA1), 'N1 v1').length === 0, 'A1 không còn thấy');
ok(mine(await notices(dA2), 'N1 v1').length === 1 && mine(await notices(admin), 'N1 v1').length === 1, 'A2 và admin VẪN thấy (đóng riêng từng người)');
const a1again = await dA1.relogin();
ok(mine(await notices(a1again), 'N1 v1').length === 0, 'A1 đăng nhập lại (phiên mới) vẫn không thấy — đóng được lưu ở DB, không ở trình duyệt');
ok((await dA2.post(`/transship/notices/${n1.notice_id}/dismiss`)).s === 200 && mine(await notices(dA2), 'N1 v1').length === 0, 'A2 đóng xong cũng hết');
ok((await dB.post(`/transship/notices/${n1.notice_id}/dismiss`)).s === 200, 'đóng thông báo ngoài phạm vi trạm vẫn không lỗi (không lộ thông tin)');

console.log('\n== N3. bản chụp nội dung + thứ tự (mới nhất trước)');
await note(call, tgtP(P), 'N3 v2');
await note(call, tgtP(P), 'N3 v3');
let list = await notices(dA2);
const idxV3 = list.findIndex((n) => n.note_snapshot === 'N3 v3'), idxV2 = list.findIndex((n) => n.note_snapshot === 'N3 v2');
ok(idxV3 >= 0 && idxV2 > idxV3, 'mỗi lần sửa là thông báo MỚI, mới nhất đứng trước', list.map((n) => n.note_snapshot));
ok(mine(list, 'N1 v1').length === 0 && list.every((n) => n.note_snapshot !== 'điều hành tự ghi'), 'thông báo cũ đã đóng không quay lại; ghi chú điều hành không thành thông báo');
ok(list.every((n) => n.notice_id > 0 && n.row_key && n.leg && n.created_at && 'phone' in n), 'mỗi thông báo đủ trường notice_id / row_key / leg / phone / note_snapshot / created_at');

console.log('\n== N4. thông báo của CHẶNG TRẢ và chặng đón của vé');
const s1 = await freeSeats(T1, 4);
const tk = await call.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: [s1[0]], ...info({ phone: phone() }), payment_method: 'Tiền mặt', rebook: false });
ok(tk.s === 201, 'tổng đài bán vé Trung chuyển (có điểm trả)', tk);
const TK = tk.j.ticket_id;
ok((await note(call, tgtT(TK, 'dropoff'), 'N4 trả')).s === 200 && (await note(call, tgtT(TK, 'pickup'), 'N4 đón')).s === 200, 'ghi ghi chú cho cả chặng trả và chặng đón của vé');
list = await notices(dA1);
const nd = mine(list, 'N4 trả')[0], np = mine(list, 'N4 đón')[0];
ok(nd?.leg === 'dropoff' && nd.row_key === `T:${TK}` && np?.leg === 'pickup' && np.row_key === `T:${TK}`, 'hai thông báo: đúng chặng (dropoff / pickup), cùng row_key vé', { nd, np });
ok(mine(await notices(dB), 'N4 trả').length === 0, 'điều hành trạm khác không thấy thông báo của vé');

console.log('\n== N5. chuỗi chuyển vé: thông báo luôn nhảy tới vé MỚI NHẤT');
const s2 = await freeSeats(T2, 2), s3 = await freeSeats(T3, 2);
let r1 = await call.post(`/booking/trips/${T1.id}/transfer`, { seat_codes: [s1[0]], to_trip_id: T2.id, to_seat_codes: [s2[0]], scope: 'ticket', reason: null });
ok(r1.s === 200, 'chuyển vé T1 → T2', r1);
const t2Row = (await admin.get('/transship/rows?date=all')).j.find((x) => x.trip_id === T2.id && x.phone === tk.j && false) ?? (await admin.get('/transship/rows?date=all')).j.find((x) => x.trip_id === T2.id && x.pickup_address === '88 Hậu Giang, Q6');
const id2 = t2Row?.ticket_id;
ok(id2 && id2 !== TK, 'có vé mới sau chuyển', t2Row?.key);
ok(mine(await notices(dA1), 'N4 đón')[0]?.row_key === `T:${id2}`, 'thông báo nhảy theo vé sau chuyển lần 1', mine(await notices(dA1), 'N4 đón'));
let r2 = await call.post(`/booking/trips/${T2.id}/transfer`, { seat_codes: [s2[0]], to_trip_id: T3.id, to_seat_codes: [s3[0]], scope: 'ticket', reason: null });
const id3 = (await admin.get('/transship/rows?date=all')).j.find((x) => x.trip_id === T3.id && x.pickup_address === '88 Hậu Giang, Q6')?.ticket_id;
ok(r2.s === 200 && id3 && mine(await notices(dA1), 'N4 đón')[0]?.row_key === `T:${id3}` && mine(await notices(dA1), 'N4 trả')[0]?.row_key === `T:${id3}`, 'chuyển lần 2: cả hai thông báo nhảy theo vé mới nhất', { id2, id3 });
const cx = await call.post(`/booking/trips/${T3.id}/cancel-seats`, { seat_codes: [s3[0]], reason: 'Hủy cuối chuỗi', refund: { amount: 270000, method: 'Tiền mặt' } });
ok(cx.s === 200 && mine(await notices(dA1), 'N4 đón').length === 1, 'vé cuối chuỗi bị hủy: thông báo vẫn còn (không biến mất, không lỗi)', cx);

console.log('\n== N6. khách Rước liền: chỉ định xe rồi hủy → thông báo đi theo');
const P2 = (await call.post('/transship/pickups', { customer_name: `Khách TB2 ${sfx}`, phone: phone(), phone_extra: [], ticket_count: 1, pickup_date: day(0), from_station_id: stFrom.id, pickup_address: '1 Nguyễn Huệ', to_station_id: stTo.id, dropoff_address: null, note: null })).j.pickup_request_id;
await note(call, tgtP(P2), 'N6 ghi chú');
ok(mine(await notices(dA1), 'N6 ghi chú')[0]?.row_key === `P:${P2}`, 'khách chờ: row_key = P:id');
const seatN6 = (await freeSeats(T1, 3))[1];
const asg = await admin.post(`/transship/pickups/${P2}/assign`, { trip_id: T1.id, seat_codes: [seatN6], unit_price: 280000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', expect_ticket_id: null });
ok(asg.s === 200 && mine(await notices(dA1), 'N6 ghi chú')[0]?.row_key === `T:${asg.j.ticket_id}`, 'sau chỉ định xe: row_key = T:vé', asg.j);
await admin.post(`/booking/trips/${T1.id}/cancel-seats`, { seat_codes: [seatN6], reason: 'N6 hủy', refund: { amount: 280000, method: 'Tiền mặt' } });
ok(mine(await notices(dA1), 'N6 ghi chú')[0]?.row_key === `P:${P2}`, 'hủy hết ghế → khách về hàng chờ → row_key quay lại P:id (TC-20)');
ok(mine(await notices(admin), 'N6 ghi chú')[0]?.row_key === `P:${P2}`, 'admin thấy cùng kết quả');

console.log('\n== N7. ca lỗi');
ok((await dA1.post('/transship/notices/0/dismiss')).s === 404 && (await dA1.post('/transship/notices/abc/dismiss')).s === 404 && (await dA1.post('/transship/notices/99999999/dismiss')).s === 404, 'đóng thông báo id 0 / chữ / không tồn tại → 404');
ok((await note(call, tgtP(P), 'x'.repeat(1001))).s === 422, 'ghi chú 1001 ký tự → 422, không sinh thông báo');
const before = (await notices(dA1)).length;
await note(call, tgtP(P), '   ');
ok((await notices(dA1)).length === before, 'ghi chú chỉ khoảng trắng (xóa) → không sinh thông báo');
const anon = new Client();
ok((await anon.get('/transship/notices')).s === 401 && (await anon.post('/transship/notices/1/dismiss')).s === 401, 'chưa đăng nhập → 401');
const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => note(call, tgtP(P2), `N7 song song ${i}`)));
ok(burst.every((x) => x.s === 200) && (await notices(dA1)).filter((n) => n.note_snapshot.startsWith('N7 song song') && Date.parse(n.created_at) >= T0).length === 8, '8 ghi chú song song → đúng 8 thông báo');

console.log(`\ntransship-notice-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
