// Quét API realtime sơ đồ ghế: giữ ghế tạm (POST / DELETE /booking/trips/:id/holds) + luồng SSE theo chuyến (GET /trips/:id/events).
// Cần backend đang chạy + DB đã seed. Chạy: API=http://localhost:5173/api npm run test:realtime (qua nginx = thử luôn cấu hình SSE).
// Mỗi lần chạy tạo 1 phơi ở ngày xa + 1 loại nhân viên (quyền book_ticket) + 2 tài khoản; cuối cùng hủy vé, hủy phơi.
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
  del = (p, b) => this.call('DELETE', p, b);
}
const code = (r) => r.j?.error?.code;
const sfx = Date.now().toString().slice(-6);
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
if (!/test|clean|c32/.test(process.env.TESTDB ?? '')) { console.error('Đặt TESTDB là DB test (tên chứa test|clean|c32); không chạy trên DB thật.'); process.exit(2); }
const psql = (sql) => execSync(`docker exec huenghia-db-1 psql -U huenghia -d ${process.env.TESTDB} -c "${sql}"`, { stdio: 'pipe' });

// ---------- dữ liệu ----------
const admin = new Client();
let r = await admin.post('/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await admin.post('/auth/login', { username: 'admin', password: 'ChangeMe123' });
ok(r.s === 200, 'admin đăng nhập được', r);

const [dirs, routes, stations, types] = await Promise.all(['directions', 'routes', 'stations', 'vehicle-types'].map(async (p) => (await admin.get('/admin/' + p)).j));
const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active));
const route = routes.find((x) => x.direction_id === dir?.id && x.active);
const stFrom = stations.find((s) => s.active && s.region_id === dir?.from_region_id);
const stTo = stations.find((s) => s.active && s.region_id === dir?.to_region_id);
const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null);
const veh = ((await admin.get('/admin/vehicles')).j ?? []).find((v) => v.is_active && v.vehicle_type_id === type?.id);
if (!(dir && route && stFrom && stTo && type && veh)) { console.log('thiếu dữ liệu tham chiếu'); process.exit(1); }
const T = (await admin.post('/admin/trips', { direction_id: dir.id, route_id: route.id, from_station_id: stFrom.id, to_station_id: stTo.id, depart_time: '06:00', vehicle_type_id: type.id, name: `Phơi realtime ${sfx}`, note: null, pickup_station_ids: [], depart_date: day(40 + Math.floor(Math.random() * 300)), vehicle_id: veh.id, driver_id: null, helper_id: null })).j;
ok(T?.id, 'tạo phơi test', T);

const etype = (await admin.post('/admin/employee-types', { name: `rt_dat_ve ${sfx}`, requires_license: false, is_active: true, note: null, permissions: ['book_ticket'], grantable_permissions: [] })).j;
const mkUser = async (tag) => {
  const e = (await admin.post('/admin/employees', { employee_type_id: etype.id, full_name: `RT ${tag} ${sfx}`, phone_number: '0909000000', status_code: 'working', hired_date: '2026-01-01', station_ids: [stFrom.id], primary_station_id: stFrom.id, region_keys: [] })).j;
  const username = `rt${tag}${sfx}`;
  await admin.post('/admin/users', { employee_id: e.id, username, password: 'Pass12345' });
  const c = new Client();
  const l = await c.post('/auth/login', { username, password: 'Pass12345' });
  ok(l.s === 200, `${username} đăng nhập được`, l);
  ok((await c.post('/auth/change-password', { current_password: 'Pass12345', new_password: 'Pass54321' })).s === 200, `${username} đổi mật khẩu lần đầu`);
  return { c, username };
};
const A = await mkUser('a');
const Bu = await mkUser('b');

const seats = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j.seats.filter((s) => !s.is_hidden && s.floor_type !== 'extra' && s.floor_type !== 'sub').map((s) => s.seat_code);
const [s1, s2, s3, s4, s5] = seats;
const holdsOf = async (c) => (await c.get(`/booking/trips/${T.id}/seat-map`)).j.holds;
const info = { customer_name: `Khách ${sfx}`, phone: `09${sfx}01`.slice(0, 10), phone_extra: [], guest_type: 'Khách trạm', from_station_id: stFrom.id, to_station_id: stTo.id, first_stop: stFrom.name, last_stop: stTo.name, pickup_address: null, dropoff_address: null, has_luggage: false, luggage_note: null, note: null, agent_id: null, unit_price: 250000, is_double_seat: false, zero_price_reason: null };
const book = (u, codes) => u.c.post('/booking/tickets', { trip_id: T.id, seat_codes: codes, ...info, deposit: null, rebook: false });
// hold = giữ / gia hạn (POST); mảng rỗng = nhả hết (DELETE không body); release = nhả đúng các ghế chỉ định.
const hold = (u, codes) => (Array.isArray(codes) && !codes.length ? u.c.del(`/booking/trips/${T.id}/holds`, {}) : u.c.post(`/booking/trips/${T.id}/holds`, { seat_codes: codes }));
const release = (u, codes) => u.c.del(`/booking/trips/${T.id}/holds`, { seat_codes: codes });

// ---------- xác thực / dữ liệu vào ----------
const anon = new Client();
ok((await anon.post(`/booking/trips/${T.id}/holds`, { seat_codes: [s1] })).s === 401, 'chưa đăng nhập POST holds → 401');
ok((await anon.del(`/booking/trips/${T.id}/holds`, {})).s === 401, 'chưa đăng nhập DELETE holds → 401');
ok((await anon.get(`/trips/${T.id}/events`)).s === 401, 'chưa đăng nhập GET /trips/:id/events → 401');
ok((await hold(A, 'x')).s === 422, 'seat_codes không phải mảng → 422');
ok((await hold(A, ['ZZ99'])).s === 422, 'ghế không tồn tại → 422');

// ---------- giữ / nhả ----------
r = await hold(A, [s1, s2]);
ok(r.s === 200 && r.j.seat_codes.length === 2 && r.j.expires_at, 'A giữ 2 ghế → 200 kèm expires_at', r);
let ha = await holdsOf(A.c), hb = await holdsOf(Bu.c);
ok(ha.length === 2 && ha.every((h) => h.mine && h.by_name === A.username), 'A thấy 2 ghế của mình (mine=true)', ha);
ok(hb.length === 2 && hb.every((h) => !h.mine && h.by_name === A.username), 'B thấy 2 ghế người khác giữ (mine=false, tên A)', hb);
const ttl = (Date.parse(ha[0].expires_at) - Date.now()) / 1000;
ok(ttl > 240 && ttl <= 301, 'thời hạn giữ ≈ 5 phút', ttl);

r = await hold(Bu, [s1]);
ok(r.s === 409 && code(r) === 'SEAT_HELD', 'B giữ ghế A đang giữ → 409 SEAT_HELD', r);
ok((await holdsOf(A.c)).length === 2, 'B bị từ chối không làm mất ghế của A');
r = await hold(Bu, [s3]);
ok(r.s === 200, 'B giữ ghế khác → 200', r);
r = await hold(A, [s1, s2]);
ok(r.s === 200 && (await holdsOf(A.c)).length === 3, 'A gia hạn (PUT lại cùng tập) → vẫn 200, không nhân đôi');

// ---------- đặt thật tôn trọng giữ ghế ----------
r = await book(Bu, [s1]);
ok(r.s === 409 && code(r) === 'SEAT_HELD', 'B đặt ghế A đang giữ → 409 SEAT_HELD', r);
r = await book(A, [s3]);
ok(r.s === 409 && code(r) === 'SEAT_HELD', 'A đặt ghế B đang giữ → 409 SEAT_HELD', r);
r = await admin.post('/booking/tickets', { trip_id: T.id, seat_codes: [s3], ...info, deposit: null, rebook: false });
ok(r.s === 409 && code(r) === 'SEAT_HELD', 'admin cũng không đặt được ghế B đang giữ → 409 SEAT_HELD', r);
r = await book(A, [s1, s2]);
ok(r.s === 201, 'A đặt đúng ghế mình giữ → 201', r);
ok((await holdsOf(A.c)).map((h) => h.seat_code).join() === s3, 'đặt xong thì xóa dòng giữ của ghế đã đặt (còn ghế B)');
r = await hold(Bu, [s1]);
ok(r.s === 409 && code(r) === 'SEAT_TAKEN', 'giữ ghế đã có vé → 409 SEAT_TAKEN', r);

// ---------- nhả / hết hạn ----------
r = await hold(Bu, []);
ok(r.s === 200 && (await holdsOf(A.c)).length === 0, 'B nhả hết bằng [] → seat-map không còn dòng giữ', r);
await hold(A, [s4]);
psql(`UPDATE seat_holds SET expires_at = now() - interval '1 second' WHERE trip_id = ${T.id}`);
ok((await holdsOf(Bu.c)).length === 0, 'giữ hết hạn: seat-map không trả nữa (không cần job dọn)');
r = await hold(Bu, [s4]);
ok(r.s === 200, 'ghế giữ đã hết hạn → B giữ được', r);
await hold(Bu, []);
await hold(A, [s5]);
psql(`UPDATE seat_holds SET expires_at = now() - interval '1 second' WHERE trip_id = ${T.id}`);
r = await book(Bu, [s5]);
ok(r.s === 201, 'ghế giữ đã hết hạn → B đặt được', r);
await hold(A, [seats[5]]);
await hold(A, [seats[5], seats[6]]);
ok((await holdsOf(Bu.c)).length === 2, 'POST thêm ghế → giữ thêm, KHÔNG làm mất ghế đã giữ (B thấy 2 ghế)');
r = await release(A, [seats[5]]);
ok(r.s === 200 && r.j.released === 1 && (await holdsOf(Bu.c)).map((h) => h.seat_code).join() === seats[6], 'DELETE đúng 1 ghế → chỉ ghế đó được nhả, ghế còn lại vẫn giữ', r);
r = await release(Bu, [seats[6]]);
ok(r.s === 200 && r.j.released === 0 && (await holdsOf(A.c)).length === 1, 'B nhả ghế của A → không nhả được (released 0), ghế A vẫn giữ', r);
await hold(A, []);

// ---------- Trung chuyển (gán ghế cho khách Rước liền) tôn trọng giữ ghế ----------
const pickup = (await admin.post('/transship/pickups', { customer_name: `Khách TC ${sfx}`, phone: `09${sfx}02`.slice(0, 10), phone_extra: [], ticket_count: 1, pickup_date: day(0), from_station_id: stFrom.id, pickup_address: '12 Lê Lợi, Q1', to_station_id: stTo.id, dropoff_address: null, note: null })).j?.pickup_request_id;
ok(pickup, 'tạo khách Rước liền');
const assign = (codes) => admin.post(`/transship/pickups/${pickup}/assign`, { trip_id: T.id, seat_codes: codes, unit_price: 280000, is_double_seat: false, zero_price_reason: null, payment_method: 'Tiền mặt', expect_ticket_id: null });
const sT = seats[7];
await hold(A, [sT]);
r = await assign([sT]);
ok(r.s === 409 && code(r) === 'SEAT_HELD', 'trung chuyển gán ghế A đang giữ → 409 SEAT_HELD', r);
await hold(A, []);
r = await assign([sT]);
ok(r.s === 200, 'A nhả ghế → trung chuyển gán được', r);
ok(!(await holdsOf(A.c)).some((h) => h.seat_code === sT), 'gán xong không còn dòng giữ của ghế đó');

// ---------- SSE ----------
const ac = new AbortController();
const res = await fetch(B + `/trips/${T.id}/events`, { headers: { Cookie: Bu.c.cookie, Accept: 'text/event-stream' }, signal: ac.signal });
ok(res.status === 200 && (res.headers.get('content-type') ?? '').startsWith('text/event-stream'), 'GET /trips/:id/events → 200 text/event-stream', { s: res.status, ct: res.headers.get('content-type') });
let buf = '';
const reader = res.body.getReader();
const dec = new TextDecoder();
const pump = (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value); } } catch { /* abort */ } })();
const waitFor = async (re, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (re.test(buf)) return true; await new Promise((x) => setTimeout(x, 50)); } return false; };
buf = '';
const t0 = Date.now();
await hold(A, [s4]);
ok(await waitFor(/event: change/, 3000), `A giữ ghế → B nhận event: change qua SSE (${Date.now() - t0} ms)`, buf);
buf = '';
await hold(A, []);
ok(await waitFor(/event: change/, 3000), 'A nhả ghế → B nhận event: change');
buf = '';
await A.c.get(`/booking/trips/${T.id}/seat-map`);
await new Promise((x) => setTimeout(x, 600));
ok(!/event: change/.test(buf), 'GET (chỉ đọc) KHÔNG phát change');
buf = '';
r = await book(A, ['ZZ99']);
await new Promise((x) => setTimeout(x, 600));
ok(r.s !== 201 && !/event: change/.test(buf), 'request ghi THẤT BẠI không phát change', { s: r.s, buf });
ac.abort();
await pump;

// ---------- Luồng của chuyến KHÁC không nhận sự kiện ----------
const ac3 = new AbortController();
const res3 = await fetch(B + `/trips/${T.id + 1_000_000}/events`, { headers: { Cookie: Bu.c.cookie }, signal: ac3.signal });
let buf3 = '';
const rd3 = res3.body.getReader();
const p3 = (async () => { try { for (;;) { const { value, done } = await rd3.read(); if (done) break; buf3 += dec.decode(value); } } catch { /* abort */ } })();
await new Promise((x) => setTimeout(x, 400));
buf3 = '';
await hold(A, [s4]);
await new Promise((x) => setTimeout(x, 800));
ok(!/event: change/.test(buf3), 'luồng chuyến khác KHÔNG nhận change của chuyến này', buf3);
await hold(A, []);
ac3.abort();
await p3;

// ---------- Nhiều instance (cần API2 = instance API thứ hai cùng DB): ghi ở instance 1, SSE ở instance 2 vẫn nhận ----------
if (process.env.API2) {
  const ac2 = new AbortController();
  const res2 = await fetch(process.env.API2 + `/trips/${T.id}/events`, { headers: { Cookie: Bu.c.cookie }, signal: ac2.signal });
  let buf2 = '';
  const rd2 = res2.body.getReader();
  const p2 = (async () => { try { for (;;) { const { value, done } = await rd2.read(); if (done) break; buf2 += dec.decode(value); } } catch { /* abort */ } })();
  await new Promise((x) => setTimeout(x, 500));
  buf2 = '';
  await hold(A, [s4]);
  const t2 = Date.now();
  let got = false;
  while (Date.now() - t2 < 3000 && !(got = /event: change/.test(buf2))) await new Promise((x) => setTimeout(x, 50));
  ok(got, `ghi ở instance 1 → SSE ở instance 2 nhận change qua LISTEN/NOTIFY (${Date.now() - t2} ms)`, buf2);
  await hold(A, []);
  ac2.abort();
  await p2;
}

// ---------- dọn ----------
const tks = (await admin.get(`/booking/trips/${T.id}/seat-map`)).j.tickets;
for (const t of tks) await admin.post(`/booking/trips/${T.id}/cancel-seats`, { seat_codes: t.seat_codes, reason: 'dọn test', refund: null });
const ac4 = new AbortController();
const res4 = await fetch(B + `/trips/${T.id}/events`, { headers: { Cookie: Bu.c.cookie }, signal: ac4.signal });
let buf4 = '';
const rd4 = res4.body.getReader();
const p4 = (async () => { try { for (;;) { const { value, done } = await rd4.read(); if (done) break; buf4 += dec.decode(value); } } catch { /* abort */ } })();
await new Promise((x) => setTimeout(x, 400));
buf4 = '';
const reason = ((await admin.get('/admin/cancel-reasons')).j ?? [])[0];
const cx = await admin.post(`/admin/trips/${T.id}/cancel`, { cancel_reason_id: reason?.id, cancel_note: 'dọn test' });
ok(cx.s === 200, 'hủy phơi test', cx);
await new Promise((x) => setTimeout(x, 800));
ok(/event: change/.test(buf4), 'hủy phơi → luồng của chuyến nhận change', buf4);
ac4.abort();
await p4;
psql(`DELETE FROM seat_holds WHERE trip_id = ${T.id}`);

console.log(`\nrealtime-sweep: ${pass} đạt, ${fail} lỗi`);
process.exit(fail ? 1 : 0);
