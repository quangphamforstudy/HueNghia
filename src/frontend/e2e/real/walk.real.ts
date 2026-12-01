import { expect, request as pwRequest, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { adminApi, API, createActor, login, waitApiQuiet } from './support';

/**
 * Duyệt MỌI trang của web thật (trình duyệt → frontend → /api → backend → DB) bằng admin và từng loại nhân viên: không được có lỗi console / lỗi JS / API 5xx;
 * API 4xx chỉ chấp nhận 401 / 403 ở trang người đó không có quyền. Chạy: REAL_BASE=http://localhost:5180 npx playwright test -c playwright.real.config.ts walk
 */
const ROUTES = [
  '/',
  '/dat-ve',
  '/dat-ve/trung-chuyen',
  '/dat-ve/lich-su',
  '/dat-ve/phoi-xe',
  '/dat-ve/ket-ca',
  '/admin',
  '/admin/nhan-su/cau-hinh',
  '/admin/nhan-su/nhan-vien',
  '/admin/nhan-su/tai-khoan',
  '/admin/nhan-su/thong-ke',
  '/admin/quan-ly-van-tai/tram-xe',
  '/admin/quan-ly-van-tai/tuyen-xe',
  '/admin/quan-ly-van-tai/phoi-xe',
  '/admin/quan-ly-van-tai/quan-ly-gia',
  '/admin/quan-ly-van-tai/trung-chuyen',
  '/admin/quan-ly-van-tai/phong-ve',
  '/admin/quan-ly-van-tai/khach-hang',
  '/admin/thiet-lap-van-tai/quan-ly-xe',
  '/admin/thiet-lap-van-tai/loai-xe',
  '/admin/thiet-lap-van-tai/so-do-ghe',
  '/admin/dai-ly/thiet-lap',
  '/admin/dai-ly/thong-ke',
  '/admin/dai-ly/cong-no',
  '/admin/ke-toan/yeu-cau-chi',
  '/admin/ke-toan/doanh-thu',
  '/admin/ke-toan/chi-phi',
  '/admin/ke-toan/bao-cao',
  '/admin/ke-toan/so-nghiep-vu',
  '/admin/he-thong/nhat-ky',
];
const PASSWORD = process.env.WALK_PASSWORD ?? 'Test12345';
const ACTORS: { user: string; pass: string; admin: boolean }[] = [
  { user: 'admin', pass: process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345', admin: true },
  { user: 'test.call-center', pass: PASSWORD, admin: false },
  { user: 'test.ticket-office', pass: PASSWORD, admin: false },
  { user: 'test.shuttle-dispatch', pass: PASSWORD, admin: false },
  { user: 'test.accountant', pass: PASSWORD, admin: false },
  { user: 'test.hr', pass: PASSWORD, admin: false },
  { user: 'test.driver', pass: PASSWORD, admin: false },
  { user: 'test.cashier', pass: PASSWORD, admin: false },
];

async function walk(page: Page, admin: boolean) {
  const problems: string[] = [];
  let where = '';
  page.on('pageerror', (e) => problems.push(`[${where}] JS: ${e.message}`));
  page.on('console', (m) => {
    // Trình duyệt tự log "Failed to load resource" cho mọi 4xx / 5xx: lỗi API đã được kiểm riêng ở dưới nên bỏ qua dòng đó.
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`[${where}] console: ${m.text().slice(0, 200)}`);
  });
  page.on('response', (r) => {
    const u = new URL(r.url());
    if (!u.pathname.startsWith('/api/')) return;
    const s = r.status();
    if (s >= 500 || (s >= 400 && (admin || ![401, 403].includes(s)))) problems.push(`[${where}] API ${s} ${r.request().method()} ${u.pathname}`);
  });
  for (const route of ROUTES) {
    where = route;
    await page.goto(route);
    await waitApiQuiet(page); // không dùng networkidle: luồng SSE /api/events luôn mở
    // Trang phải vẽ ra nội dung (không trắng màn hình); không có quyền thì được chuyển sang trang 403 / đăng nhập.
    await expect
      .poll(async () => (await page.locator('body').innerText()).trim().length, { timeout: 5_000 })
      .toBeGreaterThan(0)
      .catch(() => undefined);
    const text = (await page.locator('body').innerText()).trim();
    if (!text) problems.push(`[${route}] trang trắng`);
    if (admin && /Có lỗi|Lỗi máy chủ|chưa sẵn sàng|không tải được/i.test(text))
      problems.push(`[${route}] thông báo lỗi trên trang: ${text.match(/(Có lỗi|Lỗi máy chủ|chưa sẵn sàng|không tải được)[^\n]{0,80}/i)?.[0]}`);
  }
  return problems;
}

/**
 * Tài khoản để duyệt: tài khoản `test.*` có sẵn thì dùng luôn; DB không có (đăng nhập bị từ chối) thì tạo người dùng tạm có ĐÚNG quyền của loại
 * nhân viên cùng vai trò (test.call-center → loại có code `call_center`) bằng createActor. Không có loại đó → null (bỏ qua, ghi lý do).
 */
async function credentials(a: (typeof ACTORS)[number]): Promise<{ user: string; pass: string } | null> {
  if (a.admin) return a;
  const ctx = await pwRequest.newContext({ baseURL: API + '/' });
  const exists = (await ctx.post('auth/login', { data: { username: a.user, password: a.pass } })).ok();
  await ctx.dispose();
  if (exists) return a;
  const code = a.user.replace(/^test\./, '').replace(/-/g, '_');
  const api = await adminApi();
  const types = (await (await api.get('admin/employee-types')).json()) as { code: string; permissions: string[] }[];
  await api.dispose();
  const type = types.find((t) => t.code === code);
  if (!type) return null;
  const acc = await createActor(code, type.permissions);
  return { user: acc.username, pass: acc.password };
}

for (const a of ACTORS) {
  test(`duyệt mọi trang: ${a.user}`, async ({ page }) => {
    test.setTimeout(240_000);
    const c = await credentials(a);
    test.skip(!c, `DB không có tài khoản ${a.user} và không có loại nhân viên cùng vai trò để tạo tài khoản tạm`);
    await login(page, c!.user, c!.pass);
    const problems = await walk(page, a.admin);
    expect(problems, problems.join('\n')).toEqual([]);
  });
}
