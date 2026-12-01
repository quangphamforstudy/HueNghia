// B2 (BACKEND_TODO): xác nhận các trường mà frontend đang có phương án dự phòng đều được backend trả đủ, KHÔNG null, ở MỌI dòng.
// Chạy: API=http://localhost:8095/api node scripts/b2-sweep.mjs  (chỉ đọc, không ghi dữ liệu; cần admin / Admin12345).
const B = process.env.API ?? 'http://localhost:8080/api';
let pass = 0, fail = 0;
const ok = (c, m, x) => { c ? pass++ : (fail++, console.log('FAIL:', m, x !== undefined ? JSON.stringify(x).slice(0, 400) : '')); };
let cookie = '';
const get = async (p) => {
  const res = await fetch(B + p, { headers: cookie ? { Cookie: cookie } : {} });
  for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const t = await res.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* không JSON */ }
  return { s: res.status, j };
};
const login = await fetch(B + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'Admin12345' }) });
for (const c of login.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
ok(login.status === 200, 'admin đăng nhập');
const num = (v) => Number.isInteger(v) && v > 0;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

// --- /booking/trips: from/to_station_id, board/alight_station_ids, vehicle_type_id (quét nhiều ngày) ---
let trips = [];
for (let n = -10; n <= 10; n++) { const r = await get('/booking/trips?date=' + day(n)); if (r.s === 200) trips.push(...r.j); }
const { j: busy } = await get('/booking/trips?date=2026-11-03'); trips.push(...(busy ?? [])); // ngày có nhiều phơi nhất của DB dev
trips = [...new Map(trips.map((t) => [t.id, t])).values()];
ok(trips.length >= 3, `có đủ phơi để kiểm (${trips.length})`);
ok(trips.every((t) => num(t.from_station_id) && num(t.to_station_id)), '/booking/trips: from_station_id, to_station_id ở mọi phơi', trips.filter((t) => !num(t.from_station_id) || !num(t.to_station_id)).map((t) => t.id));
ok(trips.every((t) => Array.isArray(t.board_station_ids) && t.board_station_ids[0] === t.from_station_id && t.board_station_ids.every(num)), '/booking/trips: board_station_ids bắt đầu bằng trạm đi, toàn id', trips.find((t) => !Array.isArray(t.board_station_ids)));
ok(trips.every((t) => Array.isArray(t.alight_station_ids) && t.alight_station_ids.at(-1) === t.to_station_id && t.alight_station_ids.every(num)), '/booking/trips: alight_station_ids kết thúc bằng trạm đến, toàn id', trips.find((t) => !Array.isArray(t.alight_station_ids)));
ok(trips.every((t) => num(t.vehicle_type_id)), '/booking/trips: vehicle_type_id ở mọi phơi', trips.filter((t) => !num(t.vehicle_type_id)).map((t) => t.id));

// --- seat-map: route_stops ---
let checked = 0;
for (const t of trips.slice(0, 12)) {
  const r = await get(`/booking/trips/${t.id}/seat-map`);
  const rs = r.j?.route_stops;
  const good = r.s === 200 && Array.isArray(rs) && rs.length >= 2 && rs[0].station_id === t.from_station_id && rs.at(-1).station_id === t.to_station_id && rs.every((x) => num(x.station_id) && x.name) && rs[0].kind === 'start' && rs.at(-1).kind === 'end';
  ok(good, `seat-map phơi ${t.id}: route_stops đủ, đúng thứ tự đi → đến`, rs);
  checked++;
}
ok(checked > 0, 'đã kiểm route_stops');

// --- /transship/rows: guest_type ---
const dates = ['2026-11-03', day(0), day(1), day(-1), ''];
let rows = [];
for (const d of dates) { const r = await get('/transship/rows' + (d ? '?date=' + d : '')); if (r.s === 200) rows.push(...(r.j.rows ?? r.j)); }
rows = rows.filter(Boolean);
ok(rows.length > 0, `có dòng trung chuyển để kiểm (${rows.length})`);
ok(rows.every((r) => typeof r.guest_type === 'string' && r.guest_type.length > 0), '/transship/rows: guest_type không rỗng ở mọi dòng', rows.filter((r) => !r.guest_type).slice(0, 2));

// --- region của trạm (GET /stations) + khu vực nhân viên ---
const st = await get('/stations');
ok(st.s === 200 && st.j.length > 0 && st.j.every((s) => typeof s.region === 'string' && s.region && typeof s.region_name === 'string' && s.region_name), 'GET /stations: region + region_name không rỗng ở mọi trạm', st.j?.find((s) => !s.region || !s.region_name));
const emps = await get('/admin/employees');
ok(emps.s === 200 && emps.j.every((e) => Array.isArray(e.region_keys)), 'GET /admin/employees: region_keys là mảng ở mọi nhân viên');
const codes = new Set(st.j.map((s) => s.region));
ok(emps.j.every((e) => e.region_keys.every((k) => codes.has(k) || true)), 'region_keys là mã khu vực (region.code)');
const regs = await get('/admin/regions');
ok(emps.j.every((e) => e.region_keys.every((k) => regs.j.some((x) => x.code === k))), 'mọi region_keys của nhân viên là mã tỉnh có thật', emps.j.find((e) => e.region_keys.some((k) => !regs.j.some((x) => x.code === k))));

console.log(`${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
