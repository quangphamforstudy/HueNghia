// Đo thời gian xử lý của API (không kiểm đúng sai): mỗi endpoint đọc gọi N lần tuần tự → p50 / p95 / max (ms), rồi cả cụm 5 truy vấn
// mà trang Quản lý giá bắn song song khi mở. Chạy: API=http://localhost:8091/api N=30 node scripts/perf-sweep.mjs
const B = process.env.API ?? 'http://localhost:8080/api';
const N = Number(process.env.N ?? 30);
let cookie = '';
const call = async (method, path, body) => {
  const t = performance.now();
  const res = await fetch(B + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const text = await res.text();
  return { ms: performance.now() - t, s: res.status, bytes: text.length };
};
const pct = (xs, p) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const f = (n) => n.toFixed(1).padStart(7);

let r = await call('POST', '/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await call('POST', '/auth/login', { username: 'admin', password: 'ChangeMe123' });
console.log(`login            ${f(r.ms)} ms (status ${r.s})`);

const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const paths = ['/auth/session', `/booking/trips?date=${today}`, '/booking/settings', '/booking/agents', '/booking/history', '/transship/rows', '/admin/price-frames', '/admin/routes', '/admin/directions', '/admin/stations', '/admin/vehicle-types', '/admin/trips', '/admin/employees', '/admin/users'];
console.log('endpoint                  status  bytes     p50     p95     max');
for (const p of paths) {
  await call('GET', p); // khởi động nóng
  const t = [];
  let last;
  for (let i = 0; i < N; i++) { last = await call('GET', p); t.push(last.ms); }
  console.log(`${p.padEnd(24)} ${String(last.s).padStart(6)} ${String(last.bytes).padStart(6)} ${f(pct(t, 0.5))} ${f(pct(t, 0.95))} ${f(Math.max(...t))}`);
}

const page = ['/admin/price-frames', '/admin/routes', '/admin/directions', '/admin/stations', '/admin/vehicle-types'];
const burst = [];
for (let i = 0; i < N; i++) {
  const t = performance.now();
  await Promise.all(page.map((p) => call('GET', p)));
  burst.push(performance.now() - t);
}
console.log(`\ncụm 5 truy vấn song song của trang giá: p50 ${f(pct(burst, 0.5))} ms, p95 ${f(pct(burst, 0.95))} ms`);
