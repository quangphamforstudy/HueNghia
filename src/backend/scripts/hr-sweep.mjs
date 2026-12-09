// Quét API Nhân sự end-to-end theo hợp đồng của frontend (entities/staff, entities/account) và Plan/ERD_NhanSu_PhanQuyen.mmd v3.1.
// Cần backend đang chạy + DB đã seed (admin gốc + dữ liệu mẫu nhân sự, mạng lưới tuyến). Mật khẩu admin: thử Admin12345 rồi ChangeMe123; tài khoản mẫu: Demo12345.
// Test KHÔNG xoá được dữ liệu (nhân viên / tài khoản / loại không có API xoá) nên nên chạy trên DB test sao chép từ DB dev:
//   docker compose exec db psql -U huenghia -d postgres -c "CREATE DATABASE huenghia_test TEMPLATE huenghia"  rồi chạy API với DATABASE_URL trỏ tới nó.
// Chạy: API=http://localhost:8082/api npm run test:hr
const B = process.env.API ?? 'http://localhost:8080/api';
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
  del = (p) => this.call('DELETE', p);
}
const code = (r) => r.j?.error?.code;
const msg = (r) => r.j?.error?.message ?? '';
const sfx = Date.now().toString().slice(-5);
const login = async (u, p) => { const c = new Client(); const r = await c.post('/auth/login', { username: u, password: p }); return { c, r }; };

// ---------- đăng nhập admin gốc ----------
const anon = new Client();
for (const p of ['permission-groups', 'permission-catalog', 'employee-types', 'employment-statuses', 'employees', 'users']) ok((await anon.get('/admin/' + p)).s === 401, `401 khi chưa đăng nhập GET /admin/${p}`);
let { c: root, r } = await login('admin', 'Admin12345');
if (r.s !== 200) { ({ c: root, r } = await login('admin', 'ChangeMe123')); await root.post('/auth/change-password', { current_password: 'ChangeMe123', new_password: 'Admin12345' }); }
ok(r.s === 200 && r.j.user.role.code === 'admin' && r.j.user.role.id === 0, 'admin gốc đăng nhập: role.code = admin', r.j);
const catalogSize = (await root.get('/admin/permission-catalog')).j.length; // danh mục tăng theo từng khóa mới (freeze_trip, view_trip_history, manage_trip_templates…): so với danh mục thật, không cố định số
ok(r.j.permissions.length === catalogSize && catalogSize >= 46, `admin gốc có đủ ${catalogSize} quyền của danh mục`, r.j.permissions.length);

// ---------- danh mục + dữ liệu mẫu (khớp dữ liệu giả của frontend) ----------
const groups = (await root.get('/admin/permission-groups')).j;
const catalog = (await root.get('/admin/permission-catalog')).j;
ok(groups.length === 7 && groups[0].key === 'ticket_seat' && groups[4].key === 'hr_system' && groups[5].key === 'agent' && groups[6].key === 'parking', 'permission-groups: 7 nhóm theo thứ tự (Giữ xe cuối)', groups);
ok(catalog.length === catalogSize && new Set(catalog.map((p) => p.key)).size === catalog.length && catalog.filter((p) => p.protects_holder).map((p) => p.key).sort().join() === 'manage_accounts,manage_hr', 'permission-catalog: khóa không trùng, protects_holder = manage_hr + manage_accounts');
ok(catalog.every((p) => groups.some((g) => g.key === p.group_key) && typeof p.label === 'string' && 'description' in p && typeof p.sort_order === 'number'), 'mỗi quyền đủ trường + thuộc một nhóm');
const statuses = (await root.get('/admin/employment-statuses')).j;
ok(statuses.map((s) => `${s.code}:${s.locks_account}`).join() === 'working:false,suspended:true,left:true' && statuses.every((s) => s.is_system), 'employment-statuses: working / suspended / left', statuses);
let types = (await root.get('/admin/employee-types')).j;
const T = (c) => types.find((t) => t.code === c);
ok(types.length >= 11 && T('hr')?.permissions.length === 4 && T('hr').grantable_permissions.join() === 'book_ticket,sell_ticket', 'employee-types: loại Nhân sự có 4 quyền + 2 quyền được cấp', T('hr'));
ok(T('driver').requires_license && T('shuttle_driver').requires_license && !T('helper').requires_license, 'requires_license: tài xế có, phụ xe không');
ok(T('dispatch_manager').is_active === false && T('cashier').permissions.length === 0, 'loại ngừng dùng + loại 0 quyền hợp lệ');
ok(types.every((t) => /^[a-z][a-z0-9_]{1,31}$/.test(t.code) && typeof t.employee_count === 'number' && Array.isArray(t.permissions) && t.created_at), 'mỗi loại: mã đúng CHECK, employee_count, permissions[]');
let employees = (await root.get('/admin/employees')).j;
const E = (name) => employees.find((e) => e.full_name === name);
const ha = E('Phạm Thu Hà');
ok(employees.length >= 7 && /^NV\d{5,}$/.test(ha.employee_code) && ha.username === 'ha.hr' && ha.region_keys.join() === 'SG,BD,CT,AG', 'employees: dữ liệu mẫu (Phạm Thu Hà, mã NV từ sequence, khu vực theo thứ tự tỉnh)', ha);
ok(E('Võ Minh Dũng').license === 'E' && E('Võ Minh Dũng').license_expiry === '2026-11-02' && E('Hoàng Thị Phương').left_date === '2026-08-31' && E('Hoàng Thị Phương').status_code === 'left', 'bằng lái + nghỉ việc đúng định dạng YYYY-MM-DD');
ok(E('Đặng Quốc Em').status_code === 'suspended' && E('Đặng Quốc Em').note === 'Nghỉ ốm dài ngày', 'nhân viên tạm ngưng + ghi chú');
ok(employees.every((e) => Array.isArray(e.station_ids) && Array.isArray(e.region_keys) && ('primary_station_id' in e) && e.created_at), 'mỗi nhân viên đủ trường station_ids / region_keys / primary_station_id');
let users = (await root.get('/admin/users')).j;
const U = (n) => users.find((u) => u.username === n);
ok(users[0].username === 'admin' && users[0].employee_id === null && U('ha.hr').employee_id === ha.id && U('bich.phongve').is_active === false && U('bich.phongve').lock_reason === 'Nghi lộ mật khẩu' && U('an.tongdai').must_change_password, 'users: admin gốc đầu danh sách (employee_id null), khóa + lý do, phải đổi mật khẩu', users.map((u) => u.username));
ok(users.every((u) => !('password_hash' in u) && u.user_id && u.created_at), 'users không bao giờ trả password_hash');
const stations = (await root.get('/admin/stations')).j;
const ST = (n) => stations.find((s) => s.name === n);
const stMD = ST('Bến xe Miền Đông'), stBD = ST('Bến xe Bình Dương'), stLX = ST('Bến xe Long Xuyên');
ok(E('Lê Văn Cường').station_ids.join() === String(stBD.id) && E('Lê Văn Cường').primary_station_id === stBD.id, 'trạm mẫu khớp theo tên trạm (Lê Văn Cường ở Bến xe Bình Dương)');
const stationsForForm = (await root.get('/stations')).j;
ok(stationsForForm.every((s) => s.region && s.region_name) && stationsForForm.length >= 6, '/stations có region + region_name cho form nhân viên');

// ---------- đăng nhập các tài khoản mẫu ----------
const hr = await login('ha.hr', 'Demo12345');
ok(hr.r.s === 200 && hr.r.j.user.role.code === 'hr' && hr.r.j.user.role.name === 'Nhân sự' && hr.r.j.permissions.sort().join() === 'manage_accounts,manage_hr,view_activity_logs,view_staff_stats', 'HR đăng nhập: role = loại nhân viên, quyền = quyền của loại', hr.r.j);
const an = await login('an.tongdai', 'Demo12345');
ok(an.r.s === 200 && an.r.j.user.must_change_password === true && code(await an.c.get('/admin/employees')) === 'PASSWORD_CHANGE_REQUIRED', 'tài khoản must_change_password: đăng nhập được nhưng chỉ đổi mật khẩu');
r = await login('bich.phongve', 'Demo12345');
ok(r.r.s === 403 && code(r.r) === 'ACCOUNT_INACTIVE', 'tài khoản đang khóa → 403 ACCOUNT_INACTIVE', r.r);
r = await login('em.phuxe', 'Demo12345');
ok(r.r.s === 403 && code(r.r) === 'ACCOUNT_INACTIVE', 'nhân viên tạm ngưng (trạng thái khóa) → không đăng nhập được', r.r);
ok((await login('ha.hr', 'sai-mat-khau')).r.s === 401 && (await login('khong.co', 'Demo12345')).r.s === 401, 'sai mật khẩu / không có tài khoản → 401');
// một tài khoản chỉ có một phiên: đăng xuất phiên ha.hr trước, thử đăng nhập bằng chữ HOA, rồi đăng nhập lại phiên cho các bước sau
await hr.c.post('/auth/logout', {});
{ const up = await login('HA.HR', 'Demo12345'); ok(up.r.s === 200, 'tên đăng nhập không phân biệt hoa thường'); await up.c.post('/auth/logout', {}); }
await hr.c.post('/auth/login', { username: 'ha.hr', password: 'Demo12345' });
ok((await hr.c.get('/auth/session')).j?.user?.role?.name === 'Nhân sự', 'GET /auth/session trả role theo loại nhân viên');

// ========== LOẠI NHÂN VIÊN ==========
const tb = (o = {}) => ({ name: `Loại thử ${sfx}`, requires_license: false, is_active: true, note: '  ', permissions: ['sell_ticket'], grantable_permissions: ['book_ticket'], ...o });
r = await root.post('/admin/employee-types', tb());
ok(r.s === 201 && r.j.code === `loai_thu_${sfx}` && r.j.note === null && r.j.grantable_permissions.length === 0 && r.j.employee_count === 0, 'POST loại: sinh mã từ tên, ghi chú trống → null, loại thường bỏ grantable', r.j);
const tNormal = r.j;
ok(code(await root.post('/admin/employee-types', tb({ name: `LOẠI THỬ ${sfx}` }))) === 'NAME_EXISTS', 'trùng tên (không phân biệt hoa thường) → 409');
ok((await root.post('/admin/employee-types', tb({ name: 'x'.repeat(101) }))).s === 422, 'tên 101 ký tự → 422');
ok((await root.post('/admin/employee-types', { name: 'thiếu quyền' })).s === 422, 'thiếu mảng permissions → 422');
ok(code(await root.post('/admin/employee-types', tb({ name: 'q1', permissions: ['khong_co'] }))) === 'UNKNOWN_PERMISSION', 'quyền không có trong danh mục → 422');
ok((await root.post('/admin/employee-types', tb({ name: '   ' }))).s === 422, 'tên trống → 422');
r = await root.post('/admin/employee-types', tb({ name: `Nhân sự thử ${sfx}`, permissions: ['manage_hr', 'book_ticket'], grantable_permissions: ['book_ticket', 'manage_accounts', 'sell_ticket'] }));
ok(r.s === 201 && r.j.grantable_permissions.join() === 'book_ticket,sell_ticket', 'loại nhóm HR: quyền được cấp KHÔNG chứa quyền protects_holder (bị lọc)', r.j);
const tHr = r.j;
r = await root.post('/admin/employee-types', tb({ name: `${sfx}!!!`, permissions: [] }));
ok(r.s === 201 && r.j.code === `loai_${sfx}`, 'tên bắt đầu bằng số / ký tự lạ → mã có tiền tố loai_', r.j);
ok((await root.post('/admin/employee-types', tb({ name: `${sfx}???`, permissions: [] }))).j?.code === `loai_${sfx}_2`, 'mã trùng → thêm _2');
r = await root.patch(`/admin/employee-types/${tNormal.id}`, tb({ name: `Loại thử ${sfx} đổi tên`, requires_license: true, permissions: [], is_active: false, note: 'ghi chú' }));
ok(r.s === 200 && r.j.code === tNormal.code && r.j.name.endsWith('đổi tên') && r.j.permissions.length === 0 && r.j.is_active === false && r.j.requires_license, 'PATCH: đổi tên không đổi mã; về 0 quyền; ngừng dùng', r.j);
ok((await root.patch(`/admin/employee-types/${tNormal.id}`, {})).s === 200, 'PATCH {} không đổi gì → 200');
ok(code(await root.patch(`/admin/employee-types/${tNormal.id}`, { name: T('hr').name })) === 'NAME_EXISTS', 'sửa tên trùng loại khác → 409');
ok((await root.patch(`/admin/employee-types/${tNormal.id}`, { name: `Loại thử ${sfx} đổi tên` })).s === 200, 'sửa giữ tên của chính nó → 200');
ok((await root.patch('/admin/employee-types/99999', { name: 'a' })).s === 404 && (await root.patch('/admin/employee-types/abc', { name: 'a' })).s === 404, 'id không có / sai → 404');
ok(code(await hr.c.post('/admin/employee-types', tb({ name: 'HR không được' }))) === 'FORBIDDEN', 'HR (manage_hr, không phải admin gốc) KHÔNG thêm được loại → 403');
ok((await hr.c.patch(`/admin/employee-types/${tNormal.id}`, { name: 'x' })).s === 403, 'HR KHÔNG sửa được loại → 403');
ok((await hr.c.get('/admin/employee-types')).s === 200, 'HR đọc được danh sách loại');
r = await root.patch(`/admin/employee-types/${tHr.id}`, { permissions: ['book_ticket'], grantable_permissions: ['book_ticket'] });
ok(r.s === 200 && r.j.grantable_permissions.length === 0, 'bỏ hết quyền protects_holder → loại thường, danh sách được cấp bị xoá', r.j);
await root.patch(`/admin/employee-types/${tHr.id}`, { permissions: ['manage_hr', 'book_ticket'], grantable_permissions: ['book_ticket'] });

// ========== NHÂN VIÊN ==========
const typeId = (c) => T(c).id;
const eb = (o = {}) => ({ employee_type_id: typeId('call_center'), full_name: `NV Thử ${sfx}`, phone_number: '0900000000', email: null, address: null, license: null, license_expiry: null, hired_date: '2026-01-01', left_date: null, status_code: 'working', note: null, station_ids: [], primary_station_id: null, region_keys: [], reason: null, ...o });
r = await root.post('/admin/employees', eb({ email: ' a@b.vn ', address: ' 12 Đường Thử ' }));
ok(r.s === 201 && /^NV\d{5,}$/.test(r.j.employee_code) && r.j.status_code === 'working' && r.j.username === null && r.j.email === 'a@b.vn' && r.j.address === '12 Đường Thử', 'POST nhân viên: mã NV tự cấp, chuẩn hoá chuỗi', r.j);
const e1 = r.j;
const n1 = Number(e1.employee_code.slice(2));
r = await root.post('/admin/employees', eb({ full_name: `NV Thử ${sfx} B` }));
ok(Number(r.j?.employee_code.slice(2)) === n1 + 1, 'mã NV tăng dần theo dãy chung', [e1.employee_code, r.j?.employee_code]);
ok((await root.post('/admin/employees', eb({ full_name: '   ' }))).j?.error?.code === 'NAME_REQUIRED', 'họ tên trống → 422');
ok((await root.post('/admin/employees', eb({ employee_type_id: undefined }))).s === 422, 'thiếu loại → 422');
ok(code(await root.post('/admin/employees', eb({ employee_type_id: 9999 }))) === 'TYPE_REQUIRED', 'loại không tồn tại → 422');
ok(code(await root.post('/admin/employees', eb({ employee_type_id: typeId('dispatch_manager') }))) === 'TYPE_INACTIVE', 'loại ngừng dùng → 409 TYPE_INACTIVE');
ok(code(await root.post('/admin/employees', eb({ employee_type_id: typeId('driver') }))) === 'LICENSE_REQUIRED', 'loại có requires_license mà thiếu bằng lái → 422');
ok(code(await root.post('/admin/employees', eb({ employee_type_id: typeId('driver'), license: 'C' }))) === 'LICENSE_REQUIRED', 'thiếu hạn bằng lái → 422');
r = await root.post('/admin/employees', eb({ employee_type_id: typeId('driver'), full_name: `Tài xế thử ${sfx}`, license: ' D ', license_expiry: '2028-01-31' }));
ok(r.s === 201 && r.j.license === 'D' && r.j.license_expiry === '2028-01-31', 'tài xế đủ bằng lái → 201', r.j);
const eDrv = r.j;
ok((await root.post('/admin/employees', eb({ license_expiry: '2026-13-45' }))).j?.error?.code === 'INVALID_DATE', 'hạn bằng lái sai ngày → 422');
ok((await root.post('/admin/employees', eb({ hired_date: '01/01/2026' }))).j?.error?.code === 'INVALID_DATE', 'ngày vào làm sai định dạng → 422');
ok(code(await root.post('/admin/employees', eb({ status_code: 'khong_co' }))) === 'STATUS_INVALID', 'trạng thái không có → 422');
ok(code(await root.post('/admin/employees', eb({ status_code: 'left' }))) === 'LEFT_DATE', 'nghỉ việc mà không có ngày nghỉ → 422');
ok(code(await root.post('/admin/employees', eb({ left_date: '2026-02-01' }))) === 'LEFT_DATE', 'đang làm mà có ngày nghỉ → 422');
ok(code(await root.post('/admin/employees', eb({ status_code: 'left', left_date: '2025-12-31' }))) === 'LEFT_BEFORE_HIRED', 'ngày nghỉ trước ngày vào → 422');
ok(code(await root.post('/admin/employees', eb({ email: 'khong-hop-le' }))) === 'INVALID_EMAIL', 'email sai → 422');
ok(code(await root.post('/admin/employees', eb({ station_ids: [stMD.id] }))) === 'PRIMARY_STATION', 'có trạm mà không có trạm chính → 422');
ok(code(await root.post('/admin/employees', eb({ primary_station_id: stMD.id }))) === 'PRIMARY_STATION', 'có trạm chính mà không có trạm → 422');
ok(code(await root.post('/admin/employees', eb({ station_ids: [stMD.id], primary_station_id: stBD.id }))) === 'PRIMARY_STATION', 'trạm chính không thuộc các trạm đã chọn → 422');
ok(code(await root.post('/admin/employees', eb({ station_ids: [999999], primary_station_id: 999999 }))) === 'INVALID_STATION', 'trạm không tồn tại → 422');
ok(code(await root.post('/admin/employees', eb({ region_keys: ['ZZ'] }))) === 'INVALID_REGION', 'khu vực không tồn tại → 422');
ok((await root.post('/admin/employees', eb({ station_ids: ['a'] }))).s === 422 && (await root.post('/admin/employees', eb({ station_ids: undefined }))).s === 422, 'station_ids sai kiểu / thiếu → 422');
ok((await root.post('/admin/employees', eb({ full_name: 'x'.repeat(201) }))).s === 422, 'họ tên 201 ký tự → 422');
r = await root.post('/admin/employees', eb({ full_name: `NV Trạm ${sfx}`, station_ids: [stMD.id, stBD.id, stBD.id], primary_station_id: stBD.id, region_keys: ['CT', 'SG', 'CT'] }));
ok(r.s === 201 && r.j.station_ids.join() === [stMD.id, stBD.id].sort((a, b) => a - b).join() && r.j.primary_station_id === stBD.id && r.j.region_keys.join() === 'SG,CT', 'trạm + khu vực: gộp trùng, trạm chính, khu vực theo thứ tự tỉnh', r.j);
const eSt = r.j;

// ---- sửa hồ sơ: lý do, lịch sử ----
r = await root.patch(`/admin/employees/${eSt.id}`, { full_name: `NV Trạm ${sfx} sửa`, phone_number: '' });
ok(r.s === 200 && r.j.phone_number === null && r.j.full_name.endsWith('sửa'), 'PATCH một phần: sửa họ tên / xoá SĐT, KHÔNG cần lý do', r.j);
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { station_ids: [stBD.id], primary_station_id: stBD.id })) === 'REASON_REQUIRED', 'đổi trạm mà không có lý do → 422');
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { primary_station_id: stMD.id })) === 'REASON_REQUIRED', 'đổi trạm chính mà không có lý do → 422');
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { region_keys: [] })) === 'REASON_REQUIRED', 'đổi khu vực mà không có lý do → 422');
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { employee_type_id: typeId('ticket_office') })) === 'REASON_REQUIRED', 'đổi loại mà không có lý do → 422');
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { status_code: 'suspended' })) === 'REASON_REQUIRED', 'sang trạng thái khác working mà không có lý do → 422');
r = await root.patch(`/admin/employees/${eSt.id}`, { station_ids: [stBD.id, stLX.id], primary_station_id: stLX.id, region_keys: ['AG'], reason: 'Điều chuyển' });
ok(r.s === 200 && r.j.station_ids.length === 2 && r.j.primary_station_id === stLX.id && r.j.region_keys.join() === 'AG', 'đổi trạm (đóng dòng cũ, mở dòng mới) + khu vực + trạm chính với lý do', r.j);
r = await root.patch(`/admin/employees/${eSt.id}`, { station_ids: [stLX.id], primary_station_id: stLX.id, reason: 'Bỏ bớt trạm' });
ok(r.j.station_ids.join() === String(stLX.id), 'bỏ bớt trạm', r.j);
r = await root.patch(`/admin/employees/${eSt.id}`, { station_ids: [], primary_station_id: null, region_keys: [], reason: 'Gỡ hết' });
ok(r.s === 200 && r.j.station_ids.length === 0 && r.j.primary_station_id === null && r.j.region_keys.length === 0, 'gỡ hết trạm và khu vực', r.j);
r = await root.patch(`/admin/employees/${eSt.id}`, { station_ids: [stMD.id], primary_station_id: stMD.id, reason: 'Gán lại cùng trạm đã đóng' });
ok(r.s === 200 && r.j.station_ids.join() === String(stMD.id), 'gán lại trạm đã từng gỡ (dòng cũ đã đóng, UNIQUE một phần không vướng)', r.j);
r = await root.patch(`/admin/employees/${eSt.id}`, { employee_type_id: typeId('ticket_office'), reason: 'Lên phòng vé' });
ok(r.s === 200 && r.j.employee_type_id === typeId('ticket_office'), 'đổi loại với lý do', r.j);
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { employee_type_id: typeId('driver'), reason: 'x' })) === 'LICENSE_REQUIRED', 'đổi sang loại có requires_license mà chưa có bằng → 422');
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { employee_type_id: typeId('dispatch_manager'), reason: 'x' })) === 'TYPE_INACTIVE', 'đổi sang loại ngừng dùng → 409');
ok((await root.patch(`/admin/employees/${eSt.id}`, { status_code: 'suspended', reason: 'Nghỉ phép dài' })).j?.status_code === 'suspended', 'sang tạm ngưng với lý do');
ok((await root.patch(`/admin/employees/${eSt.id}`, { status_code: 'working' })).j?.status_code === 'working', 'về working KHÔNG cần lý do');
r = await root.patch(`/admin/employees/${eSt.id}`, { status_code: 'left', left_date: '2026-10-01', reason: 'Nghỉ việc' });
ok(r.s === 200 && r.j.left_date === '2026-10-01', 'nghỉ việc kèm ngày nghỉ', r.j);
ok(code(await root.patch(`/admin/employees/${eSt.id}`, { status_code: 'working' })) === 'LEFT_DATE', 'về working mà vẫn còn ngày nghỉ → 422');
r = await root.patch(`/admin/employees/${eSt.id}`, { status_code: 'working', left_date: null, hired_date: '2026-10-05' });
ok(r.s === 200 && r.j.left_date === null && r.j.hired_date === '2026-10-05', 'vào làm lại: mở lại chính hồ sơ cũ (giữ mã NV), ngày vào mới', r.j);
ok((await root.patch(`/admin/employees/${eSt.id}`, {})).s === 200, 'PATCH {} → 200');
ok((await root.patch('/admin/employees/99999', { full_name: 'a' })).s === 404 && (await root.patch('/admin/employees/abc', {})).s === 404, 'nhân viên không có / id sai → 404');
const driver = (await root.get('/admin/employees')).j.find((e) => e.id === eDrv.id);
ok(driver.license === 'D', 'đọc lại danh sách có dữ liệu mới');

// ---- quy tắc ai sửa ai (ERD a–g) ----
r = await hr.c.patch(`/admin/employees/${ha.id}`, { note: 'tự sửa' });
ok(r.s === 403 && /tự sửa/.test(msg(r)), 'KHÔNG ai tự sửa hồ sơ chính mình (kể cả HR) → 403', r.j);
r = await root.post('/admin/employees', eb({ employee_type_id: typeId('hr'), full_name: `HR khác ${sfx}` }));
const eHr2 = r.j;
ok(r.s === 201, 'admin gốc tạo được nhân viên loại nhóm HR', r);
ok(code(await hr.c.patch(`/admin/employees/${eHr2.id}`, { note: 'sửa' })) === 'FORBIDDEN', 'HR KHÔNG sửa hồ sơ nhóm được bảo vệ (HR khác) → 403');
ok(code(await hr.c.post('/admin/employees', eb({ employee_type_id: typeId('hr'), full_name: 'HR lậu' }))) === 'FORBIDDEN', 'HR KHÔNG tạo nhân viên loại nhóm HR → 403');
ok(code(await hr.c.patch(`/admin/employees/${e1.id}`, { employee_type_id: typeId('hr'), reason: 'x' })) === 'FORBIDDEN', 'HR KHÔNG đổi người khác sang loại nhóm HR → 403');
r = await hr.c.post('/admin/employees', eb({ full_name: `Do HR tạo ${sfx}`, employee_type_id: typeId('call_center') }));
ok(r.s === 201, 'HR tạo nhân viên loại có quyền nằm trong trần (book_ticket) → 201', r);
const eByHr = r.j;
ok((await hr.c.post('/admin/employees', eb({ full_name: `Do HR tạo ${sfx} 2`, employee_type_id: typeId('ticket_office') }))).s === 201, 'HR tạo loại phòng vé (sell_ticket trong trần) → 201');
r = await hr.c.post('/admin/employees', eb({ full_name: 'Vượt trần', employee_type_id: typeId('accountant') }));
ok(r.s === 403 && /view_ledgers/.test(msg(r)), 'HR cấp loại có quyền NGOÀI trần ủy quyền → 403 nêu quyền', r.j);
ok((await hr.c.post('/admin/employees', eb({ full_name: 'Vượt trần 2', employee_type_id: typeId('shuttle_dispatch') }))).s === 403, 'HR cấp loại Điều hành trung chuyển (transship_assign ngoài trần) → 403');
ok((await hr.c.post('/admin/employees', eb({ full_name: 'Loại 0 quyền', employee_type_id: typeId('cashier') }))).s === 201, 'HR gán loại 0 quyền luôn được');
ok(code(await hr.c.patch(`/admin/employees/${eByHr.id}`, { employee_type_id: typeId('accountant'), reason: 'đổi' })) === 'FORBIDDEN', 'HR đổi người khác sang loại vượt trần → 403');
ok((await hr.c.patch(`/admin/employees/${eByHr.id}`, { employee_type_id: typeId('cashier'), reason: 'hạ quyền' })).s === 200, 'chuyển sang loại ít quyền hơn không bị giới hạn');
ok((await hr.c.patch(`/admin/employees/${eByHr.id}`, { station_ids: [stMD.id], primary_station_id: stMD.id, reason: 'g' })).s === 200, 'HR (xem được mọi trạm qua 4 khu vực) gán trạm trong phạm vi → 200');
// phạm vi dữ liệu (g): người thao tác chỉ xem được trạm của mình
r = await root.post('/admin/employees', eb({ full_name: `HR hẹp ${sfx}`, employee_type_id: tHr.id, station_ids: [stBD.id], primary_station_id: stBD.id }));
const eNarrow = r.j;
ok(r.s === 201, 'tạo HR chỉ ở Bến xe Bình Dương', r);
const unameNarrow = `hep${sfx}`;
ok((await root.post('/admin/users', { employee_id: eNarrow.id, username: unameNarrow, password: 'Pass12345' })).s === 201, 'tạo tài khoản cho HR hẹp (có manage_hr nhưng không có manage_accounts)');
const narrow = await login(unameNarrow, 'Pass12345');
ok(narrow.r.j.permissions.sort().join() === 'book_ticket,manage_hr', 'HR hẹp: quyền = quyền của loại', narrow.r.j.permissions);
await narrow.c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
ok(code(await narrow.c.post('/admin/employees', eb({ full_name: 'Ngoài phạm vi', station_ids: [stLX.id], primary_station_id: stLX.id }))) === 'FORBIDDEN', 'gán trạm NGOÀI phạm vi xem của người thao tác → 403');
ok(code(await narrow.c.post('/admin/employees', eb({ full_name: 'Ngoài khu vực', region_keys: ['AG'] }))) === 'FORBIDDEN', 'gán khu vực có trạm ngoài phạm vi → 403');
ok((await narrow.c.post('/admin/employees', eb({ full_name: `Trong phạm vi ${sfx}`, station_ids: [stBD.id], primary_station_id: stBD.id }))).s === 201, 'gán trạm trong phạm vi → 201');
ok((await narrow.c.post('/admin/employees', eb({ full_name: `Khu vực BD ${sfx}`, region_keys: ['BD'] }))).s === 201, 'gán khu vực mà mọi trạm đều trong phạm vi → 201');
ok(code(await narrow.c.post('/admin/employees', eb({ full_name: 'Vượt trần hẹp', employee_type_id: typeId('ticket_office') }))) === 'FORBIDDEN', 'trần ủy quyền theo loại của người thao tác (HR hẹp chỉ cấp book_ticket) → 403');

// ========== TÀI KHOẢN ==========
const mkUser = (o = {}) => ({ employee_id: e1.id, username: `Tk.${sfx}`, password: 'Matkhau12', ...o });
r = await root.post('/admin/users', mkUser());
ok(r.s === 201 && r.j.username === `tk.${sfx}` && r.j.must_change_password === true && r.j.is_active === true && r.j.employee_id === e1.id && !('password_hash' in r.j), 'POST user: tên đổi về chữ thường, must_change_password, không trả hash', r.j);
const u1 = r.j;
ok(code(await root.post('/admin/users', mkUser({ username: `tk.${sfx}x` }))) === 'EMPLOYEE_HAS_ACCOUNT', 'nhân viên đã có tài khoản → 409');
ok(code(await root.post('/admin/users', mkUser({ employee_id: eDrv.id, username: `TK.${sfx}` }))) === 'USERNAME_EXISTS', 'trùng tên tài khoản (không phân biệt hoa thường) → 409');
ok(code(await root.post('/admin/users', mkUser({ employee_id: eDrv.id, username: 'ab' }))) === 'INVALID_USERNAME', 'tên tài khoản 2 ký tự → 422');
ok(code(await root.post('/admin/users', mkUser({ employee_id: eDrv.id, username: 'co khoang trang' }))) === 'INVALID_USERNAME', 'tên tài khoản có khoảng trắng → 422');
ok(code(await root.post('/admin/users', mkUser({ employee_id: eDrv.id, username: 'x'.repeat(33) }))) === 'INVALID_USERNAME', 'tên tài khoản 33 ký tự → 422');
ok(code(await root.post('/admin/users', mkUser({ employee_id: eDrv.id, username: `dr.${sfx}`, password: 'ngan' }))) === 'WEAK_PASSWORD', 'mật khẩu < 8 ký tự → 422');
ok(code(await root.post('/admin/users', mkUser({ employee_id: eDrv.id, username: 'trung.ten1', password: 'Trung.Ten1' }))) === 'WEAK_PASSWORD', 'mật khẩu trùng tên tài khoản → 422');
ok(code(await root.post('/admin/users', mkUser({ employee_id: 999999, username: `zz.${sfx}` }))) === 'EMPLOYEE_REQUIRED', 'nhân viên không tồn tại → 422');
// nhân viên nghỉ việc CHƯA có tài khoản (nhân viên mẫu đã có tài khoản sẽ báo EMPLOYEE_HAS_ACCOUNT trước)
const eLeft = (await root.post('/admin/employees', eb({ status_code: 'left', left_date: '2026-10-01', full_name: `Nghỉ việc ${sfx}` }))).j;
ok(code(await root.post('/admin/users', mkUser({ employee_id: eLeft.id, username: `left.${sfx}` }))) === 'EMPLOYEE_LOCKED', 'nhân viên nghỉ việc (chưa có tài khoản) → không tạo được tài khoản (409)', eLeft);
ok((await root.post('/admin/users', { employee_id: eDrv.id, username: `dr.${sfx}` })).s === 422, 'thiếu mật khẩu → 422');
ok(code(await hr.c.post('/admin/users', mkUser({ employee_id: ha.id, username: `tuhr.${sfx}` }))) === 'FORBIDDEN', 'HR KHÔNG tự tạo tài khoản cho chính mình → 403');
ok(code(await hr.c.post('/admin/users', mkUser({ employee_id: eHr2.id, username: `hr2.${sfx}` }))) === 'FORBIDDEN', 'HR KHÔNG tạo tài khoản nhóm HR → 403');
ok((await root.post('/admin/users', mkUser({ employee_id: eHr2.id, username: `hr2.${sfx}` }))).s === 201, 'admin gốc tạo tài khoản nhóm HR → 201');
const uHr2 = (await root.get('/admin/users')).j.find((u) => u.username === `hr2.${sfx}`);
ok((await hr.c.post('/admin/users', mkUser({ employee_id: eByHr.id, username: `byhr.${sfx}` }))).s === 201, 'HR tạo tài khoản cho nhân viên thường → 201');
const uByHr = (await root.get('/admin/users')).j.find((u) => u.username === `byhr.${sfx}`);
ok(uByHr.created_by === hr.r.j.user.user_id, 'created_by = người tạo');
// đăng nhập tài khoản mới → phiên → bị thu hồi khi đổi tên / đặt lại mật khẩu / khóa / nhân viên đổi trạng thái
let s1 = await login(`tk.${sfx}`, 'Matkhau12');
ok(s1.r.s === 200 && s1.r.j.user.role.code === 'call_center' && (await s1.c.get('/auth/session')).s === 200, 'tài khoản mới đăng nhập được, role = loại nhân viên');
ok(code(await root.patch(`/admin/users/${u1.user_id}`, { username: `Moi.${sfx}`, password: 'ngan' })) === 'WEAK_PASSWORD', 'sửa: mật khẩu mới yếu → 422');
ok(code(await root.patch(`/admin/users/${u1.user_id}`, { username: 'a b' })) === 'INVALID_USERNAME', 'sửa: tên sai định dạng → 422');
ok(code(await root.patch(`/admin/users/${u1.user_id}`, { username: 'admin' })) === 'USERNAME_EXISTS', 'sửa: tên trùng → 409');
ok((await root.patch(`/admin/users/${u1.user_id}`, {})).s === 200 && (await s1.c.get('/auth/session')).s === 200, 'sửa {} không đổi gì → phiên vẫn sống');
ok((await root.patch(`/admin/users/${u1.user_id}`, { username: `Moi.${sfx}` })).j?.username === `moi.${sfx}`, 'đổi tên tài khoản');
ok((await s1.c.get('/auth/session')).s === 401, 'đổi tên → thu hồi mọi phiên của tài khoản đó');
ok((await login(`tk.${sfx}`, 'Matkhau12')).r.s === 401 && (await login(`moi.${sfx}`, 'Matkhau12')).r.s === 200, 'tên cũ hết đăng nhập, tên mới đăng nhập được');
s1 = await login(`moi.${sfx}`, 'Matkhau12');
r = await root.patch(`/admin/users/${u1.user_id}`, { password: 'MatKhauMoi99' });
ok(r.s === 200 && r.j.must_change_password === true && (await s1.c.get('/auth/session')).s === 401, 'đặt lại mật khẩu → must_change_password + thu hồi phiên');
ok((await login(`moi.${sfx}`, 'Matkhau12')).r.s === 401 && (await login(`moi.${sfx}`, 'MatKhauMoi99')).r.s === 200, 'mật khẩu cũ hết hiệu lực');
s1 = await login(`moi.${sfx}`, 'MatKhauMoi99');
ok(code(await root.patch(`/admin/users/${users[0].user_id}`, { password: 'Matkhau12' })) === 'FORBIDDEN', 'KHÔNG sửa tài khoản admin gốc qua giao diện → 403');
ok(code(await hr.c.patch(`/admin/users/${U('ha.hr').user_id}`, { password: 'Matkhau12' })) === 'FORBIDDEN', 'KHÔNG tự sửa tài khoản của chính mình → 403');
ok(code(await hr.c.patch(`/admin/users/${uHr2.user_id}`, { username: `hr2x.${sfx}` })) === 'FORBIDDEN', 'HR KHÔNG sửa tài khoản nhóm HR → 403');
ok((await root.patch(`/admin/users/${uHr2.user_id}`, { username: `hr2.${sfx}` })).s === 200, 'admin gốc sửa tài khoản nhóm HR → 200');
ok((await root.patch('/admin/users/00000000-0000-0000-0000-000000000000', { username: 'abc' })).s === 404 && (await root.patch('/admin/users/khong-phai-uuid', {})).s === 404, 'tài khoản không có / id sai → 404');
// khóa / mở khóa
ok(code(await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: false })) === 'REASON_REQUIRED', 'khóa mà không có lý do → 422');
ok(code(await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: false, reason: '   ' })) === 'REASON_REQUIRED', 'lý do toàn khoảng trắng → 422');
r = await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: false, reason: 'Nghi lộ mật khẩu' });
ok(r.s === 200 && r.j.is_active === false && r.j.lock_reason === 'Nghi lộ mật khẩu', 'khóa với lý do', r.j);
ok((await s1.c.get('/auth/session')).s === 401, 'khóa → thu hồi mọi phiên (đăng xuất ngay)');
r = await login(`moi.${sfx}`, 'MatKhauMoi99');
ok(r.r.s === 403 && code(r.r) === 'ACCOUNT_INACTIVE', 'tài khoản khóa không đăng nhập được → 403', r.r);
ok(code(await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: false, reason: 'lại' })) === 'ALREADY_STATE', 'khóa lần nữa → 409 ALREADY_STATE (hàng loạt báo "đã ở đúng trạng thái")');
r = await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: true });
ok(r.s === 200 && r.j.is_active === true && r.j.lock_reason === null, 'mở khóa (không cần lý do), xoá lý do cũ', r.j);
ok(code(await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: true })) === 'ALREADY_STATE', 'mở khóa lần nữa → 409');
ok((await login(`moi.${sfx}`, 'MatKhauMoi99')).r.s === 200, 'mở khóa → đăng nhập lại được');
ok(code(await root.patch(`/admin/users/${users[0].user_id}/status`, { is_active: false, reason: 'x' })) === 'FORBIDDEN', 'KHÔNG khóa admin gốc → 403');
ok(code(await hr.c.patch(`/admin/users/${U('ha.hr').user_id}/status`, { is_active: false, reason: 'x' })) === 'FORBIDDEN', 'KHÔNG tự khóa mình → 403');
ok(code(await hr.c.patch(`/admin/users/${uHr2.user_id}/status`, { is_active: false, reason: 'x' })) === 'FORBIDDEN', 'HR KHÔNG khóa tài khoản nhóm HR → 403');
ok((await hr.c.patch(`/admin/users/${uByHr.user_id}/status`, { is_active: false, reason: 'HR khóa' })).s === 200, 'HR khóa được tài khoản thường');
// trạng thái nhân viên ↔ tài khoản
s1 = await login(`moi.${sfx}`, 'MatKhauMoi99');
ok((await root.patch(`/admin/employees/${e1.id}`, { status_code: 'suspended', reason: 'Tạm nghỉ' })).s === 200, 'nhân viên sang tạm ngưng');
ok((await s1.c.get('/auth/session')).s === 401, 'nhân viên sang trạng thái khóa → thu hồi mọi phiên (employee_status)');
r = await login(`moi.${sfx}`, 'MatKhauMoi99');
ok(r.r.s === 403 && code(r.r) === 'ACCOUNT_INACTIVE', 'nhân viên tạm ngưng → không đăng nhập được', r.r);
await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: false, reason: 'khóa khi tạm ngưng' });
ok(code(await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: true })) === 'EMPLOYEE_LOCKED', 'mở khóa khi nhân viên còn ở trạng thái khóa → 409');
ok((await root.patch(`/admin/employees/${e1.id}`, { status_code: 'working' })).s === 200, 'nhân viên về working');
ok((await root.patch(`/admin/users/${u1.user_id}/status`, { is_active: true })).s === 200 && (await login(`moi.${sfx}`, 'MatKhauMoi99')).r.s === 200, 'mở khóa lại → đăng nhập được');

// ---- phân quyền theo màn ----
const roleUser = async (name, perms) => {
  const t = (await root.post('/admin/employee-types', tb({ name: `${name} ${sfx}`, permissions: perms, grantable_permissions: [] }))).j;
  const e = (await root.post('/admin/employees', eb({ full_name: `${name} ${sfx}`, employee_type_id: t.id }))).j;
  const un = `${name.toLowerCase().slice(0, 4)}${sfx}`;
  await root.post('/admin/users', { employee_id: e.id, username: un, password: 'Pass12345' });
  const l = await login(un, 'Pass12345');
  await l.c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' });
  return l.c;
};
const accOnly = await roleUser('Taikhoan', ['manage_accounts']);
const statsOnly = await roleUser('Thongke', ['view_staff_stats']);
const stationOnly = await roleUser('Tram', ['manage_stations']);
const nothing = await roleUser('Khong', []);
for (const p of ['permission-groups', 'permission-catalog', 'employee-types', 'employment-statuses', 'employees', 'users']) {
  ok((await accOnly.get('/admin/' + p)).s === 200, `chỉ manage_accounts → đọc được ${p}`);
  ok((await nothing.get('/admin/' + p)).s === 403, `không quyền → 403 GET ${p}`);
}
ok((await accOnly.post('/admin/employees', eb({ full_name: 'x' }))).s === 403 && (await accOnly.post('/admin/employee-types', tb({ name: 'x1' }))).s === 403, 'manage_accounts KHÔNG tạo được nhân viên / loại → 403');
ok((await hr.c.post('/admin/users', mkUser({ employee_id: eDrv.id, username: `dr2.${sfx}` }))).s === 201, 'HR có cả manage_accounts → tạo được tài khoản');
const eVm = (await root.post('/admin/employees', eb({ full_name: `NV tk ${sfx}` }))).j;
ok((await accOnly.post('/admin/users', mkUser({ employee_id: eVm.id, username: `vm.${sfx}` }))).s === 201, 'manage_accounts tạo được tài khoản');
for (const p of ['employee-types', 'employment-statuses', 'permission-catalog']) ok((await statsOnly.get('/admin/' + p)).s === 200, `view_staff_stats → đọc được ${p}`);
ok((await statsOnly.get('/admin/employees')).s === 403 && (await statsOnly.get('/admin/users')).s === 403, 'view_staff_stats KHÔNG đọc nhân viên / tài khoản → 403');
ok((await statsOnly.get('/stations')).s === 200 && (await statsOnly.get('/admin/hr-stats/trips?kind=driver')).s === 200, 'view_staff_stats: /stations 200, thống kê chuyến 200');
ok((await stationOnly.get('/admin/employees')).s === 200 && (await stationOnly.get('/admin/users')).s === 403 && (await stationOnly.get('/admin/employee-types')).s === 403, 'manage_stations đọc được nhân viên (màn Trạm cần) nhưng không đọc tài khoản / loại');
ok((await nothing.get('/auth/session')).s === 200 && (await nothing.get('/stations')).s === 403, 'không quyền: vẫn có phiên, /stations 403');
ok((await anon.post('/admin/employees', eb())).s === 401 && (await anon.patch('/admin/users/x/status', {})).s === 401, 'chưa đăng nhập → 401 cả ghi');

// ---- liên kết với module Trạm xe / Tuyến xe / Xe ----
const staff = (await root.get('/admin/vehicle-staff')).j;
ok(staff.find((s) => s.full_name === 'Lê Văn Cường')?.kind === 'driver' && staff.find((s) => s.full_name === 'Đặng Quốc Em')?.kind === 'helper' && staff.find((s) => s.full_name === 'Đặng Quốc Em').is_active === false, 'vehicle-staff: tài xế (loại có bằng lái), phụ xe (mã helper), tạm ngưng = không hoạt động', staff.slice(0, 3));
ok(!staff.some((s) => s.full_name === 'Hoàng Thị Phương' || s.full_name === `NV Thử ${sfx}`), 'vehicle-staff không chứa nhân viên văn phòng');
const regT = (await root.post('/admin/regions', { name: `Tỉnh NS ${sfx}` })).j;
const stT = (await root.post('/admin/stations', { name: `Trạm NS ${sfx}`, region_id: regT.id })).j;
const eAt = (await root.post('/admin/employees', eb({ full_name: `NV tại trạm ${sfx}`, station_ids: [stT.id], primary_station_id: stT.id, region_keys: [regT.code] }))).j;
r = await root.del(`/admin/stations/${stT.id}`);
ok(r.s === 409 && /đang có 1 nhân viên làm việc/.test(msg(r)), 'xoá trạm còn nhân viên → 409 (khớp câu của frontend)', r.j);
r = await root.patch(`/admin/regions/${regT.id}`, { active: false });
ok(r.s === 409 && /đang bật/.test(msg(r)), 'tắt tỉnh còn trạm bật → 409', r.j);
await root.patch(`/admin/employees/${eAt.id}`, { station_ids: [], primary_station_id: null, reason: 'rời trạm' });
r = await root.del(`/admin/stations/${stT.id}`);
ok(r.s === 409 && /lịch sử làm việc/.test(msg(r)), 'trạm đã từng có nhân viên (dòng đã đóng) → chặn xoá, gợi ý tắt', r.j);
ok((await root.patch(`/admin/stations/${stT.id}`, { active: false })).s === 200, 'tắt trạm thay vì xoá');
r = await root.del(`/admin/regions/${regT.id}`);
ok(r.s === 409 && /đang có 1 trạm/.test(msg(r)), 'xoá tỉnh còn trạm → 409', r.j);
ok((await root.get('/admin/routes')).s === 200, 'màn Tuyến vẫn đọc được');

// ---- đồng thời ----
const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => root.post('/admin/employees', eb({ full_name: `Đua ${sfx} ${i}` }))));
const codes = burst.map((x) => x.j?.employee_code);
ok(burst.every((x) => x.s === 201) && new Set(codes).size === 8, '8 nhân viên tạo song song → 8 mã NV khác nhau', codes);
const eRace = burst[0].j;
const race = await Promise.all(Array.from({ length: 5 }, (_, i) => root.post('/admin/users', { employee_id: eRace.id, username: `dua${i}.${sfx}`, password: 'Matkhau12' })));
ok(race.filter((x) => x.s === 201).length === 1 && race.filter((x) => x.s === 409).length === 4, '5 yêu cầu tạo tài khoản song song cho một nhân viên → đúng 1 thành công', race.map((x) => x.s));
const raceT = await Promise.all(Array.from({ length: 6 }, () => root.post('/admin/employee-types', tb({ name: `Đua loại ${sfx}`, permissions: [] }))));
ok(raceT.filter((x) => x.s === 201).length === 1, '6 yêu cầu tạo cùng tên loại → đúng 1 thành công', raceT.map((x) => x.s));
const raceC = await Promise.all(['Ma dua', 'Ma-dua', 'Ma_dua', 'Má dua', 'Ma.dua'].map((n) => root.post('/admin/employee-types', tb({ name: `${n} ${sfx}`, permissions: [] }))));
ok(raceC.every((x) => x.s === 201) && new Set(raceC.map((x) => x.j.code)).size === 5, '5 loại khác tên nhưng cùng mã gốc, tạo song song → 5 mã khác nhau (_2, _3...)', raceC.map((x) => x.j?.code));

// ---- nhật ký ----
const log = async (q) => (await root.get(`/admin/activity-logs?limit=200&${q}`)).j.items;
const empLogs = await log('entity=employee');
ok(empLogs.some((l) => l.event_type === 'create') && empLogs.some((l) => l.event_type === 'type_change') && empLogs.some((l) => l.event_type === 'status_change'), 'nhật ký: create / type_change / status_change của nhân viên');
ok((await log('entity=employee_stations')).some((l) => l.event_type === 'station_change' && l.detail?.reason === 'Điều chuyển'), 'nhật ký: station_change kèm lý do');
ok((await log('entity=employee_scope_regions')).some((l) => l.event_type === 'scope_change'), 'nhật ký: scope_change');
const userLogs = await log('entity=account');
ok(['lock', 'unlock', 'username_change', 'reset_password'].every((e) => userLogs.some((l) => l.event_type === e)), 'nhật ký: khóa / mở khóa / đổi tên / đặt lại mật khẩu');
ok((await log('entity=employee_type_permissions')).some((l) => l.event_type === 'grant' || l.event_type === 'revoke'), 'nhật ký: cấp / thu quyền của loại');
ok((await log('category=auth&event_type=login_failed')).some((l) => /khóa|trạng thái nhân viên/i.test(l.summary)), 'nhật ký đăng nhập bị chặn (khóa / trạng thái nhân viên) dùng event login_failed như nhãn của frontend');
ok((await log('entity=role')).some((l) => l.event_type === 'create'), 'nhật ký loại nhân viên dùng entity role (nhãn Loại nhân viên của frontend)');
types = (await root.get('/admin/employee-types')).j;
ok(types.find((t) => t.code === 'call_center').employee_count >= 3, 'employee_count tính theo nhân viên thuộc loại');

// ---- thống nhất với Thiết lập vận tải (xe) và màn Tuyến xe ----
const vtLine = (await root.get('/admin/vehicle-types')).j.find((t) => t.scope === 'line' && !t.deleted_at && t.is_active);
const veh = async (plate, o = {}) => (await root.post('/admin/vehicles', { plate, vehicle_type_id: vtLine.id, is_active: true, note: null, default_driver_id: null, default_helper_id: null, ...o }));
const dBody = (o) => eb({ employee_type_id: typeId('driver'), license: 'D', license_expiry: '2030-01-01', ...o });
const eV = (await root.post('/admin/employees', dBody({ full_name: `Tài xế xe ${sfx}` }))).j;
r = await veh(`HR${sfx}A`, { default_driver_id: eV.id });
ok(r.s === 201 && r.j.default_driver_id === eV.id, 'gán nhân viên loại có bằng lái làm tài xế mặc định của xe', r.j);
const vehA = r.j;
r = await root.patch(`/admin/employees/${eV.id}`, { employee_type_id: typeId('ticket'), reason: 'đổi loại' });
ok(r.s === 409 && code(r) === 'IN_USE' && msg(r).includes(`HR${sfx}A`), 'đổi loại nhân viên đang là tài xế mặc định của xe → 409 nêu biển số', r.j);
ok((await root.patch(`/admin/vehicles/${vehA.id}`, { default_driver_id: null })).s === 200, 'bỏ gán tài xế khỏi xe');
ok((await root.patch(`/admin/employees/${eV.id}`, { employee_type_id: typeId('ticket'), reason: 'đổi loại' })).s === 200, 'bỏ gán rồi đổi loại được');
ok(code(await veh(`HR${sfx}B`, { default_driver_id: eV.id })) === 'INVALID_DRIVER', 'nhân viên đã đổi sang loại không phải tài xế → không gán làm tài xế được (422)');
const eSus = (await root.post('/admin/employees', dBody({ full_name: `Tài xế ngưng ${sfx}` }))).j;
await root.patch(`/admin/employees/${eSus.id}`, { status_code: 'suspended', reason: 'nghỉ' });
r = await veh(`HR${sfx}C`, { default_driver_id: eSus.id });
ok(r.s === 422 && code(r) === 'INVALID_DRIVER' && /đang làm việc/.test(msg(r)), 'tài xế tạm ngưng KHÔNG gán được làm tài xế mặc định → 422', r.j);
const eHelp = (await root.post('/admin/employees', eb({ employee_type_id: typeId('helper'), full_name: `Phụ xe ${sfx}` }))).j;
r = await veh(`HR${sfx}D`, { default_helper_id: eHelp.id });
ok(r.s === 201, 'gán phụ xe (loại helper) cho xe tuyến', r);
ok((await root.patch(`/admin/employees/${eHelp.id}`, { employee_type_id: typeId('cashier'), reason: 'đổi' })).s === 409, 'đổi loại phụ xe đang gán cho xe → 409');
await root.patch(`/admin/employees/${eHelp.id}`, { status_code: 'left', left_date: '2026-10-02', reason: 'nghỉ' });
ok((await root.get('/admin/vehicle-staff')).j.find((s) => s.id === eHelp.id)?.is_active === false, 'nhân viên nghỉ việc: vehicle-staff báo không hoạt động (xe vẫn giữ người đang gán)');
ok((await root.patch(`/admin/vehicles/${r.j.id}`, { note: 'ghi chú' })).s === 200, 'xe có phụ xe đã nghỉ vẫn sửa ghi chú được (chỉ kiểm phần thay đổi)');
// cờ requires_license của loại
const tLic = (await root.post('/admin/employee-types', tb({ name: `Tài xế thử ${sfx}`, requires_license: true, permissions: [] }))).j;
const eL = (await root.post('/admin/employees', dBody({ full_name: `Lái thử ${sfx}`, employee_type_id: tLic.id }))).j;
r = await veh(`HR${sfx}E`, { default_driver_id: eL.id });
ok(r.s === 201, 'loại mới có requires_license → nhân viên của loại làm tài xế mặc định được', r);
const r2 = await root.patch(`/admin/employee-types/${tLic.id}`, { requires_license: false });
ok(r2.s === 409 && code(r2) === 'IN_USE' && msg(r2).includes(`HR${sfx}E`), 'bỏ requires_license khi còn xe gán tài xế thuộc loại → 409', r2.j);
await root.patch(`/admin/vehicles/${r.j.id}`, { default_driver_id: null });
ok((await root.patch(`/admin/employee-types/${tLic.id}`, { requires_license: false })).s === 200, 'bỏ gán rồi bỏ requires_license được');
// màn Tuyến xe chỉ cần manage_routes: đọc loại xe để chọn loại xe của tuyến, KHÔNG đọc nhân viên, KHÔNG ghi loại xe
const routeOnly = await roleUser('Tuyen', ['manage_routes']);
ok((await routeOnly.get('/admin/vehicle-types')).s === 200 && (await routeOnly.get('/admin/regions')).s === 200 && (await routeOnly.get('/admin/stations')).s === 200 && (await routeOnly.get('/admin/directions')).s === 200 && (await routeOnly.get('/admin/routes')).s === 200, 'manage_routes: đọc đủ dữ liệu màn Tuyến xe (kể cả loại xe)');
ok((await routeOnly.get('/admin/employees')).s === 403 && (await routeOnly.get('/admin/vehicles')).s === 403 && (await routeOnly.post('/admin/vehicle-types', { name: 'x', scope: 'line', is_passenger: true, is_cargo: false, default_layout_id: 1 })).s === 403, 'manage_routes KHÔNG đọc nhân viên / xe, KHÔNG ghi loại xe');
ok((await stationOnly.get('/admin/employees')).s === 200 && (await stationOnly.get('/admin/routes')).s === 200 && (await stationOnly.get('/admin/directions')).s === 200, 'manage_stations: đọc đủ dữ liệu màn Trạm xe (nhân viên, tuyến, hướng)');

console.log(`\n${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
