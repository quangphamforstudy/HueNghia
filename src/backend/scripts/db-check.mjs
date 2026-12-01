// Kiểm ràng buộc / trigger của DB theo các ERD trong Plan/ (không qua API). Mỗi thử nghiệm chạy trong MỘT giao dịch rồi rollback,
// nên không để lại dữ liệu. Cần DB đã migrate + seed. Chạy: npm run test:db
import { PrismaClient } from '@prisma/client';

try { process.loadEnvFile(); } catch { /* biến môi trường do hệ thống cấp */ }
const db = new PrismaClient();
let pass = 0, fail = 0;
const ROLLBACK = Symbol('rollback');

/** Chạy `sqls` tuần tự trong 1 giao dịch rồi rollback; trả { ok } hoặc { err: {code, msg} } của câu lỗi đầu tiên. */
async function run(sqls) {
  const list = Array.isArray(sqls) ? sqls : [sqls];
  let out;
  try {
    await db.$transaction(async (tx) => {
      try { for (const s of list) await tx.$executeRawUnsafe(s); out = { ok: true }; }
      catch (e) { out = { err: { code: e.meta?.code ?? e.code, msg: String(e.meta?.message ?? e.message) } }; }
      throw ROLLBACK;
    });
  } catch (e) { if (e !== ROLLBACK) throw e; }
  return out;
}
/** Phải bị DB từ chối; `code` = SQLSTATE (23514 check/trigger, 23505 unique, 23503 FK, 23502 not null) */
async function mustFail(name, sqls, code) {
  const r = await run(sqls);
  const good = r.err && (!code || r.err.code === code);
  good ? pass++ : (fail++, console.log('FAIL:', name, '→', r.ok ? 'DB đã CHẤP NHẬN' : `mã lỗi ${r.err.code}, mong ${code}: ${r.err.msg.slice(0, 160)}`));
}
async function mustPass(name, sqls) {
  const r = await run(sqls);
  r.ok ? pass++ : (fail++, console.log('FAIL:', name, '→ DB từ chối:', r.err.code, r.err.msg.slice(0, 200)));
}
const one = async (sql) => (await db.$queryRawUnsafe(sql))[0];
const q = (s) => String(s).replace(/'/g, "''");

// ---------- dữ liệu mẫu để dựng câu lệnh ----------
const root = await one(`SELECT user_id FROM users WHERE is_root AND is_active LIMIT 1`);
const user = await one(`SELECT user_id, employee_id, username FROM users WHERE NOT is_root LIMIT 1`);
const license = await one(`SELECT id FROM employee_types WHERE requires_license LIMIT 1`);
const plain = await one(`SELECT id FROM employee_types WHERE NOT requires_license LIMIT 1`);
const emp = await one(`SELECT id, employee_type_id FROM employees ORDER BY id LIMIT 1`);
const routeRow = await one(`SELECT id, label, abbr FROM routes WHERE abbr IS NOT NULL LIMIT 1`);
const st = await db.$queryRawUnsafe(`SELECT id FROM stations ORDER BY id LIMIT 2`);
const type = await one(`SELECT id, name FROM vehicle_types WHERE deleted_at IS NULL AND scope='line' LIMIT 1`);
const layout = await one(`SELECT id, name FROM seat_layouts WHERE deleted_at IS NULL LIMIT 1`);
const veh = await one(`SELECT plate, vehicle_type_id FROM vehicles LIMIT 1`);
const stop = await one(`SELECT station_id, name FROM stop_stations LIMIT 1`);
const price = await one(`SELECT from_station_id, to_station_id, vehicle_type_id FROM station_prices LIMIT 1`);
const frame = await one(`SELECT route_id, frame_id FROM route_price_frames LIMIT 1`);
const prim = await one(`SELECT employee_id, station_id FROM employee_stations WHERE valid_to IS NULL AND is_primary LIMIT 1`);
const dir = await one(`SELECT id, from_region_id FROM directions LIMIT 1`);
const code = await one(`SELECT code FROM seat_codes LIMIT 1`);
const ok = [root, user, license, plain, emp, routeRow, type, layout, veh, stop, price, frame, prim, dir, code].every(Boolean) && st.length >= 2;
if (!ok) { console.log('Thiếu dữ liệu mẫu — chạy npm run db:seed.'); process.exit(1); }
const S = String;

// ---------- TRIGGER theo ERD nhân sự ----------
await mustFail('T1: thêm NV loại cần bằng lái mà thiếu bằng', `INSERT INTO employees(employee_type_id,full_name,status_code,employee_code) VALUES (${license.id},'t1','working','NV99998')`, '23514');
await mustFail('T1: có hạng, thiếu hạn bằng', `INSERT INTO employees(employee_type_id,full_name,status_code,employee_code,license) VALUES (${license.id},'t1','working','NV99998','D')`, '23514');
await mustFail('T1: đổi NV sang loại cần bằng mà chưa có bằng', `UPDATE employees SET employee_type_id=${license.id}, license=NULL, license_expiry=NULL WHERE id=${emp.id}`, '23514');
await mustPass('T1: loại cần bằng, đủ hạng + hạn → được', `INSERT INTO employees(employee_type_id,full_name,status_code,employee_code,license,license_expiry) VALUES (${license.id},'t1','working','NV99998','D','2030-01-01')`);
await mustPass('T1: loại không cần bằng, không bằng → được', `INSERT INTO employees(employee_type_id,full_name,status_code,employee_code) VALUES (${plain.id},'t1','working','NV99998')`);
await mustFail('T3: đổi is_root của tài khoản', `UPDATE users SET is_root = NOT is_root WHERE user_id='${user.user_id}'`);
await mustFail('T3: đổi employee_id của tài khoản', `UPDATE users SET employee_id=(SELECT id FROM employees WHERE id<>${S(user.employee_id)} ORDER BY id LIMIT 1) WHERE user_id='${user.user_id}'`);
await mustPass('T3: ghi lại cùng giá trị (không đổi) → được', `UPDATE users SET employee_id=employee_id, is_root=is_root WHERE user_id='${user.user_id}'`);
await mustFail('T4: xoá tài khoản thường', `DELETE FROM users WHERE user_id='${user.user_id}'`, '23514');
await mustFail('T4: xoá admin gốc', `DELETE FROM users WHERE user_id='${root.user_id}'`, '23514');
await mustFail('T5: khoá admin gốc cuối cùng', `UPDATE users SET is_active=false, locked_at=now(), lock_reason='x' WHERE user_id='${root.user_id}'`, '23514');
await mustPass('T5: khoá admin gốc khi còn admin gốc khác → được', [
  `INSERT INTO users(user_id,username,display_name,is_root,password_hash,must_change_password) VALUES (gen_random_uuid(),'root2_tmp','Root 2',true,'x',false)`,
  `UPDATE users SET is_active=false, locked_at=now(), lock_reason='x' WHERE user_id='${root.user_id}'`]);
await mustFail('T6: đổi code loại nhân viên', `UPDATE employee_types SET code='doi_ma' WHERE id=${plain.id}`, '23514');
await mustFail('T6: đổi code trạng thái làm việc', `UPDATE employment_statuses SET code='doi_ma' WHERE code='suspended'`, '23514');
await mustPass('T6: sửa tên loại (không đổi code) → được', `UPDATE employee_types SET name=name WHERE id=${plain.id}`);

// ---------- CHECK / UNIQUE / FK nhân sự ----------
await mustFail('username sai mẫu (chữ hoa)', `UPDATE users SET username='ABC' WHERE user_id='${user.user_id}'`, '23514');
await mustFail('username quá ngắn', `UPDATE users SET username='ab' WHERE user_id='${user.user_id}'`, '23514');
await mustFail('username trùng tài khoản khác', `UPDATE users SET username='admin' WHERE user_id='${user.user_id}'`, '23505');
await mustFail('khoá tài khoản thiếu lý do', `UPDATE users SET is_active=false WHERE user_id='${user.user_id}'`, '23514');
await mustFail('mỗi NV một tài khoản (employee_id UNIQUE)', `INSERT INTO users(user_id,employee_id,username,password_hash) VALUES (gen_random_uuid(),${S(user.employee_id)},'tmp_dup','x')`, '23505');
await mustFail('tài khoản thường phải có employee_id', `INSERT INTO users(user_id,username,password_hash) VALUES (gen_random_uuid(),'tmp_noemp','x')`, '23514');
await mustFail('admin gốc phải có display_name', `INSERT INTO users(user_id,username,is_root,password_hash) VALUES (gen_random_uuid(),'tmp_root',true,'x')`, '23514');
await mustFail('mã NV sai mẫu', `UPDATE employees SET employee_code='X1' WHERE id=${emp.id}`, '23514');
await mustFail('mã NV trùng', `INSERT INTO employees(employee_type_id,full_name,status_code,employee_code) VALUES (${plain.id},'d','working',(SELECT employee_code FROM employees WHERE id=${emp.id}))`, '23505');
await mustFail('mã NV NULL', `INSERT INTO employees(employee_type_id,full_name,status_code) VALUES (${plain.id},'d','working')`, '23502');
await mustFail('trạng thái "left" mà không có left_date', `UPDATE employees SET status_code='left', left_date=NULL WHERE id=${emp.id}`, '23514');
await mustFail('có left_date mà trạng thái không phải left', `UPDATE employees SET left_date='2026-01-01', status_code='working' WHERE id=${emp.id}`, '23514');
await mustFail('left_date < hired_date', `UPDATE employees SET status_code='left', hired_date='2026-05-01', left_date='2026-01-01' WHERE id=${emp.id}`, '23514');
await mustFail('mã loại NV sai mẫu', `INSERT INTO employee_types(code,name) VALUES ('Sai Ma','x')`, '23514');
await mustFail('mã loại NV trùng', `INSERT INTO employee_types(code,name) SELECT code,'x2' FROM employee_types LIMIT 1`, '23505');
await mustFail('trạng thái working không được khoá tài khoản', `UPDATE employment_statuses SET locks_account=true WHERE code='working'`, '23514');
await mustFail('trạng thái left phải khoá tài khoản', `UPDATE employment_statuses SET locks_account=false WHERE code='left'`, '23514');
await mustFail('trạm chính thứ hai đang áp dụng của một NV', `INSERT INTO employee_stations(employee_id,station_id,is_primary,valid_from,changed_by) SELECT ${prim.employee_id}, id, true, now(), '${root.user_id}' FROM stations WHERE id<>${prim.station_id} LIMIT 1`, '23505');
await mustFail('trạm của NV trùng khi đang áp dụng', `INSERT INTO employee_stations(employee_id,station_id,is_primary,valid_from,changed_by) VALUES (${prim.employee_id},${prim.station_id},false,now(),'${root.user_id}')`, '23505');
await mustFail('valid_to < valid_from', `INSERT INTO employee_type_history(employee_id,employee_type_id,valid_from,valid_to,changed_by) VALUES (${emp.id},${plain.id},now(),now() - interval '1 day','${root.user_id}')`, '23514');
await mustFail('một NV hai dòng lịch sử loại đang mở', `INSERT INTO employee_type_history(employee_id,employee_type_id,valid_from,changed_by) VALUES (${emp.id},${plain.id},now(),'${root.user_id}')`, '23505');

// ---------- mạng lưới ----------
await mustFail('hướng: tỉnh đi = tỉnh đến', `UPDATE directions SET to_region_id=from_region_id WHERE id=${dir.id}`, '23514');
await mustFail('hướng: mã trùng', `INSERT INTO directions(code,from_region_id,to_region_id,label,sort_order) SELECT code,from_region_id,to_region_id,'x',99 FROM directions WHERE id=${dir.id}`, '23505');
await mustFail('tuyến: mã tuyến sai mẫu', `UPDATE routes SET abbr='sai ma' WHERE id=${routeRow.id}`, '23514');
await mustFail('tuyến: tên trùng (không phân biệt hoa thường)', `INSERT INTO routes(direction_id,label,sort_order) SELECT direction_id, upper('${q(routeRow.label)}'), 99 FROM routes WHERE id=${routeRow.id}`, '23505');
await mustFail('tuyến: mã tuyến trùng', `INSERT INTO routes(direction_id,label,abbr,sort_order) SELECT direction_id,'tuyến tmp',abbr,99 FROM routes WHERE id=${routeRow.id}`, '23505');
await mustFail('điểm dừng: trùng tên trong cùng trạm', `INSERT INTO stop_stations(station_id,name,code,sort_order) VALUES (${stop.station_id},'${q(stop.name)}','D9999',99)`, '23505');
await mustFail('trạm: tỉnh không tồn tại (FK)', `UPDATE stations SET region_id=999999 WHERE id=${st[0].id}`, '23503');
await mustFail('tuyến: hướng không tồn tại (FK)', `UPDATE routes SET direction_id=999999 WHERE id=${routeRow.id}`, '23503');
await mustFail('trạm của tuyến phải tồn tại (FK)', `INSERT INTO route_from_stations(route_id,station_id) VALUES (${routeRow.id},999999)`, '23503');

// ---------- vận tải ----------
await mustFail('mã ghế có khoảng trắng đầu/cuối', `INSERT INTO seat_codes(code,floor,permission_key) VALUES (' ZZ ',1,'manage_vehicle_seats')`, '23514');
await mustFail('mã ghế: tầng ngoài 1..2', `UPDATE seat_codes SET floor=3 WHERE code='${code.code}'`, '23514');
await mustFail('mã ghế: sai permission_key', `UPDATE seat_codes SET permission_key='manage_hr' WHERE code='${code.code}'`, '23514');
await mustFail('sơ đồ: cols_per_row ngoài 2..3', `UPDATE seat_layouts SET cols_per_row=4 WHERE id=${layout.id}`, '23514');
await mustFail('sơ đồ: tên trùng (không phân biệt hoa thường) khi chưa xoá', `INSERT INTO seat_layouts(name,cols_per_row,is_double_deck) VALUES (upper('${q(layout.name)}'),2,false)`, '23505');
await mustPass('sơ đồ: tên trùng với sơ đồ ĐÃ XOÁ → được', [`UPDATE seat_layouts SET deleted_at=now() WHERE id=${layout.id}`, `INSERT INTO seat_layouts(name,cols_per_row,is_double_deck) VALUES ('${q(layout.name)}',2,false)`]);
await mustFail('loại xe: tên trùng khi chưa xoá', `INSERT INTO vehicle_types(name,scope,is_passenger,is_cargo,seat_count,permission_key) VALUES (upper('${q(type.name)}'),'shuttle',true,false,7,'manage_vehicle_types')`, '23505');
await mustFail('loại xe: scope sai', `UPDATE vehicle_types SET scope='x' WHERE id=${type.id}`, '23514');
await mustFail('loại xe: không chở khách cũng không chở hàng', `UPDATE vehicle_types SET is_passenger=false,is_cargo=false,seat_count=0,default_layout_id=NULL WHERE id=${type.id}`, '23514');
await mustFail('loại xe tuyến chở khách phải có sơ đồ', `UPDATE vehicle_types SET default_layout_id=NULL, seat_count=10 WHERE id=${type.id}`, '23514');
await mustFail('loại xe: có sơ đồ thì seat_count phải NULL', `UPDATE vehicle_types SET seat_count=34 WHERE id=${type.id}`, '23514');
await mustFail('loại xe: không chở khách thì không có sơ đồ', `UPDATE vehicle_types SET is_passenger=false,is_cargo=true WHERE id=${type.id}`, '23514');
await mustFail('xe: biển số có khoảng trắng / chữ thường', `UPDATE vehicles SET plate='51f 123' WHERE plate='${veh.plate}'`, '23514');
await mustFail('xe: biển số trùng', `INSERT INTO vehicles(plate,vehicle_type_id,permission_key) VALUES ('${veh.plate}',${veh.vehicle_type_id},'manage_vehicles')`, '23505');
await mustFail('xe: loại xe không tồn tại (FK)', `UPDATE vehicles SET vehicle_type_id=999999 WHERE plate='${veh.plate}'`, '23503');
await mustFail('xoá sơ đồ đang là mặc định của loại xe (FK)', `DELETE FROM seat_layouts WHERE id=(SELECT default_layout_id FROM vehicle_types WHERE id=${type.id})`, '23503');

// ---------- giá (ERD_Gia) ----------
const pk = `from_station_id=${price.from_station_id} AND to_station_id=${price.to_station_id} AND vehicle_type_id=${price.vehicle_type_id}`;
await mustFail('giá: trạm đi = trạm đến', `INSERT INTO station_prices(from_station_id,to_station_id,vehicle_type_id,price) VALUES (${st[0].id},${st[0].id},${type.id},1000)`, '23514');
await mustFail('giá: price = 0', `UPDATE station_prices SET price=0 WHERE ${pk}`, '23514');
await mustFail('giá: giá đôi âm', `UPDATE station_prices SET double_seat_price=-1 WHERE ${pk}`, '23514');
await mustFail('giá: trùng khoá (đi, đến, loại xe)', `INSERT INTO station_prices(from_station_id,to_station_id,vehicle_type_id,price) VALUES (${price.from_station_id},${price.to_station_id},${price.vehicle_type_id},5)`, '23505');
await mustFail('giá: loại xe không tồn tại (FK)', `INSERT INTO station_prices(from_station_id,to_station_id,vehicle_type_id,price) VALUES (${st[0].id},${st[1].id},999999,5)`, '23503');
await mustFail('giá: trạm không tồn tại (FK)', `INSERT INTO station_prices(from_station_id,to_station_id,vehicle_type_id,price) VALUES (999999,${st[1].id},${type.id},5)`, '23503');
await mustFail('giá chờ = 0', `UPDATE route_price_frame_vehicles SET pending_price=0 WHERE route_id=${frame.route_id} AND frame_id='${frame.frame_id}'`, '23514');
await mustFail('giá chờ đôi âm', `UPDATE route_price_frame_vehicles SET pending_double_seat_price=-5 WHERE route_id=${frame.route_id} AND frame_id='${frame.frame_id}'`, '23514');
await mustFail('khung giá: trùng (tuyến, mã khung)', `INSERT INTO route_price_frames(route_id,frame_id) VALUES (${frame.route_id},'${frame.frame_id}')`, '23505');
await mustFail('khung giá: tuyến không tồn tại (FK)', `INSERT INTO route_price_frames(route_id,frame_id) VALUES (999999,'pfx')`, '23503');
await mustFail('trạm của khung: khung không tồn tại (FK)', `INSERT INTO route_price_frame_froms(route_id,frame_id,station_id) VALUES (${frame.route_id},'khong-co',${st[0].id})`, '23503');
await mustPass('xoá tuyến → xoá khung giá theo (ON DELETE CASCADE)', [`DELETE FROM routes WHERE id=${frame.route_id}`, `SELECT 1 / (CASE WHEN EXISTS (SELECT 1 FROM route_price_frames WHERE route_id=${frame.route_id}) THEN 0 ELSE 1 END)`]);
await mustFail('xoá loại xe còn giá (FK)', `DELETE FROM vehicle_types WHERE id=${price.vehicle_type_id}`, '23503');
await mustFail('nhật ký: category sai', `INSERT INTO activity_logs(category,event_type) VALUES ('khac','x')`, '23514');

console.log(`\n${pass} đạt, ${fail} lỗi`);
await db.$disconnect();
process.exit(fail ? 1 : 0);
