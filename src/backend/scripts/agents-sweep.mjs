// Quét module Đại lý (ERD_DaiLy): thiết lập (xoá mềm, tên trùng, mã không cấp lại, tỷ lệ), thống kê sống, chốt / mở lại kỳ, công nợ (nộp, hủy nộp, điều chỉnh, hủy), phân quyền.
// CHỈ chạy trên DB test nhân bản (tạo phơi + vé, đổi ngày phơi về quá khứ bằng SQL). Cách chạy:
//   API=http://localhost:8091/api TEST_DB=huenghia_t2_test npm run test:agents
import { execSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8091/api';
const DB = process.env.TEST_DB ?? 'huenghia_t2_test';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
if (!/test|clean/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
const psql = (sql) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${DB} -v ON_ERROR_STOP=1 -tA`, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const psqlFails = (sql) => { try { psql(sql); return false; } catch { return true; } };

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 400) : '')); };
class Client {
  cookie = '';
  async call(method, path, body) {
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(';')[0];
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b ?? {});
  patch = (p, b) => this.call('PATCH', p, b);
}
const code = (r) => r.j?.error?.code;
const sfx = Date.now().toString().slice(-6); let seq = 0;
const phone = () => `09${sfx}${String(++seq).padStart(2, '0')}`.slice(0, 10).padEnd(10, '0');
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập', r);

// ---------- 1. thiết lập ----------
const NAME = `Đại lý test ${sfx}`;
r = await admin.post('/admin/agents', { name: NAME, phone: '0909000111', note: 'ghi chú', commission_rate: 10.456 });
ok(r.s === 201 && r.j.commission_rate === 10.46 && /^DL\d{3,}$/.test(r.j.code) && r.j.is_active === true, 'tạo đại lý: tỷ lệ làm tròn 2 số, mã DLxxx', r);
const A = r.j;
ok(code(await admin.post('/admin/agents', { name: `  ${NAME.toUpperCase()} `, commission_rate: 5 })) === 'NAME_TAKEN', 'trùng tên (khác hoa thường / khoảng trắng) → 409 NAME_TAKEN');
for (const [label, body] of [['thiếu tên', { name: '' }], ['tỷ lệ 101', { name: 'x', commission_rate: 101 }], ['tỷ lệ âm', { name: 'x', commission_rate: -1 }], ['tỷ lệ chữ', { name: 'x', commission_rate: 'abc' }], ['tên 201 ký tự', { name: 'a'.repeat(201) }]])
  ok((await admin.post('/admin/agents', body)).s === 422, `${label} → 422`);
r = await admin.patch(`/admin/agents/${A.agent_id}`, { name: NAME, phone: '', note: '', commission_rate: 12 });
ok(r.s === 200 && r.j.commission_rate === 12 && r.j.phone == null, 'sửa đại lý (đổi tỷ lệ)', r);
const logs = (await admin.get('/admin/activity-logs?entity=agent&limit=20')).j;
ok(JSON.stringify(logs).includes('10.46% → 12%'), 'nhật ký ghi tỷ lệ cũ → mới', logs);
ok((await admin.patch('/admin/agents/99999999', { name: 'x' })).s === 404, 'sửa đại lý không có → 404');
ok((await admin.patch('/admin/agents/abc', { name: 'x' })).s === 404, 'id chữ → 404');
r = await admin.post(`/admin/agents/${A.agent_id}/deactivate`);
ok(r.s === 200 && r.j.is_active === false && r.j.deactivated_at, 'ngừng hoạt động (xoá mềm)', r);
const B1 = (await admin.post('/admin/agents', { name: NAME, commission_rate: 3 })).j;
ok(B1?.agent_id && B1.agent_id !== A.agent_id && B1.code !== A.code, 'tên của đại lý đã ngừng dùng lại được; mã mới KHÔNG trùng mã cũ', B1);
ok(code(await admin.post(`/admin/agents/${A.agent_id}/activate`)) === 'NAME_TAKEN', 'kích hoạt lại khi tên đang trùng → 409');
await admin.post(`/admin/agents/${B1.agent_id}/deactivate`);
ok((await admin.post(`/admin/agents/${A.agent_id}/activate`)).j.is_active === true, 'kích hoạt lại thành công khi hết trùng');
const list = (await admin.get('/admin/agents')).j;
ok(Array.isArray(list) && list.some((x) => x.agent_id === A.agent_id) && list.some((x) => x.agent_id === B1.agent_id && !x.is_active), 'danh sách gồm cả đại lý đã ngừng');
ok((await admin.get('/booking/agents')).j.every((x) => x.id !== B1.agent_id), 'đặt vé không gợi ý đại lý đã ngừng');

// ---------- 2. phân quyền ----------
const anon = new Client();
ok((await anon.get('/admin/agents')).s === 401, 'chưa đăng nhập → 401');
const tong = new Client();
r = await tong.post('/auth/login', { username: 'an.tongdai', password: 'Demo12345' });
if (r.s === 200) {
  ok((await tong.get('/admin/agents')).s === 403, 'nhân viên không có quyền đại lý → 403 (đọc)');
  ok((await tong.post('/admin/agents', { name: 'x' })).s === 403, '… 403 (ghi)');
  ok((await tong.get('/admin/agent-debts')).s === 403 && (await tong.get('/admin/agent-stats')).s === 403 && (await tong.post('/admin/agent-periods/close', {})).s === 403, '… 403 thống kê / công nợ / chốt kỳ');
} else console.log('bỏ qua phân quyền: không đăng nhập được an.tongdai', r.s);

// ---------- 3. dữ liệu vé đại lý + phơi đã đóng băng ----------
const [dirs, routes, stations, vtypes, vehicles, employees] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employees'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir.to_region_id);
const lineType = vtypes.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const veh = vehicles.find((v) => v.is_active && v.vehicle_type_id === lineType.id) ?? vehicles.find((v) => v.is_active && vtypes.find((t) => t.id === v.vehicle_type_id && t.scope === 'line' && t.is_passenger && t.default_layout_id != null));
const driver = employees.find((e) => e.license);
const pastDate = day(-400 - Math.floor(Math.random() * 300));
const mkTrip = async (n, crew = false) => {
  const x = await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '06:00', vehicle_type_id: crew ? veh.vehicle_type_id : lineType.id, name: `Phơi ĐL ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: day(20 + Math.floor(Math.random() * 600)), vehicle_id: crew ? veh.id : null, driver_id: crew ? driver.id : null, helper_id: null });
  ok(x.s === 201, `tạo phơi ${n}`, x);
  return x.j;
};
const T1 = await mkTrip(1, true);
const seats = (await admin.get(`/booking/trips/${T1.id}/seat-map`)).j.seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, 4).map((s) => s.seat_code);
const info = (o = {}) => ({ customer_name: `Khách ĐL ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: A.agent_id, unit_price: 200000, is_double_seat: false, zero_price_reason: null, ...o });
for (const s of seats.slice(0, 2)) ok([200, 201].includes((await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: [s], ...info(), payment_method: 'Tiền mặt', rebook: false })).s), `bán vé đại lý ghế ${s}`);
ok([200, 201].includes((await admin.post('/booking/tickets', { trip_id: T1.id, seat_codes: [seats[2]], ...info(), deposit: null, rebook: false })).s), 'đặt giữ chỗ (hold) vé đại lý — không tính vào thống kê');
ok((await admin.post('/booking/tickets', { trip_id: T1.id, seat_codes: [seats[3]], ...info({ agent_id: B1.agent_id }), deposit: null, rebook: false })).s === 422, 'đặt vé với đại lý đã ngừng → 422');

const st = (await admin.get(`/admin/agent-stats?agent_id=${A.agent_id}`)).j;
ok(Array.isArray(st) && st.length === 1 && st[0].seat_count === 2 && st[0].revenue_amount === 400000 && st[0].commission_amount === 48000, 'thống kê sống: chỉ vé SOLD (2 ghế, 400.000đ, hoa hồng 12% = 48.000đ)', st);
ok((await admin.get('/admin/agent-stats?from=2026-13-45')).s === 422, 'ngày sai → 422');
ok((await admin.get(`/admin/agent-stats?agent_id=${A.agent_id}&from=${day(-1)}&to=${day(-1)}`)).j.length === 0, 'lọc ngày loại phơi ngoài khoảng');

// đóng băng phơi rồi lùi ngày về quá khứ (chỉ DB test) để chốt kỳ
const dep = await admin.post(`/closing/trips/${T1.id}/depart`, { advance_amount: 0 });
ok(dep.s === 200, 'khởi hành phơi', dep);
ok((await admin.post(`/closing/trips/${T1.id}/freeze`, { note: 'test' })).s === 200, 'đóng băng phơi');
psql(`ALTER TABLE trips DISABLE TRIGGER USER; UPDATE trips SET trip_date = '${pastDate}' WHERE id = ${T1.id}; UPDATE trip_manifests SET trip_date = '${pastDate}' WHERE trip_id = ${T1.id}; ALTER TABLE trips ENABLE TRIGGER USER;`);

// ---------- 4. chốt kỳ ----------
const P = { name: `Kỳ test ${sfx}`, date_from: pastDate, date_to: pastDate, note: 'n' };
ok((await admin.post('/admin/agent-periods/close', { ...P, date_to: day(0) })).s === 422, 'chốt kỳ chưa qua (đến hôm nay) → 422');
ok((await admin.post('/admin/agent-periods/close', { ...P, date_from: day(-3), date_to: day(-9) })).s === 422, 'từ > đến → 422');
const unfrozen = await mkTrip(2);
psql(`ALTER TABLE trips DISABLE TRIGGER USER; UPDATE trips SET trip_date = '${pastDate}' WHERE id = ${unfrozen.id}; ALTER TABLE trips ENABLE TRIGGER USER;`);
r = await admin.post('/admin/agent-periods/close', P);
ok(r.s === 409 && code(r) === 'TRIPS_NOT_FROZEN' && r.j.error.message.includes(`Phơi ĐL ${sfx}-2`), 'còn phơi chưa đóng băng → 409 TRIPS_NOT_FROZEN kèm tên phơi', r);
await admin.post(`/admin/trips/${unfrozen.id}/cancel`, { cancel_reason_id: (await admin.get('/admin/cancel-reasons')).j[0].id, cancel_note: 'dọn test' }); // phơi hủy không chặn chốt kỳ
r = await admin.post('/admin/agent-periods/close', P);
ok(r.s === 200 && r.j.status === 'closed', 'chốt kỳ thành công', r);
const per = r.j;
ok(code(await admin.post('/admin/agent-periods/close', { ...P, name: 'chồng' })) === 'PERIOD_OVERLAP', 'chồng ngày kỳ đã chốt → 409 PERIOD_OVERLAP');
const periods = (await admin.get('/admin/agent-periods')).j;
ok(periods.some((p) => p.period_id === per.period_id && p.status === 'closed' && p.has_payment === false && p.closed_by_name), 'danh sách kỳ');
const sum = (await admin.get(`/admin/agent-periods/${per.period_id}/summary`)).j;
ok(sum.length === 1 && sum[0].agent_id === A.agent_id && sum[0].seat_count === 2 && sum[0].revenue_amount === 400000 && sum[0].commission_amount === 48000 && sum[0].debt_id == null, 'bản chụp tổng hợp', sum);
const ptrips = (await admin.get(`/admin/agent-periods/${per.period_id}/trips`)).j;
ok(ptrips.length === 1 && ptrips[0].trip_id === T1.id && ptrips[0].summary_id === sum[0].summary_id, 'bản chụp theo phơi', ptrips);
// đổi tỷ lệ hoa hồng sau khi chốt KHÔNG đổi bản chụp (vé giữ tỷ lệ đã chụp)
await admin.patch(`/admin/agents/${A.agent_id}`, { name: NAME, commission_rate: 50 });
ok((await admin.get(`/admin/agent-periods/${per.period_id}/summary`)).j[0].commission_amount === 48000, 'đổi tỷ lệ sau khi chốt không đổi bản chụp');
ok((await admin.get(`/admin/agent-stats?agent_id=${A.agent_id}`)).j[0].commission_amount === 48000, 'vé giữ tỷ lệ đã chụp lúc đặt (thống kê không đổi)');

// ---------- 5. công nợ ----------
const cr = (await admin.get('/admin/agent-debts/creatable')).j;
ok(cr.some((x) => x.summary_id === sum[0].summary_id && x.period_name === P.name), 'creatable có dòng tổng hợp vừa chốt', cr);
r = await admin.post('/admin/agent-debts', { summary_id: sum[0].summary_id });
ok(r.s === 201 && r.j.debt_id, 'tạo công nợ từ kỳ', r);
const D = r.j.debt_id;
ok(code(await admin.post('/admin/agent-debts', { summary_id: sum[0].summary_id })) === 'DEBT_EXISTS', 'tạo trùng công nợ cho cùng dòng → 409 DEBT_EXISTS');
let d = (await admin.get(`/admin/agent-debts/${D}`)).j;
ok(d.amount_due === 352000 && d.due_now === 352000 && d.remaining_amount === 352000 && d.status === 'open' && d.period_name === P.name, 'số phải nộp = doanh thu − hoa hồng = 352.000đ', d);
ok(!(await admin.get('/admin/agent-debts/creatable')).j.some((x) => x.summary_id === sum[0].summary_id), 'creatable bỏ dòng đã có công nợ');
ok((await admin.post(`/admin/agent-debts/${D}/payments`, { amount: 352001, method: 'Tiền mặt' })).s === 422, 'nộp vượt số còn lại → 422');
ok((await admin.post(`/admin/agent-debts/${D}/payments`, { amount: 100, method: 'Thẻ' })).s === 422, 'phương thức sai → 422');
ok((await admin.post(`/admin/agent-debts/${D}/payments`, { amount: 0, method: 'Tiền mặt' })).s === 422, 'nộp 0đ → 422');
r = await admin.post(`/admin/agent-debts/${D}/payments`, { amount: 100000, method: 'Chuyển khoản', reference: 'FT123', note: 'đợt 1' });
ok(r.s === 201 && r.j.payment_id, 'ghi nhận nộp 100.000đ', r);
const PAY1 = r.j.payment_id;
d = (await admin.get(`/admin/agent-debts/${D}`)).j;
ok(d.paid_amount === 100000 && d.remaining_amount === 252000 && d.status === 'open' && d.payments.length === 1 && d.payments[0].reference === 'FT123', 'còn nợ 252.000đ', d);
ok((await admin.get('/admin/agent-periods')).j.find((p) => p.period_id === per.period_id).has_payment === true, 'kỳ đã có tiền nộp (has_payment)');
ok(code(await admin.post(`/admin/agent-periods/${per.period_id}/reopen`)) === 'PERIOD_HAS_PAYMENT', 'kỳ đã có tiền nộp → không mở lại (409 PERIOD_HAS_PAYMENT)');
ok((await admin.post(`/admin/agent-debts/${D}/cancel`)).s === 409, 'công nợ đã có tiền nộp → không hủy được');
ok((await admin.post(`/admin/agent-debts/${D}/adjustments`, { amount: -300000, reason: 'x' })).s === 422, 'điều chỉnh làm số phải nộp thấp hơn số đã nộp → 422');
ok((await admin.post(`/admin/agent-debts/${D}/adjustments`, { amount: 0, reason: 'x' })).s === 422, 'điều chỉnh 0 → 422');
ok((await admin.post(`/admin/agent-debts/${D}/adjustments`, { amount: -1000, reason: '   ' })).s === 422, 'điều chỉnh thiếu lý do → 422');
r = await admin.post(`/admin/agent-debts/${D}/adjustments`, { amount: -52000, reason: 'chốt nhầm' });
ok(r.s === 201, 'admin gốc điều chỉnh −52.000đ', r);
d = (await admin.get(`/admin/agent-debts/${D}`)).j;
ok(d.amount_due === 352000 && d.adjusted_amount === -52000 && d.due_now === 300000 && d.remaining_amount === 200000 && d.adjustments.length === 1, 'số gốc không đổi, số phải nộp hiện hành 300.000đ', d);
r = await admin.post(`/admin/agent-debts/${D}/payments`, { amount: 200000, method: 'Tiền mặt' });
ok(r.s === 201, 'nộp nốt 200.000đ', r);
d = (await admin.get(`/admin/agent-debts/${D}`)).j;
ok(d.remaining_amount === 0 && d.status === 'settled', 'hết nợ → settled', d);
ok((await admin.post(`/admin/agent-debts/${D}/payments`, { amount: 1, method: 'Tiền mặt' })).s === 422, 'nộp thêm khi đã hết nợ → 422');
r = await admin.post(`/admin/agent-debts/${D}/payments/${PAY1}/void`, { reason: 'ghi nhầm' });
ok(r.s === 200, 'hủy dòng nộp nhầm', r);
ok(code(await admin.post(`/admin/agent-debts/${D}/payments/${PAY1}/void`, { reason: 'lần 2' })) === 'ALREADY_VOIDED', 'hủy lần 2 → 409');
ok((await admin.post(`/admin/agent-debts/${D}/payments/${PAY1}/void`, { reason: '' })).s === 422, 'hủy không lý do → 422');
d = (await admin.get(`/admin/agent-debts/${D}`)).j;
ok(d.paid_amount === 200000 && d.remaining_amount === 100000 && d.status === 'open' && d.payments.find((p) => p.payment_id === PAY1).void_reason === 'ghi nhầm', 'hủy nộp: quay lại còn nợ, dòng vẫn còn nhưng đánh dấu hủy', d);
ok(psqlFails(`DELETE FROM agent_debt_payments WHERE id = ${PAY1}`) && psqlFails(`UPDATE agent_debt_payments SET amount = 1 WHERE id = ${PAY1}`) && psqlFails(`UPDATE agent_debt_adjustments SET amount = 1`), 'DB chặn xóa / sửa dòng nộp và điều chỉnh (chỉ thêm)');
const list2 = (await admin.get(`/admin/agent-debts?agent_id=${A.agent_id}&status=open`)).j;
ok(list2.length === 1 && list2[0].debt_id === D && list2[0].agent_name === NAME, 'lọc công nợ theo đại lý + trạng thái', list2);
ok((await admin.get('/admin/agent-debts?status=bậy')).s === 422, 'trạng thái lạ → 422');
r = await admin.post('/admin/agent-debts', { agent_id: A.agent_id, category: 'Phụ thu', amount_due: 50000, due_date: day(30), note: 'tay' });
ok(r.s === 201, 'tạo công nợ nhập tay', r);
const MD = r.j.debt_id;
ok((await admin.post('/admin/agent-debts', { agent_id: A.agent_id, category: '', amount_due: 5 })).s === 422 && (await admin.post('/admin/agent-debts', { agent_id: 999999, category: 'x', amount_due: 5 })).s === 422 && (await admin.post('/admin/agent-debts', { agent_id: A.agent_id, category: 'x', amount_due: -5 })).s === 422, 'công nợ nhập tay sai dữ liệu → 422');
ok((await admin.post(`/admin/agent-debts/${MD}/cancel`)).s === 200 && (await admin.get(`/admin/agent-debts/${MD}`)).j.status === 'cancelled', 'hủy công nợ chưa có tiền nộp');
ok(code(await admin.post(`/admin/agent-debts/${MD}/payments`, { amount: 1, method: 'Tiền mặt' })) === 'DEBT_CANCELLED', 'không nộp vào công nợ đã hủy');

// ---------- 6. mở lại kỳ ----------
const rest = (await admin.get(`/admin/agent-debts/${D}`)).j.payments.filter((p) => !p.voided_at);
for (const p of rest) await admin.post(`/admin/agent-debts/${D}/payments/${p.payment_id}/void`, { reason: 'dọn test' });
r = await admin.post(`/admin/agent-periods/${per.period_id}/reopen`);
ok(r.s === 200, 'mở lại kỳ (admin gốc, không còn tiền nộp)', r);
ok((await admin.get(`/admin/agent-debts/${D}`)).j.status === 'cancelled', 'công nợ sinh từ kỳ tự chuyển cancelled');
ok((await admin.get(`/admin/agent-periods/${per.period_id}/summary`)).j.length === 0 && (await admin.get('/admin/agent-periods')).j.find((p) => p.period_id === per.period_id).status === 'open', 'bản chụp bị xóa, kỳ về open');
ok(code(await admin.post(`/admin/agent-periods/${per.period_id}/reopen`)) === 'PERIOD_OPEN', 'mở lại kỳ chưa chốt → 409');
ok((await admin.post('/admin/agent-periods/close', P)).s === 200, 'chốt lại cùng khoảng ngày được sau khi mở lại');

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
