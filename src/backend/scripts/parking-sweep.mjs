// Quét API Giữ xe (BACKEND_TODO C25, Plan/ERD_GiuXe): bảng giá, nhận xe (chụp giá), trả xe (tính tiền), quyền, lọc / đếm / phân trang.
// Cần backend đang chạy + DB đã migrate. Chạy: API=http://localhost:8091/api TESTDB=huenghia_test npm run test:parking
// Mỗi lần chạy tạo 3 loại nhân viên + 3 tài khoản mới, XÓA mọi phiếu Giữ xe và GHI ĐÈ bảng giá (singleton) → chỉ chạy trên DB test.
import { execSync } from 'node:child_process';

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
  put = (p, b) => this.call('PUT', p, b);
}
const code = (r) => r.j?.error?.code;
const sfx = Date.now().toString().slice(-6);
const psql = (sql) => execSync(`docker exec huenghia-db-1 psql -U huenghia -d ${process.env.TESTDB ?? 'huenghia_test'} -tAc "${sql}"`, { stdio: 'pipe' }).toString().trim();

const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

const mkUser = async (tag, permissions) => {
  const et = (await admin.post('/admin/employee-types', { name: `gx_${tag} ${sfx}`, requires_license: false, is_active: true, note: null, permissions, grantable_permissions: [] })).j;
  const e = (await admin.post('/admin/employees', { employee_type_id: et.id, full_name: `GX ${tag} ${sfx}`, phone_number: '0909000000', status_code: 'working', hired_date: '2026-01-01', station_ids: [], primary_station_id: null, region_keys: [] })).j;
  const username = `gx${tag}${sfx}`;
  await admin.post('/admin/users', { employee_id: e.id, username, password: 'Pass12345' });
  const c = new Client();
  ok((await c.post('/auth/login', { username, password: 'Pass12345' })).s === 200, `${username} đăng nhập`);
  ok((await c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' })).s === 200, `${username} đổi mật khẩu lần đầu`);
  return c;
};
const none = await mkUser('none', ['view_tickets']);
const user = await mkUser('use', ['access_parking']);
const mgr = await mkUser('mgr', ['manage_parking_rates']);

// ---------- quyền ----------
const anon = new Client();
ok((await anon.get('/admin/parking/rates')).s === 401, 'chưa đăng nhập GET rates → 401');
ok((await none.get('/admin/parking/rates')).s === 403, 'không có khóa Giữ xe GET rates → 403');
ok((await none.get('/admin/parking/tickets')).s === 403, 'không có khóa GET tickets → 403');
ok((await none.post('/admin/parking/tickets', { vehicle_type: 'Xe đạp' })).s === 403, 'không có khóa POST tickets → 403');
ok((await user.put('/admin/parking/rates', { bands: [{ from_day: 1, through_day: 5, daily_rate_vnd: 1000, discount_vnd: 0 }], expected_updated_at: null })).s === 403, 'access_parking KHÔNG sửa được bảng giá → 403');
ok((await mgr.get('/admin/parking/tickets')).s === 403, 'manage_parking_rates không có access_parking: không xem phiếu → 403');

// ---------- bảng giá ----------
psql('DELETE FROM ticket_band_snapshots; DELETE FROM ticket_rate_snapshots; DELETE FROM parking_tickets; DELETE FROM parking_config_bands; DELETE FROM parking_rate_config');
r = await user.get('/admin/parking/rates');
ok(r.s === 200 && r.j.updated_at === null && r.j.bands.length === 0, 'chưa thiết lập: bands = [], updated_at = null', r);
r = await user.post('/admin/parking/tickets', { vehicle_type: 'Xe đạp', license_plate: '', customer_name: '', phone: '', note: '' });
ok(r.s === 409 && code(r) === 'RATES_NOT_SET', 'chưa có bảng giá → 409 RATES_NOT_SET', r);

const band = (from_day, through_day, daily_rate_vnd, discount_vnd = 0) => ({ from_day, through_day, daily_rate_vnd, discount_vnd });
const put = (c, bands, exp) => c.put('/admin/parking/rates', { bands, expected_updated_at: exp });
ok((await put(mgr, [], null)).s === 422, 'PUT bands rỗng → 422');
ok((await put(mgr, [band(2, 5, 1000)], null)).s === 422, 'khoảng đầu không từ ngày 1 → 422');
ok((await put(mgr, [band(1, 5, 1000), band(6, 9, 1000)], null)).s === 422, 'khoảng sau không nối đúng mốc → 422');
ok((await put(mgr, [band(1, 5, 1000), band(5, 5, 1000)], null)).s === 422, 'khoảng sau không kết thúc muộn hơn mốc → 422');
ok((await put(mgr, [band(1, 5, -1)], null)).s === 422, 'giá âm → 422');
ok((await put(mgr, [band(1, 5, 1.5)], null)).s === 422, 'giá không nguyên → 422');
ok((await put(mgr, [band(1, 5, 1000)], '2020-01-01T00:00:00Z')).s === 409, 'chưa có bảng giá mà gửi expected_updated_at → 409 STALE');
r = await put(mgr, [band(1, 2, 50_000, 10_000), band(2, 5, 40_000, 20_000), band(5, 30, 30_000, 0)], null);
ok(r.s === 200 && r.j.bands.length === 3 && r.j.bands[1].band_order === 2 && r.j.updated_at, 'tạo bảng giá đầu tiên (3 khoảng, nối mốc 2 và 5)', r);
const v1 = r.j.updated_at;
ok(r.j.updated_by_name?.startsWith('GX mgr'), 'ghi người sửa bảng giá', r.j);
r = await put(mgr, [band(1, 2, 50_000, 10_000)], null);
ok(r.s === 409 && code(r) === 'STALE', 'bảng giá đã có mà không gửi expected_updated_at → 409 STALE', r);
r = await put(mgr, [band(1, 2, 50_000, 10_000)], '2020-01-01T00:00:00Z');
ok(r.s === 409 && code(r) === 'STALE', 'expected_updated_at cũ → 409 STALE', r);
r = await user.get('/admin/parking/rates');
ok(r.s === 200 && r.j.bands.length === 3 && r.j.updated_at === v1, 'access_parking xem được bảng giá', r);
r = await mgr.get('/admin/parking/rates');
ok(r.s === 200 && r.j.bands.length === 3, 'manage_parking_rates cũng xem được bảng giá', r);

// ---------- nhận xe ----------
const recv = (c, o) => c.post('/admin/parking/tickets', { vehicle_type: 'Xe máy', license_plate: '', customer_name: '', phone: '', note: '', ...o });
r = await recv(user, {});
ok(r.s === 422, 'Xe máy thiếu biển số → 422', r);
r = await recv(user, { vehicle_type: 'Ô tô', license_plate: ' - ' });
ok(r.s === 422, 'Ô tô biển số chỉ có ký tự phân cách → 422', r);
r = await recv(user, { vehicle_type: '' });
ok(r.s === 422, 'thiếu loại xe → 422', r);
r = await recv(user, { vehicle_type: 'Xe máy', license_plate: '51f-123.45', customer_name: 'Nguyễn Văn A', phone: '0901 234 567', note: 'Có mũ' });
ok(r.s === 201 && /^GX-[0-9A-F]{8}$/.test(r.j.ticket_code), 'nhận xe máy → 201 + mã GX-XXXXXXXX', r);
const T1 = r.j;
ok(T1.license_plate === '51F-123.45' && T1.checkout_at_epoch_ms === null && T1.total_vnd === null && T1.charged_days === null, 'phiếu mới: biển số viết hoa, chưa trả xe', T1);
ok(T1.bands.length === 3 && T1.bands[0].discount_vnd === 10_000 && T1.received_by_name?.startsWith('GX use'), 'phiếu chụp 3 khoảng giá + người nhận', T1);
ok(Math.abs(T1.received_at_epoch_ms - Date.now()) < 60_000, 'received_at_epoch_ms là giờ hiện tại', T1.received_at_epoch_ms);
r = await recv(user, { vehicle_type: 'Xe máy', license_plate: '51F12345' });
ok(r.s === 409 && code(r) === 'PLATE_PARKED', 'cùng biển số (khác dấu phân cách / hoa thường) đang giữ → 409 PLATE_PARKED', r);
const two = await Promise.all([recv(user, { vehicle_type: 'Ô tô', license_plate: '30A-999.99' }), recv(user, { vehicle_type: 'Ô tô', license_plate: '30a99999' })]);
ok(two.map((x) => x.s).sort().join() === '201,409', 'hai yêu cầu nhận cùng biển số cùng lúc: chỉ MỘT phiếu (người kia 409 PLATE_PARKED)', two.map((x) => [x.s, code(x)]));
r = await recv(user, { vehicle_type: 'Xe đạp' });
const T2 = r.j;
ok(r.s === 201 && T2.license_plate === null, 'xe đạp không biển số → 201, license_plate = null', r);
r = await recv(user, { vehicle_type: 'Xe đạp' });
ok(r.s === 201 && r.j.ticket_code !== T2.ticket_code, 'nhiều xe không biển số được giữ cùng lúc', r);

// phiếu nhận TRƯỚC khi đổi bảng giá (dùng cho các ca nhiều ngày bên dưới)
const T3 = (await recv(user, { vehicle_type: 'Khác', note: 'lâu' })).j;
const T4 = (await recv(user, { vehicle_type: 'Khác' })).j;
const T5 = (await recv(user, { vehicle_type: 'Khác' })).j;

// ---------- đổi bảng giá không làm đổi phiếu cũ ----------
r = await put(mgr, [band(1, 99, 999_000, 0)], v1);
ok(r.s === 200, 'sửa bảng giá (khớp expected_updated_at)', r);
r = await user.get('/admin/parking/tickets?q=' + T1.ticket_code);
ok(r.s === 200 && r.j.items[0].bands.length === 3 && r.j.items[0].bands[0].daily_rate_vnd === 50_000, 'phiếu cũ vẫn giữ BẢN CHỤP giá lúc nhận', r.j.items?.[0]?.bands);

// ---------- trả xe ----------
const ret = (c, c0, n) => c.post(`/admin/parking/tickets/${c0}/return`, { expected_charged_days: n });
ok((await ret(none, T1.ticket_code, 1)).s === 403, 'không có khóa trả xe → 403');
ok((await ret(user, 'GX-ZZZZZZZZ', 1)).s === 422, 'mã phiếu sai dạng → 422');
r = await ret(user, 'GX-00000000', 1);
ok(r.s === 404, 'mã phiếu không tồn tại → 404', r);
r = await ret(user, T1.ticket_code, 3);
ok(r.s === 409 && code(r) === 'DAYS_CHANGED', 'expected_charged_days lệch → 409 DAYS_CHANGED', r);
ok((await user.post(`/admin/parking/tickets/${T1.ticket_code}/return`, {})).s === 422, 'thiếu expected_charged_days → 422');
r = await ret(user, T1.ticket_code, 1);
ok(r.s === 200 && r.j.charged_days === 1 && r.j.subtotal_vnd === 50_000 && r.j.discount_vnd === 10_000 && r.j.total_vnd === 40_000, 'trả xe 1 ngày: 50.000 − giảm 10.000 = 40.000 (theo bản chụp)', r);
ok(r.j.checkout_at_epoch_ms >= T1.received_at_epoch_ms && r.j.returned_by_name?.startsWith('GX use'), 'ghi giờ trả + người trả', r.j);
r = await ret(user, T1.ticket_code, 1);
ok(r.s === 409 && code(r) === 'ALREADY_RETURNED', 'trả lần hai → 409 ALREADY_RETURNED', r);
// nhiều ngày: nhận cách đây 50 giờ → 3 ngày → khoảng 2-5: 3 × 40.000 − giảm 20.000
psql(`UPDATE parking_tickets SET received_at_epoch_ms = ${Date.now() - 50 * 3_600_000} WHERE ticket_code = '${T3.ticket_code}'`);
r = await ret(user, T3.ticket_code, 3);
ok(r.s === 200 && r.j.charged_days === 3 && r.j.subtotal_vnd === 120_000 && r.j.discount_vnd === 20_000 && r.j.total_vnd === 100_000, '50 giờ = 3 ngày, khoảng 2-5: 120.000 − 20.000 = 100.000', r);
// đúng 2 ngày = mốc dùng chung của hai khoảng → khoảng ĐỨNG TRƯỚC thắng (1-2: 50.000/ngày, giảm 10.000)
psql(`UPDATE parking_tickets SET received_at_epoch_ms = ${Date.now() - 47 * 3_600_000} WHERE ticket_code = '${T4.ticket_code}'`);
r = await ret(user, T4.ticket_code, 2);
ok(r.s === 200 && r.j.charged_days === 2 && r.j.subtotal_vnd === 100_000 && r.j.discount_vnd === 10_000 && r.j.total_vnd === 90_000, 'ngày 2 là mốc chung: lấy khoảng đứng trước (2 × 50.000 − 10.000 = 90.000)', r);
// giảm không vượt tạm tính
r = await put(mgr, [band(1, 9, 1_000, 5_000)], (await mgr.get('/admin/parking/rates')).j.updated_at);
r = await recv(user, { vehicle_type: 'Khác' });
const T6 = r.j;
r = await ret(user, T6.ticket_code, 1);
ok(r.s === 200 && r.j.subtotal_vnd === 1_000 && r.j.discount_vnd === 1_000 && r.j.total_vnd === 0, 'giảm = min(tạm tính, mức giảm): tổng không âm', r);
// bản chụp không phủ số ngày → 422
psql(`DELETE FROM ticket_band_snapshots WHERE ticket_code = '${T5.ticket_code}' AND band_order > 1; UPDATE ticket_band_snapshots SET through_day = 1 WHERE ticket_code = '${T5.ticket_code}'; UPDATE parking_tickets SET received_at_epoch_ms = ${Date.now() - 60 * 3_600_000} WHERE ticket_code = '${T5.ticket_code}'`);
r = await ret(user, T5.ticket_code, 3);
ok(r.s === 422 && code(r) === 'NO_BAND_COVERS', 'bản chụp không phủ số ngày → 422', r);

// ---------- danh sách / lọc ----------
r = await user.get('/admin/parking/tickets?limit=200');
ok(r.s === 200 && r.j.total === r.j.parked_count + r.j.returned_count && r.j.items.length === r.j.total, 'không lọc: total = parked + returned', { t: r.j.total, p: r.j.parked_count, r: r.j.returned_count });
ok(r.j.items.every((t, i, a) => i === 0 || a[i - 1].received_at_epoch_ms >= t.received_at_epoch_ms), 'mới nhất trước');
const all = r.j;
r = await user.get('/admin/parking/tickets?status=parked&limit=200');
ok(r.j.items.every((t) => t.checkout_at_epoch_ms === null) && r.j.total === all.parked_count && r.j.parked_count === all.parked_count, 'status=parked');
r = await user.get('/admin/parking/tickets?status=returned&limit=200');
ok(r.j.items.every((t) => t.checkout_at_epoch_ms !== null) && r.j.total === all.returned_count, 'status=returned');
ok((await user.get('/admin/parking/tickets?status=abc')).s === 422, 'status lạ → 422');
r = await user.get('/admin/parking/tickets?q=51f12345');
ok(r.j.total === 1 && r.j.items[0].ticket_code === T1.ticket_code, 'tìm theo biển số không phân biệt dấu / hoa thường', r.j);
r = await user.get('/admin/parking/tickets?q=' + encodeURIComponent('0901234567'));
ok(r.j.total === 1 && r.j.items[0].ticket_code === T1.ticket_code, 'tìm theo SĐT (bỏ khoảng trắng)', r.j);
r = await user.get('/admin/parking/tickets?q=' + encodeURIComponent('nguyễn văn'));
ok(r.j.total === 1, 'tìm theo tên khách', r.j);
r = await user.get('/admin/parking/tickets?q=' + T3.ticket_code.toLowerCase());
ok(r.j.total === 1 && r.j.items[0].ticket_code === T3.ticket_code, 'tìm theo mã phiếu', r.j);
r = await user.get('/admin/parking/tickets?q=51f12345&status=parked');
ok(r.j.total === 0 && r.j.parked_count === 0 && r.j.returned_count === 1, 'q + status=parked: đếm theo q, total theo q + status', r.j);
r = await user.get('/admin/parking/tickets?q=%25');
ok(r.s === 200 && r.j.total === 0, 'ký tự % trong q không là ký tự đại diện', r.j.total);
r = await user.get('/admin/parking/tickets?limit=2&offset=1');
ok(r.j.items.length === 2 && r.j.total === all.total && r.j.items[0].ticket_code === all.items[1].ticket_code, 'phân trang limit / offset', r.j.items?.length);
ok((await user.get('/admin/parking/tickets?limit=0')).s === 422 && (await user.get('/admin/parking/tickets?limit=1000')).s === 422, 'limit ngoài 1..200 → 422');
r = await admin.get('/admin/parking/tickets');
ok(r.s === 200, 'admin gốc có mọi quyền Giữ xe');

// ---------- nhật ký + danh mục quyền ----------
ok(Number(psql(`SELECT count(*) FROM activity_logs WHERE entity IN ('parking_rates','parking_ticket')`)) >= 8, 'ghi activity_logs cho đổi bảng giá / nhận xe / trả xe');
ok(Number(psql(`SELECT count(*) FROM permissions WHERE group_key = 'parking' AND key IN ('access_parking','manage_parking_rates') AND protects_holder = false`)) === 2, 'danh mục quyền có nhóm Giữ xe + 2 khóa (protects_holder = false)');

console.log(`\nparking-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
