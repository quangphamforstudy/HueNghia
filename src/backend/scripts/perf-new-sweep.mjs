// Đo thời gian API module mới (Đại lý, Kế toán, Lịch sử phơi, Nhật ký đăng nhập, Thống kê nhân sự, Khách hàng, Trung chuyển): mỗi GET gọi N lần tuần tự → p50 / p95 / max (ms),
// rồi cả cụm song song như khi mở trang. Ngưỡng: p95 > BUDGET_MS (mặc định 300) → báo CHẬM và thoát mã 1.
//   API=http://localhost:8091/api N=30 npm run test:perf-new
const B = process.env.API ?? 'http://localhost:8091/api';
const N = Number(process.env.N ?? 30);
const BUDGET = Number(process.env.BUDGET_MS ?? 300);
let cookie = '';
const call = async (method, path, body) => {
  const t0 = performance.now();
  const res = await fetch(B + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  for (const c of res.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const text = await res.text();
  return { s: res.status, ms: performance.now() - t0, bytes: text.length };
};
let r = await call('POST', '/auth/login', { username: 'admin', password: 'Admin12345' });
if (r.s !== 200) r = await call('POST', '/auth/login', { username: 'admin', password: 'ChangeMe123' });
if (r.s !== 200) { console.log('không đăng nhập được'); process.exit(1); }
const today = new Date().toISOString().slice(0, 10);
const paths = [
  '/admin/agents', `/admin/agent-stats`, '/admin/agent-periods', '/admin/agent-debts', '/admin/agent-debts/creatable',
  '/accounting/options', '/accounting/revenue', '/accounting/expense-groups', '/accounting/expense-requests?scope=all', '/accounting/expense-vouchers', `/accounting/reports/profit-loss?period=year&date=${today}`,
  '/accounting/fuel-logs', '/accounting/fixed-assets', '/accounting/partner-debts', '/accounting/vehicle-compliance',
  '/admin/trip-history/departures?limit=20', '/admin/trip-history/reopens?limit=20', '/admin/trip-history/cancelled?limit=20', `/admin/trip-history/daily?date=${today}`,
  '/admin/auth-log/sessions?limit=20', '/admin/auth-log/events?limit=20', '/admin/auth-log/locked-accounts', '/admin/auth-log/devices',
  '/admin/hr-stats/trips?kind=driver', '/admin/hr-stats/trips?kind=helper',
  '/admin/customers?limit=20&sort=trips', '/admin/customers/pickup-areas', '/admin/tickets?page_size=20',
  '/transship/rows?date='+today, '/booking/stop-stations', '/booking/agents',
];
const pct = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];
let slow = 0;
console.log('endpoint'.padEnd(64), 'status  bytes     p50     p95     max');
for (const p of paths) {
  const ms = []; let last;
  for (let i = 0; i < N; i++) { last = await call('GET', p); ms.push(last.ms); }
  const p95 = pct(ms, 95);
  const bad = last.s !== 200 || p95 > BUDGET;
  if (bad) slow++;
  console.log(p.slice(0, 63).padEnd(64), String(last.s).padStart(6), String(last.bytes).padStart(7), pct(ms, 50).toFixed(1).padStart(7), p95.toFixed(1).padStart(7), Math.max(...ms).toFixed(1).padStart(7), bad ? (last.s !== 200 ? ' LỖI' : ' CHẬM') : '');
}
const t0 = performance.now();
await Promise.all(paths.slice(0, 12).map((p) => call('GET', p)));
console.log(`\ncụm ${12} truy vấn song song: ${(performance.now() - t0).toFixed(1)} ms`);
console.log(slow ? `${slow} endpoint chậm / lỗi` : `mọi endpoint p95 <= ${BUDGET} ms`);
process.exit(slow ? 1 : 0);
