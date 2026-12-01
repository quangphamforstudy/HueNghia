import { expect, request as pwRequest } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Backend thật cho các bước chuẩn bị dữ liệu (tạo tài khoản…) — cùng cổng với playwright.real.config.ts. */
export const API = process.env.REAL_API ?? 'http://localhost:8091/api';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345';
export const PRICING = '/admin/quan-ly-van-tai/quan-ly-gia';
export const sfx = Date.now().toString().slice(-6);

export async function login(page: Page, username: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill(username);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
}

/**
 * Chờ trang "yên" mà KHÔNG dùng `networkidle`: luồng SSE /api/events luôn giữ một kết nối mở nên Playwright không bao giờ thấy mạng rảnh (test treo tới hết giờ).
 * Thay bằng: đã `load`, rồi số request /api/* đã hoàn tất (trừ /api/events) không tăng thêm trong `quietMs`. Hết `timeout` thì thôi (không ném lỗi) —
 * bước kiểm sau đó (nội dung trang, thông báo lỗi) vẫn chạy trên những gì đã vẽ.
 */
export async function waitApiQuiet(page: Page, { quietMs = 700, timeout = 20_000 }: { quietMs?: number; timeout?: number } = {}) {
  await page.waitForLoadState('load', { timeout }).catch(() => undefined);
  const count = () =>
    page.evaluate(() => performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/') && !e.name.includes('/api/events')).length);
  const deadline = Date.now() + timeout;
  let last = await count();
  let stableSince = Date.now();
  while (Date.now() < deadline) {
    await page.waitForTimeout(150);
    const now = await count();
    if (now !== last) {
      last = now;
      stableSince = Date.now();
    } else if (Date.now() - stableSince >= quietMs) return;
  }
}

/** Client API đã đăng nhập admin (cookie phiên giữ trong context). */
export async function adminApi() {
  const ctx = await pwRequest.newContext({ baseURL: API + '/' });
  const res = await ctx.post('auth/login', { data: { username: 'admin', password: ADMIN_PASSWORD } });
  if (!res.ok()) throw new Error(`admin không đăng nhập được (${res.status()}) — chạy npm run db:seed hoặc đặt E2E_ADMIN_PASSWORD`);
  return ctx;
}

/** Tạo loại nhân viên + nhân viên + tài khoản có đúng các quyền; trả tên đăng nhập + mật khẩu (đã đổi lần đầu). */
export async function createActor(tag: string, permissions: string[]) {
  const admin = await adminApi();
  const post = async (path: string, data: unknown) => {
    const r = await admin.post(path, { data });
    if (r.status() !== 201) throw new Error(`${path} → ${r.status()} ${await r.text()}`);
    return r.json();
  };
  const type = await post('admin/employee-types', {
    name: `E2E giá ${tag} ${sfx}`,
    requires_license: false,
    is_active: true,
    note: null,
    permissions,
    grantable_permissions: [],
  });
  const emp = await post('admin/employees', {
    employee_type_id: type.id,
    full_name: `E2E giá ${tag} ${sfx}`,
    phone_number: '0900000000',
    email: null,
    address: null,
    license: null,
    license_expiry: null,
    hired_date: '2026-01-01',
    left_date: null,
    status_code: 'working',
    note: null,
    station_ids: [],
    primary_station_id: null,
    region_keys: [],
    reason: null,
  });
  const username = `e2e${tag.toLowerCase()}${sfx}`;
  await post('admin/users', { employee_id: emp.id, username, password: 'Matkhau12' });
  const own = await pwRequest.newContext({ baseURL: API + '/' });
  await own.post('auth/login', { data: { username, password: 'Matkhau12' } });
  await own.post('auth/change-password', { data: { current_password: 'Matkhau12', new_password: 'Matkhau34' } });
  await own.dispose();
  await admin.dispose();
  return { username, password: 'Matkhau34' };
}

/** Gỡ mọi khung giá của tuyến (dọn dữ liệu test) bằng API admin. */
export async function clearFrames(routeLabel: string) {
  const admin = await adminApi();
  const routes = await (await admin.get('admin/routes')).json();
  const route = routes.find((r: { label: string }) => r.label === routeLabel);
  const frames = await (await admin.get('admin/price-frames')).json();
  for (const f of frames.filter((x: { route_id: number }) => x.route_id === route?.id))
    await admin.fetch(`admin/price-frames/${f.route_id}/${f.frame_id}`, { method: 'DELETE' });
  await admin.dispose();
}
