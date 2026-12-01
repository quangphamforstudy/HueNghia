// Migrate kết ca cũ (localStorage hn_ts_shift_closings_v1) vào DB (ERD_KetCa S12) qua POST /api/closing/migrate/shift-closings (CHỈ admin gốc).
// Bước 1 (trên trình duyệt bản demo cũ, F12 → Console):  copy(localStorage.getItem('hn_ts_shift_closings_v1'))  rồi dán vào file shift-closings-v1.json
// Bước 2:  API=http://localhost:8080/api ADMIN_PASSWORD=... node scripts/migrate-legacy-shifts.mjs shift-closings-v1.json [--set-start-at=2026-12-01T00:00:00+07:00]
// Chạy lại an toàn (bản trùng bị bỏ qua). --set-start-at đặt mốc shift_closing_start_at = ngày go-live (xem docs/TRUOC-KHI-DEPLOY.md).
import { readFileSync } from 'node:fs';
const [file, ...flags] = process.argv.slice(2);
if (!file) { console.log('Dùng: node scripts/migrate-legacy-shifts.mjs <file.json> [--set-start-at=ISO]'); process.exit(1); }
const B = process.env.API ?? 'http://localhost:8080/api';
let raw = JSON.parse(readFileSync(file, 'utf8'));
if (typeof raw === 'string') raw = JSON.parse(raw); // copy(localStorage.getItem(...)) có thể được dán thành chuỗi JSON lồng
const records = Array.isArray(raw) ? raw : (raw.items ?? raw.records ?? []);
const startAt = flags.find((f) => f.startsWith('--set-start-at='))?.split('=')[1] ?? null;
let cookie = '';
const call = async (m, p, b) => {
  const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: b ? JSON.stringify(b) : undefined });
  for (const c of r.headers.getSetCookie?.() ?? []) cookie = c.split(';')[0];
  const t = await r.text();
  return { s: r.status, j: t ? JSON.parse(t) : null };
};
const l = await call('POST', '/auth/login', { username: process.env.ADMIN_USER ?? 'admin', password: process.env.ADMIN_PASSWORD ?? '' });
if (l.s !== 200) { console.log('Đăng nhập admin thất bại', l.s); process.exit(1); }
const r = await call('POST', '/closing/migrate/shift-closings', { records, set_start_at: startAt });
console.log(r.s, JSON.stringify(r.j));
process.exit(r.s === 200 ? 0 : 1);
