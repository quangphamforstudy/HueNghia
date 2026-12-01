// Sweep bổ sung cho Kết phơi / Kết ca: vé đại lý không có dòng thu (O3), mốc shift_closing_start_at (S12), tranh chấp khóa FOR SHARE khi chụp số (P6),
// tải lớn có đo thời gian. Chạy trên DB DEMO nhân bản (scripts/make-demo-db.sh): API=http://localhost:8093/api TEST_DB=huenghia_roles node scripts/closing-extra-sweep.mjs
import { spawnSync } from 'node:child_process';
const B = process.env.API ?? 'http://localhost:8093/api';
const TEST_DB = process.env.TEST_DB ?? '';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 500) : '')); };
const times = new Map();
class Client {
  cookie = '';
  async call(method, path, body) {
    const t0 = performance.now();
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const text = await res.text();
    const ms = performance.now() - t0;
    const k = `${method} ${path.split('?')[0].replace(/\/\d+/g, '/:n')}`;
    (times.get(k) ?? times.set(k, []).get(k)).push(ms);
    let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* */ }
    return { s: res.status, j, ms };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b);
  patch = (p, b) => this.call('PATCH', p, b);
}
const code = (r) => r.j?.error?.code;
const sfx = Date.now().toString().slice(-5);
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
let pn = 0;
const phone = () => `09${sfx}${String(pn++).padStart(3, '0')}`.slice(0, 10);
const psql = (sql) => { const r = spawnSync('docker', ['exec', 'huenghia-db-1', 'psql', '-U', 'huenghia', '-d', TEST_DB, '-tA', '-c', sql], { encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() }; };

async function login(username, passwords) {
  const c = new Client();
  for (const p of passwords) {
    const r = await c.post('/auth/login', { username, password: p });
    if (r.s === 200) {
      if (r.j.user.must_change_password) { await c.post('/auth/change-password', { current_password: p, new_password: 'ExtraSweep9x' }); await c.post('/auth/login', { username, password: 'ExtraSweep9x' }); }
      return c;
    }
  }
  throw new Error('không đăng nhập được ' + username);
}
const admin = await login('admin', ['ExtraSweep9x', 'Admin12345']);
const seller = await login('hoa.phongve', ['Demo12345']);
const disp = await login('dieuphoi.xe', ['Demo12345']);
const frz = await login('truong.phoi', ['Demo12345']);
const reo = await login('reopen.nv', ['Demo12345']);
const [dirs, routes, stations, types, vehicles, emps] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employees'].map(async (p) => (await admin.get('/admin/' + p)).j));
const veh = vehicles.find((v) => v.is_active && types.find((t) => t.id === v.vehicle_type_id && t.scope === 'line' && t.is_passenger && t.default_layout_id != null));
const type = types.find((t) => t.id === veh.vehicle_type_id), driver = emps.find((e) => e.license), route = routes.find((x) => x.active), dir = dirs.find((d) => d.id === route.direction_id);
const stF = stations.find((s) => s.active && s.region_id === dir.from_region_id), stT = stations.find((s) => s.active && s.region_id === dir.to_region_id);
const agent = (await admin.get('/booking/agents')).j[0];
let tn = 0;
const mkTrip = async (time) => (await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stF.id, to_station_id: stT.id, depart_time: time, vehicle_type_id: type.id, name: `Extra ${sfx}-${tn++}`, note: null, pickup_station_ids: [], depart_date: day(400 + Math.floor(Math.random() * 600)), vehicle_id: veh.id, driver_id: driver.id, helper_id: null })).j;
const form = (o = {}) => ({ customer_name: 'Khách', phone: phone(), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stF.id, to_station_id: stT.id, first_stop: stF.name, last_stop: stT.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null, ...o });
const sell = (c, t, seats, o = {}, m = 'Tiền mặt') => c.post('/booking/tickets/sell', { trip_id: t.id, seat_codes: seats, ...form(o), payment_method: m, rebook: false });
const seatsOf = async (t) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra').map((s) => s.seat_code);
const rep = async (c, q = '') => (await c.get('/closing/shift/report' + q)).j;
const body = (o = {}) => ({ actual_cash: 0, actual_transfer: 0, expenses: [], note: '', on_behalf_of_user_id: null, ...o });
const settle = async (c) => {
  const r = await rep(c);
  const pay = r.cash_amount + r.transfer_amount - r.advances.filter((a) => a.kind === 'given').reduce((s, a) => s + a.amount, 0) + r.advances.filter((a) => a.kind === 'returned').reduce((s, a) => s + a.amount, 0);
  return c.post('/closing/shift', body({ actual_cash: pay }));
};
// nền sạch cho các tài khoản mẫu
for (const c of [admin, seller, disp, frz, reo]) { const r = await rep(c); if (r.stations.length || r.sold_ticket_count || r.booked_ticket_count || r.advances.length) await settle(c); }

// ===== 1. Vé đại lý (ERD_KetCa O3) =====
const TA = await mkTrip('05:00');
const sa = await seatsOf(TA);
let r = await sell(seller, TA, [sa[0]], { agent_id: agent.id });
ok(r.s === 201, 'bán vé đại lý', r);
const agTicket = r.j.ticket_id;
if (TEST_DB) {
  const q = psql(`SELECT count(*) FROM ticket_payments WHERE ticket_id = ${agTicket}`);
  ok(q.out === '0', 'O3(a): vé đại lý KHÔNG có dòng ticket_payment nào', q);
  const v = psql(`SELECT remaining_amount FROM v_ticket WHERE ticket_id = ${agTicket}`);
  ok(v.out === '0', 'O3(b): v_ticket remaining_amount = 0 với vé đại lý', v);
}
r = await seller.post('/booking/tickets', { trip_id: TA.id, seat_codes: [sa[1]], ...form({ agent_id: agent.id }), deposit: { amount: 50000, method: 'Tiền mặt' }, rebook: false });
ok(r.s === 422, 'O3: đặt vé đại lý kèm cọc → 422', r);
r = await seller.post('/booking/tickets', { trip_id: TA.id, seat_codes: [sa[1]], ...form({ agent_id: agent.id }), deposit: null, rebook: false });
ok(r.s === 201, 'đặt (hold) vé đại lý không cọc', r);
r = await seller.post(`/booking/tickets/${r.j.ticket_id}/sell`, { payment_method: 'Tiền mặt' });
ok(r.s === 200, 'bán nốt vé đại lý hold → không thu', r);
r = await seller.post(`/booking/trips/${TA.id}/cancel-seats`, { seat_codes: [sa[0]], reason: 'x', refund: { amount: 100000, method: 'Tiền mặt' } });
ok(r.s === 422, 'O3(d): hoàn tiền vé đại lý → 422', r);
r = await seller.post(`/booking/trips/${TA.id}/cancel-seats`, { seat_codes: [sa[0]], reason: 'Khách đổi ý', refund: null });
ok(r.s === 200, 'hủy vé đại lý không hoàn tiền', r);
let rp = await rep(seller);
ok(rp.cash_amount === 0 && rp.transfer_amount === 0 && rp.sold_ticket_count === 1, 'O3(c): vé đại lý được đếm vào số vé bán (còn 1 vé chưa hủy) nhưng không có tiền', rp);
await settle(seller);

// ===== 2. Mốc shift_closing_start_at (S12) =====
if (TEST_DB) {
  const TB = await mkTrip('06:00'); const sb = await seatsOf(TB);
  await sell(seller, TB, [sb[0]]); // TRƯỚC mốc
  const TC = await mkTrip('07:00');
  ok((await disp.post(`/closing/trips/${TC.id}/depart`, { advance_amount: 300000 })).s === 200, 'D khởi hành TC (300k) TRƯỚC mốc');
  await new Promise((s) => setTimeout(s, 1200));
  ok(psql(`UPDATE app_settings SET value = to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') WHERE key = 'shift_closing_start_at'`).ok, 'đặt mốc bắt đầu = bây giờ');
  await new Promise((s) => setTimeout(s, 300));
  rp = await rep(seller);
  ok(rp.cash_amount === 0 && rp.sold_ticket_count === 0 && rp.booked_ticket_count === 0 && rp.stations.length === 0, 'S12: vé / tiền TRƯỚC mốc không vào kết ca', rp);
  rp = await rep(disp);
  const ofC = () => rp.advances.filter((a) => a.trip_id === TC.id); // chỉ phơi thử (DB dùng lại có thể còn ca cũ)
  ok(ofC().length === 0, 'S12: tiền ứng của phơi tạo TRƯỚC mốc coi như đã đếm (revision 1)', rp.advances);
  await sell(seller, TB, [sb[1]]); // SAU mốc
  rp = await rep(seller);
  ok(rp.cash_amount === 250000 && rp.sold_ticket_count === 1, 'S12: vé SAU mốc được đếm', rp);
  ok((await disp.patch(`/closing/trips/${TC.id}/advance-given`, { advance_amount: 400000 })).s === 200, 'D sửa tiền ứng 300k → 400k sau mốc');
  rp = await rep(disp);
  ok(ofC().length === 1 && ofC()[0].kind === 'given' && ofC()[0].amount === 100000 && ofC()[0].revision === 2, 'S12: chỉ phần CHÊNH +100k so với revision 1 (không phải 400k)', rp.advances);
  ok((await disp.post(`/closing/trips/${TC.id}/advance-return`, { returned_amount: 400000, shortfall_reason: '' })).s === 200, 'D nhận lại 400k');
  rp = await rep(disp);
  ok(ofC().some((a) => a.kind === 'returned' && a.amount === 400000), 'dòng nhận lại tạo SAU mốc: tính đủ 400k', rp.advances);
  await settle(seller); await settle(disp);
  psql(`UPDATE app_settings SET value = '2000-01-01T00:00:00Z' WHERE key = 'shift_closing_start_at'`);
} else console.log('(bỏ qua S12: cần TEST_DB)');

// ===== 3. Tranh chấp khóa FOR SHARE: bán vé song song với Đóng Re-open rồi Đóng băng (P6) =====
for (let round = 0; round < 6; round++) {
  const TR = await mkTrip('08:00'); const sr = await seatsOf(TR);
  await sell(seller, TR, [sr[0]]);
  await disp.post(`/closing/trips/${TR.id}/depart`, { advance_amount: 0 });
  await reo.post(`/closing/trips/${TR.id}/reopen`, { reason: 'đua khóa' });
  const jobs = [disp.post(`/closing/trips/${TR.id}/reopen/close`, {}), ...Array.from({ length: 6 }, (_, i) => sell(seller, TR, [sr[i + 1]], {}, i % 2 ? 'Chuyển khoản' : 'Tiền mặt'))];
  const res = await Promise.all(jobs);
  ok(res[0].s === 200, `đua #${round}: Đóng Re-open thành công`, res[0]);
  ok(res.slice(1).every((x) => x.s === 201 || (x.s === 409 && code(x) === 'TRIP_LOCKED')), `đua #${round}: mỗi lần bán hoặc thành công hoặc bị khóa sạch (không lỗi 500)`, res.slice(1).map((x) => [x.s, code(x)]));
  const m = (await frz.get(`/closing/trips/${TR.id}/manifest`)).j;
  const keys = ['ticket_count', 'total_amount', 'paid_amount', 'cash_amount', 'transfer_amount'];
  const same = keys.every((k) => m.parts.reduce((s, p) => s + p[k], 0) === m.summary.totals[k]);
  ok(same, `đua #${round}: tổng các phần = số liệu sống (không vé nào lọt khỏi bản chụp)`, { parts: m.parts.map((p) => p.ticket_count), live: m.summary.totals.ticket_count });
  const f = await frz.post(`/closing/trips/${TR.id}/freeze`, { note: '' });
  ok(f.s === 200, `đua #${round}: đóng băng không PART_MISMATCH`, f);
}

// ===== 4. Tải lớn + thời gian =====
const LOAD_TRIPS = 8; const loadTrips = [];
const t0 = performance.now();
for (let i = 0; i < LOAD_TRIPS; i++) {
  const T = await mkTrip('09:00'); const s = await seatsOf(T); loadTrips.push(T);
  const n = Math.min(s.length, 24);
  for (let k = 0; k < n; k += 4) await Promise.all([0, 1, 2, 3].filter((d) => k + d < n).map((d) => sell(seller, T, [s[k + d]], {}, (k + d) % 3 === 0 ? 'Chuyển khoản' : 'Tiền mặt')));
}
console.log(`(dựng ${LOAD_TRIPS * 24} vé mất ${((performance.now() - t0) / 1000).toFixed(1)}s)`);
const rr = await seller.get('/closing/shift/report');
ok(rr.s === 200 && rr.j.sold_ticket_count >= LOAD_TRIPS * 20, 'tải lớn: báo cáo kết ca đếm hết vé', rr.j.sold_ticket_count);
ok(rr.ms < 600, `tải lớn: báo cáo kết ca ${rr.j.sold_ticket_count} vé < 600ms`, rr.ms);
for (const T of loadTrips) { const d = await disp.get(`/closing/trips/${T.id}/depart-preview`); ok(d.ms < 600, 'preview phơi đầy vé < 600ms', d.ms); }
const cl = await seller.post('/closing/shift', body({ actual_cash: rr.j.cash_amount + rr.j.transfer_amount }));
ok(cl.s === 201 && cl.j.sold_ticket_count === rr.j.sold_ticket_count, 'tải lớn: kết ca ghi đủ', cl.s);
ok(cl.ms < 1500, `tải lớn: kết ca ${cl.j?.sold_ticket_count} vé < 1500ms`, cl.ms);
for (const T of loadTrips) {
  const dp = await disp.post(`/closing/trips/${T.id}/depart`, { advance_amount: 100000 });
  const mf = await disp.get(`/closing/trips/${T.id}/manifest`);
  const fr = await frz.post(`/closing/trips/${T.id}/freeze`, { note: '' });
  ok(dp.s === 200 && mf.s === 200 && fr.s === 200, 'tải lớn: khởi hành / xem / đóng băng phơi đầy vé', [dp.s, mf.s, fr.s]);
  ok(dp.ms < 1500 && mf.ms < 800 && fr.ms < 1500, `tải lớn: thời gian depart ${dp.ms.toFixed(0)}ms / manifest ${mf.ms.toFixed(0)}ms / freeze ${fr.ms.toFixed(0)}ms`, [dp.ms, mf.ms, fr.ms]);
}
const par = performance.now();
const pr = await Promise.all(Array.from({ length: 30 }, () => admin.get('/closing/shift/report')));
ok(pr.every((x) => x.s === 200), '30 báo cáo song song đều 200');
console.log(`30 báo cáo song song: ${(performance.now() - par).toFixed(0)}ms`);

// ===== 5. S1: mục hiện theo khóa quyền (backend tính, frontend nối sau) =====
const V = (x) => x.visible;
rp = await rep(seller);
ok(V(rp).money && V(rp).sold && V(rp).booked && !V(rp).advance && V(rp).expense && rp.can_close === true && rp.show_advance === false, 'S1: sell_ticket → tiền / bán / đặt, KHÔNG tiền ứng', rp);
rp = await rep(disp);
ok(V(rp).advance && rp.show_advance === true && rp.can_close === true, 'S1: assign_depart_reopen → hiện mục tiền ứng', rp);
rp = await rep(frz);
ok(!V(rp).money && !V(rp).sold && !V(rp).booked && !V(rp).advance && V(rp).expense && rp.can_close === false, 'S1: chỉ freeze_trip → chỉ mục Chi, KHÔNG có ca để kết (can_close = false)', rp);
r = await frz.post('/closing/shift', body({ actual_cash: -10000, expenses: [{ reason: 'Chi lẻ', amount: 10000, approver: '' }] }));
ok(r.s === 403, 'S1: người không có khóa và không còn dòng → kết ca (chỉ gõ Chi) bị 403', r);
rp = await rep(admin);
ok(V(rp).money && V(rp).sold && V(rp).booked && V(rp).advance && rp.can_close === true, 'S1: admin gốc đủ mọi mục', rp);
{
  // người bị RÚT khóa vẫn tự kết được phần còn lại (dòng chưa đếm luôn hiện)
  const tp = await admin.post('/admin/employee-types', { name: `S1 rut khoa ${sfx}`, permissions: ['sell_ticket'], grantable_permissions: [] });
  const em = await admin.post('/admin/employees', { employee_type_id: tp.j.id, full_name: `NV S1 ${sfx}`, phone_number: '0900000000', status_code: 'working', hired_date: '2026-01-01', station_ids: [stF.id], primary_station_id: stF.id, region_keys: [] });
  const un = `s1rut.${sfx}`;
  await admin.post('/admin/users', { employee_id: em.j.id, username: un, password: 'Pass12345' });
  const rk = new Client();
  const lg = await rk.post('/auth/login', { username: un, password: 'Pass12345' });
  if (lg.j?.user?.must_change_password) { await rk.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'ExtraSweep9x' }); await rk.post('/auth/login', { username: un, password: 'ExtraSweep9x' }); }
  const TS = await mkTrip('10:00'); const ss = await seatsOf(TS);
  ok((await sell(rk, TS, [ss[0]])).s === 201, 'S1: nhân viên (có sell_ticket) bán 1 vé');
  ok((await admin.patch(`/admin/employee-types/${tp.j.id}`, { permissions: [] })).s === 200, 'S1: HR rút hết khóa của loại');
  rp = await rep(rk);
  ok(rp.can_close === true && V(rp).sold && V(rp).money && !V(rp).advance && rp.sold_ticket_count === 1, 'S1: bị rút khóa nhưng còn dòng chưa đếm → vẫn hiện mục và kết được', rp);
  r = await rk.post('/closing/shift', body({ actual_cash: 250000 }));
  ok(r.s === 201 && r.j.payable_amount === 250000, 'S1: tự kết phần còn lại thành công', r);
  rp = await rep(rk);
  ok(rp.can_close === false && !V(rp).sold, 'S1: kết xong, hết dòng, không khóa → can_close = false', rp);
  r = await rk.post('/closing/shift', body({ actual_cash: -5000, expenses: [{ reason: 'x', amount: 5000, approver: '' }] }));
  ok(r.s === 403, 'S1: sau đó chỉ gõ Chi → 403', r);
}

// ===== 6. S12: migrate kết ca cũ từ localStorage =====
const emp = (await admin.get('/admin/employees')).j.find((e) => e.username === 'hoa.phongve');
const legacy = () => [
  { staffId: emp.employee_code, time: '2020-05-01T10:00:00Z', cashAmount: 1500000, transferAmount: 500000, actualCash: 1490000, actualTransfer: 500000, diffAmount: -10000, chiItems: [{ reason: '', amount: 50000, approver: 'Trưởng ca' }, { reason: 'bỏ', amount: 0 }], note: 'ca cũ 1' },
  { staffId: 'hoa.phongve', time: 1_588_400_000_000, cashAmount: 300000, transferAmount: 0, actualCash: 300000, actualTransfer: 0, diffAmount: 0, chiItems: [] },
  { staffId: 'KHONGCO999', time: '2020-05-03T10:00:00Z', cashAmount: 100000, transferAmount: 0, actualCash: 100000, actualTransfer: 0, diffAmount: 0, chiItems: [{ reason: 'Không ghi', amount: 20000 }] },
];
r = await seller.post('/closing/migrate/shift-closings', { records: legacy() });
ok(r.s === 403, 'S12: nhân viên thường không migrate được → 403', r);
r = await admin.post('/closing/migrate/shift-closings', { records: [legacy()[0], { staffId: '', time: 'x' }] });
ok(r.s === 422 && /Bản ghi 2/.test(r.j.error.message), 'S12: bản ghi sai → 422 chỉ rõ số thứ tự, không ghi gì', r);
r = await admin.post('/closing/migrate/shift-closings', { records: legacy(), set_start_at: 'không phải ngày' });
ok(r.s === 422, 'S12: set_start_at sai → 422', r);
r = await admin.post('/closing/migrate/shift-closings', { records: legacy(), set_start_at: '2000-01-01T00:00:00Z' });
ok(r.s === 200 && r.j.imported === 3 && r.j.skipped === 0 && r.j.mapped_to_admin === 1 && r.j.start_at === '2000-01-01T00:00:00.000Z', 'S12: nhập 3 bản ghi (mã NV, username, không map được → admin)', r);
r = await admin.post('/closing/migrate/shift-closings', { records: legacy() });
ok(r.s === 200 && r.j.imported === 0 && r.j.skipped === 3, 'S12: chạy lại → bỏ qua bản trùng (idempotent)', r);
const hist = (await seller.get('/closing/shift/history')).j.filter((x) => x.is_legacy);
const l1 = hist.find((x) => x.cash_amount === 1500000);
ok(l1 && l1.transfer_amount === 500000 && l1.actual_cash === 1490000 && l1.diff_amount === -10000 && l1.expense_amount === 50000 && l1.sold_ticket_count === 0 && l1.period_from === null && l1.note === 'ca cũ 1', 'S12: lịch sử của hoa có bản legacy, số giữ nguyên, chi chỉ dòng > 0', l1);
ok(hist.some((x) => x.cash_amount === 300000 && x.closed_at === new Date(1_588_400_000_000).toISOString()), 'S12: map theo username + time dạng mili giây');
ok((await admin.get('/closing/shift/history')).j.some((x) => x.is_legacy && x.cash_amount === 100000), 'S12: staffId không map được → ghi cho admin gốc');
rp = await rep(seller);
ok(rp.period_from === null || !String(rp.period_from).startsWith('2020'), 'S12: bản legacy KHÔNG làm mốc period_from', rp.period_from);
if (TEST_DB) {
  let q = psql("SELECT count(*) FROM shift_closing_expenses e JOIN shift_closings s ON s.id = e.shift_closing_id WHERE s.is_legacy AND s.note = 'ca cũ 1'");
  ok(q.out === '1', 'S12: chỉ 1 dòng chi (amount > 0) được lưu', q);
  q = psql("SELECT reason FROM shift_closing_expenses e JOIN shift_closings s ON s.id = e.shift_closing_id WHERE s.is_legacy AND s.note = 'ca cũ 1'");
  ok(q.out === 'Không ghi lý do', 'S12: lý do trống → "Không ghi lý do"', q);
  q = psql("UPDATE shift_closings SET note = 'sửa' WHERE is_legacy");
  ok(!q.ok, 'S12: bản legacy cũng bất biến', q);
  q = psql('SELECT count(*) FROM shift_closing_payments p JOIN shift_closings s ON s.id = p.shift_closing_id WHERE s.is_legacy');
  ok(q.out === '0', 'S12: legacy không có dòng tiền / vé con (không đối soát lại)', q);
}

// ===== 7. Quyền trong Re-open (dat-ve C13, ERD_KetPhoi P1) + cờ can_edit_* của tiền ứng =====
{
  const TQ = await mkTrip('11:00'); const sq = await seatsOf(TQ);
  const t1 = await sell(seller, TQ, [sq[0]]); const t2 = await sell(seller, TQ, [sq[1]]);
  ok(t1.s === 201 && t2.s === 201, 'C13: bán 2 vé trước khởi hành');
  ok((await disp.post(`/closing/trips/${TQ.id}/depart`, { advance_amount: 200000 })).s === 200, 'C13: khởi hành');
  let m = (await disp.get(`/closing/trips/${TQ.id}/manifest`)).j;
  ok(m.advance.can_edit_given === true && m.advance.can_edit_return === false, 'can_edit_*: điều phối chưa nhận lại → được sửa đã đưa, chưa có gì để sửa nhận lại', m.advance);
  m = (await reo.get(`/closing/trips/${TQ.id}/manifest`)).j;
  ok(m.advance.can_edit_given === false && m.advance.can_edit_return === false, 'can_edit_*: người chỉ có edit_after_departure không sửa tiền ứng', m.advance);
  ok((await reo.post(`/closing/trips/${TQ.id}/reopen`, { reason: 'C13' })).s === 200, 'C13: mở Re-open');
  if (TEST_DB) {
    ok(psql("UPDATE app_settings SET value = 'true' WHERE key = 'ticket_permission_enforced'").ok, 'bật kiểm quyền (ticket_permission_enforced)');
    r = await disp.post(`/booking/trips/${TQ.id}/cancel-seats`, { seat_codes: [sq[0]], reason: 'x', refund: { amount: 250000, method: 'Tiền mặt' } });
    ok(r.s === 403, 'C13: assign_depart_reopen KHÔNG hủy / hoàn vé đã bán trong Re-open → 403', r);
    r = await disp.post(`/booking/trips/${TQ.id}/transfer`, { seat_codes: [sq[0]], to_trip_id: TA.id, to_seat_codes: [sa[3]] });
    ok(r.s === 403, 'C13: assign_depart_reopen KHÔNG chuyển vé đã bán trong Re-open → 403', r);
    r = await disp.post('/booking/tickets/sell', { trip_id: TQ.id, seat_codes: [sq[2]], ...form(), payment_method: 'Tiền mặt', rebook: false });
    ok(r.s === 201, 'C13: assign_depart_reopen vẫn BÁN THÊM vé mới trong Re-open', r);
    r = await reo.post(`/booking/trips/${TQ.id}/cancel-seats`, { seat_codes: [sq[0]], reason: 'Khách trả vé', refund: { amount: 250000, method: 'Tiền mặt' } });
    ok(r.s === 200, 'C13: edit_after_departure hủy + hoàn vé đã bán trong Re-open → 200', r);
    psql("UPDATE app_settings SET value = 'false' WHERE key = 'ticket_permission_enforced'");
  }
  ok((await reo.post(`/closing/trips/${TQ.id}/reopen/close`, {})).s === 200, 'C13: đóng Re-open');
  ok((await disp.post(`/closing/trips/${TQ.id}/advance-return`, { returned_amount: 200000, shortfall_reason: '' })).s === 200, 'điều phối nhận lại tiền ứng');
  const flags = async (c) => (await c.get(`/closing/trips/${TQ.id}/manifest`)).j.advance;
  let f = await flags(disp); ok(f.can_edit_return === true && f.can_edit_given === false, 'can_edit_*: người nhận sửa được nhận lại, số đã đưa bị khóa', f);
  f = await flags(admin); ok(f.can_edit_return === true, 'can_edit_*: admin gốc sửa được nhận lại', f);
  f = await flags(reo); ok(f.can_edit_return === false, 'can_edit_*: người khác không sửa được nhận lại', f);
  ok((await frz.post(`/closing/trips/${TQ.id}/freeze`, { note: '' })).s === 200, 'kết phơi');
  f = await flags(disp); ok(f.can_edit_return === false, 'can_edit_*: sau kết phơi người nhận KHÔNG sửa được', f);
  f = await flags(admin); ok(f.can_edit_return === true, 'can_edit_*: sau kết phơi chỉ admin sửa được', f);
}

console.log('\nThời gian theo endpoint (ms):');
for (const [k, a] of [...times].filter(([k]) => k.includes('/closing/')).sort()) { a.sort((x, y) => x - y); console.log(k.padEnd(48), `n=${String(a.length).padStart(3)}  p50 ${a[Math.floor(a.length / 2)].toFixed(0).padStart(4)}  p95 ${a[Math.floor(a.length * 0.95)].toFixed(0).padStart(4)}  max ${a[a.length - 1].toFixed(0).padStart(4)}`); }
console.log(`\nKết quả: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
