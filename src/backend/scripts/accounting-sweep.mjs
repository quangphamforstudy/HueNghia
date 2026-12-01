// Quét module Kế toán (ERD_KeToan): danh mục chi, yêu cầu chi → duyệt / từ chối / hủy (người duyệt ≠ người nhập, revision), phiếu chi (lập / hủy), doanh thu + duyệt phơi đóng băng,
// báo cáo lãi / lỗ, sổ dầu, tài sản cố định (khấu hao), công nợ đối tác, đăng kiểm xe, phạm vi + phân quyền.
// CHỈ chạy trên DB test nhân bản (cấp thêm quyền kế toán cho tài khoản demo bằng SQL). Cách chạy:
//   API=http://localhost:8091/api TEST_DB=huenghia_t2_test npm run test:accounting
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
  put = (p, b) => this.call('PUT', p, b);
}
const code = (r) => r.j?.error?.code;
const sfx = Date.now().toString().slice(-6); let seq = 0;
const phone = () => `09${sfx}${String(++seq).padStart(2, '0')}`.slice(0, 10).padEnd(10, '0');
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập', r);

psql(`UPDATE users SET must_change_password = false, failed_login_count = 0, failed_login_at = NULL, failed_login_locked_at = NULL WHERE username IN ('an.tongdai', 'ha.hr')`); // sweep khác (hr) có thể để lại cờ đổi mật khẩu
// nhân viên tổng đài: cấp quyền tạo yêu cầu chi + duyệt (khác admin) để kiểm "người duyệt ≠ người nhập"
const tong = new Client();
psql(`INSERT INTO employee_type_permissions (employee_type_id, permission_key)
      SELECT e.employee_type_id, k FROM users u JOIN employees e ON e.id = u.employee_id, unnest(ARRAY['create_expense_request','approve_expense_request']) k WHERE u.username = 'an.tongdai' ON CONFLICT DO NOTHING`);
r = await tong.post('/auth/login', { username: 'an.tongdai', password: 'Demo12345' });
ok(r.s === 200, 'an.tongdai đăng nhập', r);
const noPerm = new Client();
const hrLogin = await noPerm.post('/auth/login', { username: 'ha.hr', password: 'Demo12345' });

// ---------- 0. dùng chung + phân quyền ----------
const opt = (await admin.get('/accounting/options')).j;
ok(opt.stations.length > 0 && opt.vehicles.length > 0 && 'default_station_id' in opt && Array.isArray(opt.drivers), 'options', opt);
ok((await new Client().get('/accounting/options')).s === 401, 'chưa đăng nhập → 401');
if (hrLogin.s === 200) ok((await noPerm.get('/accounting/expense-groups')).s === 403 && (await noPerm.get('/accounting/revenue')).s === 403 && (await noPerm.get('/accounting/fuel-logs')).s === 403, 'HR không có khóa kế toán → 403');
const myStation = (await tong.get('/accounting/options')).j;
ok(myStation.stations.length > 0 && myStation.default_station_id != null, 'tổng đài thấy trạm của mình', myStation);
const stA = opt.stations[0];

// ---------- 1. danh mục chi ----------
const GN = `Nhóm test ${sfx}`;
r = await admin.post('/accounting/expense-groups', { name: GN });
ok(r.s === 201 && r.j.group_id, 'tạo nhóm chi', r);
const G = r.j.group_id;
ok(code(await admin.post('/accounting/expense-groups', { name: GN.toUpperCase() })) === 'NAME_TAKEN', 'trùng tên nhóm (không phân biệt hoa thường) → 409 NAME_TAKEN');
ok((await admin.post('/accounting/expense-groups', { name: '' })).s === 422, 'nhóm thiếu tên → 422');
r = await admin.post('/accounting/expense-categories', { group_id: G, name: `Hạng mục ${sfx}` });
ok(r.s === 201, 'tạo hạng mục chi', r);
const C = r.j.category_id;
ok(code(await admin.post('/accounting/expense-categories', { group_id: G, name: `Hạng mục ${sfx}` })) === 'NAME_TAKEN', 'trùng hạng mục trong nhóm → 409');
ok((await admin.post('/accounting/expense-categories', { group_id: 99999999, name: 'x' })).s === 422, 'nhóm không tồn tại → 422');
let groups = (await admin.get('/accounting/expense-groups')).j;
ok(groups.find((g) => g.group_id === G)?.categories.some((c) => c.category_id === C), 'danh mục trả kèm hạng mục');
ok((await tong.post('/accounting/expense-groups', { name: 'x' })).s === 403, 'không có manage_chi_categories → 403');
const C2 = (await admin.post('/accounting/expense-categories', { group_id: G, name: `Hạng mục tắt ${sfx}` })).j.category_id;
ok((await admin.patch(`/accounting/expense-categories/${C2}`, { name: `Hạng mục tắt ${sfx}`, is_active: false })).s === 200, 'tắt hạng mục (không xóa cứng)');

// ---------- 2. yêu cầu chi ----------
const body = (o = {}) => ({ station_id: stA.id, category_id: C, vehicle_id: opt.vehicles[0].id, payee: 'Cây xăng A', amount: 1_500_000, reason: 'Đổ dầu', ...o });
r = await tong.post('/accounting/expense-requests', body({ station_id: myStation.default_station_id }));
ok(r.s === 201 && /^YCC-\d{4}$/.test(r.j.request_code) && r.j.status === 'PENDING' && r.j.revision === 1, 'tổng đài tạo yêu cầu chi', r);
const R1 = r.j;
ok((await tong.post('/accounting/expense-requests', body({ station_id: myStation.default_station_id, category_id: C2 }))).s === 422, 'hạng mục đã tắt → 422');
ok((await tong.post('/accounting/expense-requests', body({ amount: 0 }))).s === 422 && (await tong.post('/accounting/expense-requests', body({ amount: 1.5 }))).s === 422 && (await tong.post('/accounting/expense-requests', body({ payee: '' }))).s === 422, 'số tiền 0 / lẻ / người nhận trống → 422');
ok((await tong.post('/accounting/expense-requests', body({ station_id: myStation.default_station_id, vehicle_id: 99999999 }))).s === 422, 'xe không tồn tại → 422');
const farStation = opt.stations.find((s) => !myStation.stations.some((m) => m.id === s.id));
if (farStation) ok((await tong.post('/accounting/expense-requests', body({ station_id: farStation.id }))).s === 403, 'trạm ngoài phạm vi → 403 (K9)');
ok((await tong.get('/accounting/expense-requests?scope=mine')).j.some((x) => x.request_id === R1.request_id), 'scope=mine thấy yêu cầu của mình');
ok((await tong.get('/accounting/expense-requests?scope=all')).s === 200, 'có approve_expense_request nên scope=all dùng được');
// sửa: chỉ người nhập, khi PENDING, kèm revision
r = await tong.patch(`/accounting/expense-requests/${R1.request_id}`, { ...body({ station_id: myStation.default_station_id, amount: 1_600_000 }), revision: 1 });
ok(r.s === 200 && r.j.revision === 2 && r.j.amount === 1_600_000, 'sửa yêu cầu → revision tăng', r);
ok(code(await tong.patch(`/accounting/expense-requests/${R1.request_id}`, { ...body({ station_id: myStation.default_station_id }), revision: 1 })) === 'STALE', 'sửa với revision cũ → 409 STALE');
ok((await admin.patch(`/accounting/expense-requests/${R1.request_id}`, { ...body(), revision: 2 })).s === 403, 'người khác không sửa được yêu cầu');
// duyệt
ok(code(await admin.post(`/accounting/expense-requests/${R1.request_id}/approve`, { revision: 1, payment_method: 'Tiền mặt' })) === 'STALE', 'duyệt với revision cũ → 409 STALE');
ok((await tong.post(`/accounting/expense-requests/${R1.request_id}/approve`, { revision: 2, payment_method: 'Tiền mặt' })).s === 403, 'người nhập tự duyệt → 403');
ok((await admin.post(`/accounting/expense-requests/${R1.request_id}/approve`, { revision: 2, payment_method: 'Séc' })).s === 422, 'phương thức sai → 422');
r = await admin.post(`/accounting/expense-requests/${R1.request_id}/approve`, { revision: 2, payment_method: 'Chuyển khoản' });
ok(r.s === 200 && r.j.status === 'APPROVED' && /^CHI-\d{4}$/.test(r.j.voucher_code), 'admin duyệt → sinh đúng 1 phiếu chi', r);
const V1code = r.j.voucher_code;
ok(code(await admin.post(`/accounting/expense-requests/${R1.request_id}/approve`, { revision: 2, payment_method: 'Tiền mặt' })) === 'NOT_PENDING', 'duyệt lần 2 → 409 NOT_PENDING');
ok(code(await tong.post(`/accounting/expense-requests/${R1.request_id}/cancel`, { reason: 'x' })) === 'NOT_PENDING', 'hủy yêu cầu đã duyệt → 409');
// từ chối + hủy
const R2 = (await tong.post('/accounting/expense-requests', body({ station_id: myStation.default_station_id }))).j;
ok((await admin.post(`/accounting/expense-requests/${R2.request_id}/reject`, { revision: 1, reason: '' })).s === 422, 'từ chối thiếu lý do → 422');
r = await admin.post(`/accounting/expense-requests/${R2.request_id}/reject`, { revision: 1, reason: 'Chưa hợp lệ' });
ok(r.s === 200 && r.j.status === 'REJECTED' && r.j.reject_reason === 'Chưa hợp lệ', 'từ chối', r);
const R3 = (await tong.post('/accounting/expense-requests', body({ station_id: myStation.default_station_id }))).j;
r = await tong.post(`/accounting/expense-requests/${R3.request_id}/cancel`, { reason: 'nhập nhầm' });
ok(r.s === 200, 'người nhập hủy yêu cầu của mình', r);
ok((await admin.get('/accounting/expense-requests?scope=all&status=CANCELLED')).j.some((x) => x.request_id === R3.request_id && x.cancel_reason === 'nhập nhầm'), 'lọc theo trạng thái CANCELLED');
const R4 = (await tong.post('/accounting/expense-requests', body({ station_id: myStation.default_station_id }))).j;
ok((await admin.post(`/accounting/expense-requests/${R4.request_id}/cancel`, { reason: 'duyệt viên hủy' })).s === 200, 'người có approve hủy yêu cầu của người khác');
const R5 = (await admin.post('/accounting/expense-requests', body())).j;
ok(R5 === undefined || R5.request_id === undefined ? true : (await admin.post(`/accounting/expense-requests/${R5.request_id}/approve`, { revision: 1, payment_method: 'Tiền mặt' })).s === 403, 'admin gốc tự duyệt yêu cầu của mình → 403 (K5)');
ok((await admin.get('/accounting/expense-requests?scope=all&status=BAY')).s === 422, 'trạng thái lạ → 422');
ok(psqlFails(`UPDATE expense_requests SET status = 'APPROVED', decided_by = requester_user_id, decided_at = now() WHERE id = ${R5?.request_id ?? 0} AND is_legacy = false RETURNING id`) || R5?.request_id == null, 'DB chặn người duyệt = người nhập (CHECK K5)');

// ---------- 3. phiếu chi ----------
let vs = (await admin.get('/accounting/expense-vouchers')).j;
const V1 = vs.find((v) => v.voucher_code === V1code);
ok(V1 && V1.source === 'REQUEST' && V1.request_code === R1.request_code && V1.amount === 1_600_000 && V1.payment_method === 'Chuyển khoản' && V1.status === 'PAID', 'phiếu chi sinh từ yêu cầu (số tiền sao chép)', V1);
r = await admin.post('/accounting/expense-vouchers', { station_id: stA.id, category_id: C, vehicle_id: null, payee: 'NCC B', amount: 700_000, voucher_date: day(0), payment_method: 'Tiền mặt', note: 'trực tiếp' });
ok(r.s === 201 && /^CHI-\d{4}$/.test(r.j.voucher_code), 'lập phiếu chi trực tiếp', r);
const V2 = r.j;
ok((await admin.post('/accounting/expense-vouchers', { station_id: stA.id, category_id: C, payee: 'x', amount: -5, voucher_date: day(0), payment_method: 'Tiền mặt' })).s === 422 && (await admin.post('/accounting/expense-vouchers', { station_id: stA.id, category_id: C, payee: 'x', amount: 5, voucher_date: '2026-13-45', payment_method: 'Tiền mặt' })).s === 422, 'phiếu chi sai số tiền / ngày → 422');
ok((await tong.get('/accounting/expense-vouchers')).s === 403, 'không có manage_chi_ledger → 403');
ok(psqlFails(`UPDATE expense_vouchers SET amount = 1 WHERE voucher_code = '${V2.voucher_code}'`) && psqlFails(`DELETE FROM expense_vouchers WHERE voucher_code = '${V2.voucher_code}'`), 'DB chặn sửa / xóa phiếu chi (chỉ hủy)');
ok((await admin.post(`/accounting/expense-vouchers/${V2.voucher_id}/void`, { reason: '' })).s === 422, 'hủy phiếu thiếu lý do → 422');
// phiếu gắn thanh toán công nợ chưa hủy không hủy được
const DEBT = (await admin.post('/accounting/partner-debts', { direction: 'PAYABLE', partner_name: `NCC ${sfx}`, category: 'Tiền dầu', total_amount: 3_000_000, due_date: day(10), note: 'n' })).j;
ok(DEBT?.debt_id && /^CN-\d{3}$/.test(DEBT.debt_code), 'tạo công nợ phải trả', DEBT);
psql(`INSERT INTO partner_debt_payments (debt_id, paid_at, amount, method, expense_voucher_id, created_by) SELECT ${DEBT.debt_id}, now()::date, 700000, 'Tiền mặt', ${V2.voucher_id}, user_id FROM users WHERE username = 'admin'`);
ok(code(await admin.post(`/accounting/expense-vouchers/${V2.voucher_id}/void`, { reason: 'nhầm' })) === 'HAS_DEBT_PAYMENT', 'phiếu gắn thanh toán công nợ → 409 HAS_DEBT_PAYMENT');
const pay0 = (await admin.get(`/accounting/partner-debts/${DEBT.debt_id}`)).j.payments[0];
ok((await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/payments/${pay0.payment_id}/void`, { reason: 'gỡ liên kết' })).s === 200, 'hủy dòng thanh toán công nợ');
ok((await admin.post(`/accounting/expense-vouchers/${V2.voucher_id}/void`, { reason: 'nhập sai' })).s === 200, 'hủy phiếu chi (VOID)');
ok(code(await admin.post(`/accounting/expense-vouchers/${V2.voucher_id}/void`, { reason: 'lần 2' })) === 'ALREADY_VOID', 'hủy lần 2 → 409');
vs = (await admin.get(`/accounting/expense-vouchers?status=VOID`)).j;
ok(vs.some((v) => v.voucher_id === V2.voucher_id && v.void_reason === 'nhập sai' && v.void_by_name), 'lọc phiếu VOID + lý do');

// ---------- 4. công nợ đối tác ----------
let d = (await admin.get(`/accounting/partner-debts/${DEBT.debt_id}`)).j;
ok(d.total_amount === 3_000_000 && d.paid_amount === 0 && d.remaining_amount === 3_000_000 && d.status === 'OPEN', 'công nợ: đã trả / còn nợ suy từ dòng thanh toán (dòng hủy không tính)', d);
ok((await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/payments`, { paid_at: day(0), amount: 3_000_001, method: 'Tiền mặt' })).s === 422, 'thanh toán vượt tổng nợ → 422');
ok((await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/payments`, { paid_at: day(0), amount: 1_000_000, method: 'VETC' })).s === 422, 'phương thức công nợ chỉ Tiền mặt | Chuyển khoản → 422');
r = await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/payments`, { paid_at: day(0), amount: 3_000_000, method: 'Chuyển khoản', note: 'trả đủ' });
ok(r.s === 201, 'trả đủ', r);
d = (await admin.get(`/accounting/partner-debts/${DEBT.debt_id}`)).j;
ok(d.status === 'SETTLED' && d.remaining_amount === 0, 'đủ tiền → SETTLED', d);
ok((await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/cancel`)).s === 409, 'đã có thanh toán chưa hủy → không hủy được');
const live = d.payments.find((p) => !p.voided_at);
await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/payments/${live.payment_id}/void`, { reason: 'gỡ' });
ok((await admin.get(`/accounting/partner-debts/${DEBT.debt_id}`)).j.status === 'OPEN', 'hủy thanh toán → quay lại OPEN');
ok((await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/cancel`)).s === 200, 'hủy công nợ chưa có thanh toán');
ok(code(await admin.post(`/accounting/partner-debts/${DEBT.debt_id}/payments`, { paid_at: day(0), amount: 1, method: 'Tiền mặt' })) === 'DEBT_CANCELLED', 'không thanh toán công nợ đã hủy');
const rec = (await admin.post('/accounting/partner-debts', { direction: 'RECEIVABLE', partner_name: `KH ${sfx}`, category: 'Phải thu khác', total_amount: 500000, due_date: null })).j;
ok((await admin.get('/accounting/partner-debts?direction=RECEIVABLE')).j.some((x) => x.debt_id === rec.debt_id) && !(await admin.get('/accounting/partner-debts?direction=PAYABLE')).j.some((x) => x.debt_id === rec.debt_id), 'lọc theo chiều công nợ');
ok((await admin.post('/accounting/partner-debts', { direction: 'X', partner_name: 'a', category: 'a', total_amount: 5 })).s === 422 && (await admin.post('/accounting/partner-debts', { direction: 'PAYABLE', partner_name: 'a', category: 'a', total_amount: 0 })).s === 422, 'công nợ sai dữ liệu → 422');

// ---------- 5. sổ dầu / tài sản / đăng kiểm ----------
const veh = opt.vehicles[0];
r = await admin.post('/accounting/fuel-logs', { log_date: day(-1), vehicle_id: veh.id, driver_id: opt.drivers[0]?.id ?? null, trip_code: 'T-001', distance_km: 300, fuel_liters: 95.5, standard_l_per_100km: 30, fuel_cost: 2_100_000, fuel_station: 'Petrolimex', note: 'n' });
ok(r.s === 201, 'ghi sổ dầu', r);
const fl = (await admin.get('/accounting/fuel-logs')).j[0];
ok(fl.plate === veh.plate && fl.actual_l_per_100km === 31.83 && fl.standard_l_per_100km === 30, 'sổ dầu: tiêu hao thực tế suy ra = 31,83 l/100km', fl);
ok((await admin.post('/accounting/fuel-logs', { log_date: day(0), vehicle_id: veh.id, distance_km: 0, fuel_liters: 1, standard_l_per_100km: 30, fuel_cost: 1 })).s === 422 && (await admin.post('/accounting/fuel-logs', { log_date: day(0), vehicle_id: 99999999, distance_km: 5, fuel_liters: 1, standard_l_per_100km: 30, fuel_cost: 1 })).s === 422, 'sổ dầu: km = 0 / xe lạ → 422');
const AC = `TS-${sfx}`;
r = await admin.post('/accounting/fixed-assets', { asset_code: AC, name: 'Máy in', category: 'Thiết bị công nghệ', vehicle_id: null, original_value: 12_000_000, useful_months: 24, in_service_date: day(-70), status: 'Đang sử dụng' });
ok(r.s === 201, 'thêm tài sản cố định', r);
const as = (await admin.get('/accounting/fixed-assets')).j.find((a) => a.asset_code === AC);
ok(as.monthly_dep === 500000 && as.months_used === 2 && as.accumulated_dep === 1_000_000 && as.remaining_value === 11_000_000, 'khấu hao suy ra (không lưu)', as);
ok(code(await admin.post('/accounting/fixed-assets', { asset_code: AC, name: 'x', category: 'x', original_value: 1, useful_months: 1, in_service_date: day(0), status: 'x' })) === 'CODE_TAKEN', 'trùng mã tài sản → 409');
ok((await admin.post('/accounting/fixed-assets', { asset_code: 'Z', name: 'x', category: 'x', original_value: 0, useful_months: 1, in_service_date: day(0), status: 'x' })).s === 422, 'nguyên giá 0 → 422');
r = await admin.put(`/accounting/vehicle-compliance/${veh.id}`, { inspection_due_date: day(-5), compulsory_insurance_due_date: day(400), hull_insurance_due_date: null, badge_due_date: null, note: 'đăng kiểm trễ' });
ok(r.s === 200 || r.s === 204, 'cập nhật hạn xe', r);
let cp = (await admin.get('/accounting/vehicle-compliance')).j.find((x) => x.vehicle_id === veh.id);
ok(cp.status === 'Expired' && cp.inspection_due_date === day(-5), 'quá hạn đăng kiểm → Expired', cp);
await admin.put(`/accounting/vehicle-compliance/${veh.id}`, { inspection_due_date: day(10), compulsory_insurance_due_date: day(400) });
ok((await admin.get('/accounting/vehicle-compliance')).j.find((x) => x.vehicle_id === veh.id).status === 'Warning', 'còn 10 ngày → Warning');
await admin.put(`/accounting/vehicle-compliance/${veh.id}`, { inspection_due_date: day(300), compulsory_insurance_due_date: day(400) });
ok((await admin.get('/accounting/vehicle-compliance')).j.find((x) => x.vehicle_id === veh.id).status === 'Safe', 'còn xa → Safe');
ok((await admin.put('/accounting/vehicle-compliance/99999999', { inspection_due_date: day(1) })).s === 404 && (await admin.put(`/accounting/vehicle-compliance/${veh.id}`, { inspection_due_date: 'xx' })).s === 422, 'xe lạ → 404, ngày sai → 422');
ok((await tong.get('/accounting/fixed-assets')).s === 403 && (await tong.post('/accounting/fuel-logs', {})).s === 403, 'sổ nghiệp vụ cần view_ledgers / manage_ledgers → 403');

// ---------- 6. doanh thu: phơi đóng băng + duyệt ----------
const [dirs, routes, stations, vtypes, vehicles, employees] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employees'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((x) => x.active && routes.some((y) => y.direction_id === x.id && y.active));
const route = routes.find((x) => x.direction_id === dir.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir.to_region_id);
const lineType = vtypes.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const lveh = vehicles.find((v) => v.is_active && v.vehicle_type_id === lineType.id);
const driver = employees.find((e) => e.license);
const pastDate = day(-200 - Math.floor(Math.random() * 100));
const mk = async (n, crew) => (await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '06:00', vehicle_type_id: lineType.id, name: `Phơi KT ${sfx}-${n}`, note: null, pickup_station_ids: [], depart_date: day(20 + Math.floor(Math.random() * 600)), vehicle_id: crew ? lveh.id : null, driver_id: crew ? driver.id : null, helper_id: null })).j;
const T1 = await mk(1, true);
const T2 = await mk(2, true);
const seat = async (t) => (await admin.get(`/booking/trips/${t.id}/seat-map`)).j.seats.find((s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra').seat_code;
const info = { customer_name: `Khách KT ${sfx}`, phone: phone(), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null };
ok([200, 201].includes((await admin.post('/booking/tickets/sell', { trip_id: T1.id, seat_codes: [await seat(T1)], ...info, payment_method: 'Tiền mặt', rebook: false })).s), 'bán vé phơi 1');
ok([200, 201].includes((await admin.post('/booking/tickets/sell', { trip_id: T2.id, seat_codes: [await seat(T2)], ...info, phone: phone(), payment_method: 'Chuyển khoản', rebook: false })).s), 'bán vé phơi 2');
for (const t of [T1, T2]) await admin.post(`/closing/trips/${t.id}/depart`, { advance_amount: 500000 });
ok((await admin.post(`/closing/trips/${T1.id}/freeze`, { note: 'kt' })).s === 200, 'đóng băng phơi 1 (phơi 2 để chưa đóng băng)');
psql(`ALTER TABLE trips DISABLE TRIGGER USER; UPDATE trips SET trip_date = '${pastDate}' WHERE id IN (${T1.id}, ${T2.id}); UPDATE trip_manifests SET trip_date = '${pastDate}' WHERE trip_id IN (${T1.id}, ${T2.id}); ALTER TABLE trips ENABLE TRIGGER USER;`);
let rv = (await admin.get(`/accounting/revenue?from=${pastDate}&to=${pastDate}`)).j;
const rt = rv.trips.find((x) => x.trip_id === T1.id);
ok(rt && rt.total_amount === 250000 && rt.cash_amount === 250000 && rt.transfer_amount === 0 && rt.approved_at == null && rt.trip_date === pastDate && rt.plate === lveh.plate, 'doanh thu: phơi đã đóng băng có số liệu', rt);
ok(!rv.trips.some((x) => x.trip_id === T2.id) && rv.unfrozen.some((x) => x.trip_id === T2.id), 'phơi chưa đóng băng chỉ nằm ở unfrozen (K2)', rv.unfrozen);
ok((await admin.get('/accounting/revenue?from=2026-13-45')).s === 422, 'ngày sai → 422');
ok((await tong.get('/accounting/revenue')).s === 403, 'không có khóa doanh thu → 403');
r = await admin.post('/accounting/revenue/approve', { trip_ids: [T1.id, T2.id, 99999999] });
ok(r.s === 200 && r.j.find((x) => x.trip_id === T1.id).ok === true && r.j.find((x) => x.trip_id === T2.id).ok === false && r.j.find((x) => x.trip_id === 99999999).ok === false, 'duyệt từng phơi một giao dịch: ok / chưa đóng băng / không có', r.j);
rv = (await admin.get(`/accounting/revenue?from=${pastDate}&to=${pastDate}`)).j;
ok(rv.trips.find((x) => x.trip_id === T1.id).approved_at != null, 'phơi đã duyệt có approved_at');
ok((await admin.post('/accounting/revenue/approve', { trip_ids: [T1.id] })).j[0].ok === true, 'duyệt lại phơi đã duyệt → bỏ qua, không lỗi');
ok((await admin.get('/admin/activity-logs?entity=trip&limit=50')).j.items.filter((x) => x.event_type === 'approve_revenue').length >= 1, 'nhật ký ghi duyệt doanh thu');

// ---------- 7. báo cáo lãi / lỗ ----------
await admin.post('/accounting/expense-vouchers', { station_id: stA.id, category_id: C, payee: 'NCC báo cáo', amount: 100000, voucher_date: pastDate, payment_method: 'Tiền mặt', note: null });
const pl = (await admin.get(`/accounting/reports/profit-loss?period=day&date=${pastDate}`)).j;
ok(pl.from === pastDate && pl.to === pastDate && pl.ticket_revenue === 250000 && pl.total_expense === pl.expense_lines.reduce((a, l) => a + l.amount, 0) + pl.advance_spent && pl.profit === pl.total_income - pl.total_expense && pl.unfrozen_count >= 1, 'lãi / lỗ ngày: doanh thu đóng băng, chi, chưa đóng băng', pl);
ok(pl.expense_lines.some((l) => l.group_name === GN && l.amount === 100000), 'dòng chi theo nhóm / hạng mục chỉ gồm phiếu PAID');
for (const p of ['week', 'month', 'quarter', 'year']) ok((await admin.get(`/accounting/reports/profit-loss?period=${p}&date=${pastDate}`)).j.ticket_revenue >= 250000, `lãi / lỗ kỳ ${p} gồm phơi trong kỳ`);
ok((await admin.get('/accounting/reports/profit-loss?period=hour')).s === 422 && (await admin.get('/accounting/reports/profit-loss?date=abc')).s === 422, 'kỳ / ngày sai → 422');
ok((await tong.get('/accounting/reports/profit-loss')).s === 403, 'không có view_revenue_overview → 403');

psql(`DELETE FROM employee_type_permissions WHERE permission_key IN ('create_expense_request', 'approve_expense_request') AND employee_type_id = (SELECT e.employee_type_id FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.username = 'an.tongdai')`); // trả quyền loại tổng đài như cũ
console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
