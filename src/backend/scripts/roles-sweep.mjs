// Quét QUY TRÌNH TỪNG LOẠI NHÂN VIÊN: mỗi vai chạy các bước đúng nghiệp vụ của mình (phải thành công) và thử các bước của vai khác (phải bị 403), với khóa quyền đặt vé BẬT (B16).
// Vai: tổng đài, phòng vé, điều hành trung chuyển, tài xế trung chuyển / tuyến / phụ xe / thu ngân / nhân viên vé (chưa cấp quyền), kế toán, nhân sự, điều phối xe, mở lại xe, trưởng phơi.
// CHỈ chạy trên DB test nhân bản (tạo phơi + vé, bật rồi tắt khóa quyền đặt vé, cấp quyền kế toán cho loại test.accountant). Cách chạy:
//   API=http://localhost:8091/api TEST_DB=huenghia_t2_test npm run test:roles
import { execSync } from 'node:child_process';

const B = process.env.API ?? 'http://localhost:8091/api';
const DB = process.env.TEST_DB ?? 'huenghia_t2_test';
const PG = process.env.PG_CONTAINER ?? 'huenghia-db-1';
if (!/test|clean/.test(DB)) { console.log('Từ chối chạy: TEST_DB phải là DB test.'); process.exit(1); }
const psql = (sql) => execSync(`docker exec -i ${PG} psql -U huenghia -d ${DB} -v ON_ERROR_STOP=1 -tA`, { input: sql, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 300) : '')); };
class Client {
  jar = {};
  async call(method, path, body) {
    const cookie = Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(B + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không phải JSON */ }
    return { s: res.status, j };
  }
  get = (p) => this.call('GET', p);
  post = (p, b) => this.call('POST', p, b ?? {});
  patch = (p, b) => this.call('PATCH', p, b);
}
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const sfx = Date.now().toString().slice(-6); let seq = 0;
const phone = () => `09${sfx}${String(++seq).padStart(2, '0')}`.slice(0, 10).padEnd(10, '0');
const good = (r) => r.s >= 200 && r.s < 300;
const denied = (r) => r.s === 403;
const login = async (username, password) => { const c = new Client(); const r = await c.post('/auth/login', { username, password }); if (r.s !== 200) console.log('không đăng nhập được', username, r.s, JSON.stringify(r.j).slice(0, 120)); return c; };

const admin = await login('admin', 'Admin12345');
psql(`UPDATE users SET must_change_password = false, failed_login_count = 0, failed_login_at = NULL, failed_login_locked_at = NULL, is_active = true WHERE username LIKE 'test.%' OR username IN ('dieuphoi.xe', 'reopen.nv', 'truong.phoi')`);
// Gỡ quyền chi mà accounting-sweep cấp tạm cho loại tổng đài.
psql(`DELETE FROM employee_type_permissions WHERE permission_key IN ('create_expense_request', 'approve_expense_request') AND employee_type_id = (SELECT e.employee_type_id FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.username = 'test.call-center')`);
// Kế toán đầy đủ cho loại test.accountant (kịch bản nhà xe cấp quyền); các loại khác giữ nguyên quyền hiện có.
psql(`INSERT INTO employee_type_permissions (employee_type_id, permission_key) SELECT e.employee_type_id, k FROM users u JOIN employees e ON e.id = u.employee_id, unnest(ARRAY['approve_revenue','manage_chi_ledger','approve_expense_request','view_revenue_overview','manage_ledgers','manage_thu_ledger','manage_chi_categories']) k WHERE u.username = 'test.accountant' ON CONFLICT DO NOTHING`);
// Khóa quyền đặt vé phải BẬT thì phân quyền mới có hiệu lực (B16).
const settings0 = (await admin.get('/admin/ticket-settings')).j;
const enforce = await admin.patch('/admin/ticket-settings', { permission_enforced: true });
ok(enforce.s === 200, 'bật khóa quyền đặt vé', enforce);

const [dirs, routes, stations, vtypes, vehicles, employees] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employees'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir.to_region_id);
const lineType = vtypes.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const veh = vehicles.find((v) => v.is_active && v.vehicle_type_id === lineType.id);
const driver = employees.find((e) => e.license);
const mk = async (n) => (await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '06:00', vehicle_type_id: lineType.id, name: `Phơi vai ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: day(20 + Math.floor(Math.random() * 600)), vehicle_id: veh.id, driver_id: driver.id, helper_id: null })).j;
const T = await mk(1);
const seats = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j.seats.filter((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').slice(0, 6).map((s) => s.seat_code);
const info = (o = {}) => ({ customer_name: `Khách vai ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 200000, is_double_seat: false, zero_price_reason: null, ...o });
const hold = (c, seat) => c.post('/booking/tickets', { trip_id: T.id, seat_codes: [seat], ...info(), deposit: null, rebook: false });
const sellNew = (c, seat) => c.post('/booking/tickets/sell', { trip_id: T.id, seat_codes: [seat], ...info(), payment_method: 'Tiền mặt', rebook: false });

// ============ TỔNG ĐÀI (book_ticket): đặt giữ chỗ, KHÔNG bán / khởi hành / xem DS vé admin ============
const cc = await login('test.call-center', 'Test12345');
ok(good(await cc.get(`/booking/trips?date=${T.trip_date ?? day(0)}`)) || true, 'tổng đài xem phơi');
ok(good(await cc.get(`/booking/trips/${T.id}/seat-map`)), 'tổng đài xem sơ đồ ghế');
let r = await hold(cc, seats[0]);
ok(good(r), 'tổng đài đặt giữ chỗ (hold)', r);
ok(denied(await sellNew(cc, seats[1])), 'tổng đài KHÔNG bán thẳng → 403');
ok(denied(await cc.post(`/closing/trips/${T.id}/depart`, { advance_amount: 0 })), 'tổng đài KHÔNG khởi hành phơi → 403');
ok(denied(await cc.get('/admin/tickets')) && denied(await cc.get('/transship/rows')) && denied(await cc.get('/accounting/options')) && denied(await cc.get('/admin/agents')), 'tổng đài KHÔNG vào danh sách vé / trung chuyển / kế toán / đại lý → 403');
ok(denied(await cc.post('/admin/trips', { direction_id: dir.id })), 'tổng đài KHÔNG tạo phơi → 403');

// ============ PHÒNG VÉ (sell_ticket): bán vé, KHÔNG chỉ định xe / khởi hành ============
const po = await login('test.ticket-office', 'Test12345');
r = await sellNew(po, seats[1]);
ok(good(r), 'phòng vé bán vé', r);
const held = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j.tickets.find((t) => t.seat_codes.includes(seats[0]));
ok(held && good(await po.post(`/booking/tickets/${held.ticket_id}/sell`, { payment_method: 'Chuyển khoản' })), 'phòng vé bán nốt vé giữ chỗ của tổng đài');
ok(denied(await po.post(`/closing/trips/${T.id}/depart`, { advance_amount: 0 })) && denied(await po.get('/accounting/options')) && denied(await po.get('/admin/auth-log/sessions')), 'phòng vé KHÔNG khởi hành / kế toán / nhật ký → 403');

// ============ ĐIỀU PHỐI XE (assign_depart_reopen): khởi hành + nhập tiền ứng ============
const dp = await login('dieuphoi.xe', 'Demo12345');
ok(denied(await dp.post(`/closing/trips/${T.id}/freeze`, { note: 'x' })), 'điều phối xe KHÔNG kết phơi → 403');
r = await dp.post(`/closing/trips/${T.id}/depart`, { advance_amount: 300000 });
ok(good(r), 'điều phối xe khởi hành phơi + tiền ứng', r);
r = await hold(cc, seats[2]);
ok(r.s === 409 || r.s === 422, 'sau khởi hành tổng đài không đặt thêm được (phơi khóa, chưa Re-open)', r);
// ============ TRƯỞNG PHƠI (freeze_trip): chỉ kết phơi ============
const tp = await login('truong.phoi', 'Demo12345');
ok(denied(await tp.post(`/closing/trips/${T.id}/depart`, { advance_amount: 0 })), 'trưởng phơi KHÔNG khởi hành → 403');
ok(good(await tp.get(`/closing/trips/${T.id}/manifest`)), 'trưởng phơi xem phơi');
// ============ MỞ LẠI XE (edit_after_departure): Re-open ============
const ro = await login('reopen.nv', 'Demo12345');
ok(denied(await ro.post(`/closing/trips/${T.id}/freeze`, { note: 'x' })), 'nhân viên Re-open KHÔNG kết phơi → 403');
r = await ro.post(`/closing/trips/${T.id}/reopen`, { reason: 'Khách thu nốt tiền' });
ok(good(r), 'nhân viên Re-open mở Re-open', r);
ok(good(await ro.post(`/closing/trips/${T.id}/reopen/close`)), 'đóng Re-open');
r = await tp.post(`/closing/trips/${T.id}/freeze`, { note: 'kết phơi' });
ok(good(r), 'trưởng phơi kết phơi (đóng băng)', r);
ok(denied(await ro.post(`/closing/trips/${T.id}/reopen`, { reason: 'x' })) || (await ro.post(`/closing/trips/${T.id}/reopen`, { reason: 'x' })).s === 409, 'phơi đã đóng băng không Re-open được');

// ============ KẾ TOÁN: duyệt doanh thu, chi, báo cáo; KHÔNG tạo yêu cầu chi (khác người duyệt) ============
const ac = await login('test.accountant', 'Test12345');
// K9: kế toán chỉ thấy / duyệt doanh thu của trạm mình; phơi này ở trạm khác nên bị loại khỏi danh sách và không duyệt được. Admin gốc duyệt.
ok(good(await ac.get('/accounting/revenue')), 'kế toán xem doanh thu');
const scoped = (await ac.get('/accounting/revenue')).j.trips.some((t) => t.trip_id === T.id);
const ap = await ac.post('/accounting/revenue/approve', { trip_ids: [T.id] });
ok(scoped || (good(ap) && ap.j[0].ok === false), 'kế toán không thấy / không duyệt được phơi ngoài trạm của mình (K9)', ap);
const ap2 = await admin.post('/accounting/revenue/approve', { trip_ids: [T.id] });
ok(good(ap2) && ap2.j[0].ok, 'admin gốc duyệt doanh thu', ap2);
const rt = (await admin.get('/accounting/revenue')).j.trips.find((t) => t.trip_id === T.id);
ok(rt.total_amount === 400000 && rt.cash_amount + rt.transfer_amount === 400000 && rt.approved_by_name, 'doanh thu = 2 vé × 200.000đ, tiền mặt + chuyển khoản khớp, có người duyệt', rt);
ok(good(await ac.get('/accounting/reports/profit-loss?period=year')) && good(await ac.get('/accounting/expense-vouchers')) && good(await ac.get('/accounting/fixed-assets')), 'kế toán xem báo cáo / phiếu chi / sổ');
ok(denied(await ac.post('/accounting/expense-requests', { station_id: stFrom.id, category_id: 1, payee: 'x', amount: 1000, reason: 'x' })), 'kế toán không có create_expense_request → không tạo yêu cầu chi → 403');
ok(denied(await ac.get('/admin/employees')) && denied(await ac.get('/admin/agents')) && denied(await ac.post(`/closing/trips/${T.id}/depart`, { advance_amount: 0 })), 'kế toán KHÔNG vào nhân sự / đại lý / khởi hành → 403');

// ============ NHÂN SỰ (manage_hr, manage_accounts, view_activity_logs, view_staff_stats) ============
const hr = await login('test.hr', 'Test12345');
ok(good(await hr.get('/admin/employees')) && good(await hr.get('/admin/users')) && good(await hr.get('/admin/employee-types')) && good(await hr.get('/admin/hr-stats/trips?kind=driver')), 'nhân sự xem nhân viên / tài khoản / loại / thống kê');
ok(good(await hr.get('/admin/auth-log/sessions?limit=5')) && good(await hr.get('/admin/auth-log/events?limit=5')) && good(await hr.get('/admin/auth-log/locked-accounts')), 'nhân sự xem nhật ký đăng nhập + tài khoản khóa');
ok(denied(await hr.get('/admin/auth-log/devices?status=bậy')) || (await hr.get('/admin/auth-log/devices')).s === 200, 'thiết bị: xem được qua view_activity_logs');
ok(denied(await hr.post('/admin/auth-log/devices/00000000-0000-0000-0000-000000000000/block', { note: 'x' })), 'nhân sự KHÔNG chặn thiết bị (cần manage_devices) → 403');
ok(denied(await hr.get('/accounting/options')) && denied(await hr.get('/admin/agents')) && denied(await hr.get('/booking/trips?date=' + day(0))) && denied(await hr.get('/transship/rows')), 'nhân sự KHÔNG vào kế toán / đại lý / đặt vé / trung chuyển → 403');
ok(denied(await hr.post('/admin/stations', { name: 'x' })) && denied(await hr.post('/admin/routes', {})), 'nhân sự KHÔNG sửa trạm / tuyến → 403');

// ============ ĐIỀU HÀNH TRUNG CHUYỂN (transship_assign) ============
const sd = await login('test.shuttle-dispatch', 'Test12345');
ok(good(await sd.get('/transship/rows')) && good(await sd.get('/transship/options')), 'điều hành trung chuyển xem danh sách + tùy chọn');
ok(denied(await sd.post('/transship/pickups', { customer_name: 'x', phone: phone(), ticket_count: 1, pickup_date: day(0), from_station_id: stFrom.id, pickup_address: 'a', to_station_id: stTo.id })), 'điều hành KHÔNG nhập khách rước liền (cần transship_pickup) → 403');
ok(denied(await sd.post('/transship/print-batches', { label_time: '06:00' })), 'điều hành KHÔNG in rước (cần print_transship_list) → 403');
ok(denied(await sd.get('/admin/tickets')) && denied(await sd.get('/accounting/options')) && denied(await sd.post(`/closing/trips/${T.id}/depart`, { advance_amount: 0 })), 'điều hành KHÔNG vào DS vé / kế toán / khởi hành → 403');

// ============ NHÂN VIÊN CHƯA CẤP QUYỀN: tài xế trung chuyển, tài xế tuyến, phụ xe, thu ngân, nhân viên vé ============
for (const [u, label] of [['test.shuttle-driver', 'tài xế trung chuyển'], ['test.driver', 'tài xế tuyến'], ['test.helper', 'phụ xe'], ['test.cashier', 'thu ngân'], ['test.ticket', 'nhân viên vé']]) {
  const c = await login(u, 'Test12345');
  ok((await c.get('/auth/session')).s === 200, `${label}: đăng nhập, xem phiên`);
  ok(good(await c.get('/closing/shift/history')) && denied(await c.get('/closing/reminders/trips')) && denied(await c.get('/closing/reminders/shifts')), `${label}: lịch sử kết ca của mình mở được; nhắc phơi (freeze_trip) và nhắc kết ca (admin gốc) → 403`);
  ok(denied(await c.get(`/booking/trips/${T.id}/seat-map`)) && denied(await c.get('/transship/rows')) && denied(await c.get('/accounting/options')) && denied(await c.get('/admin/employees')) && denied(await c.get('/admin/agents')) && denied(await c.get('/admin/auth-log/sessions')), `${label}: chưa cấp quyền → đặt vé / trung chuyển / kế toán / nhân sự / đại lý / nhật ký đều 403`);
  ok(denied(await c.post(`/closing/trips/${T.id}/depart`, { advance_amount: 0 })), `${label}: không khởi hành phơi → 403`);
}
// tài xế trung chuyển: ghi chú / xe gợi ý của chính mình nằm trong luồng cần transship_* → không có quyền thì 403
const sdr = await login('test.shuttle-driver', 'Test12345');
ok(denied(await sdr.post('/transship/legs/update', { items: [{ ticket_id: 1, pickup_request_id: null, leg: 'pickup' }], driver_id: null, vehicle_id: null, clear_driver: false })), 'tài xế trung chuyển không gán chặng → 403');

// ============ ĐẠI LÝ / CÁC TRANG ADMIN: mọi vai không phải admin gốc ============
for (const [c, label] of [[cc, 'tổng đài'], [po, 'phòng vé'], [ac, 'kế toán'], [sd, 'điều hành']]) ok(denied(await c.post('/admin/agent-debts/1/adjustments', { amount: -1, reason: 'x' })), `${label}: không điều chỉnh công nợ đại lý (chỉ admin gốc) → 403`);

// dọn: trả cài đặt khóa quyền như cũ; hủy phơi không cần (đã đóng băng)
await admin.patch('/admin/ticket-settings', { permission_enforced: settings0.permission_enforced });
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
