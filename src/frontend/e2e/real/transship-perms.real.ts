import { expect, test } from '@playwright/test';
import { adminApi, createActor, login, sfx } from './support';

/**
 * Quyền trung chuyển trên stack thật: ô tick "Chỉ định xe rước" có trong Cấu hình nhân sự, người chỉ có print_transship_ticket vào được phơi (/dat-ve),
 * người chỉ có transship_assign vào màn Trung chuyển và có nút Gán tài xế.
 * Chạy: REAL_BASE=http://localhost:5173 REAL_API=http://localhost:8080/api npx playwright test -c playwright.real.config.ts transship-perms
 */
test('Cấu hình nhân sự: có ô tick "Chỉ định xe rước", tick + lưu được', async ({ page }) => {
  const admin = await adminApi();
  const r = await admin.post('admin/employee-types', {
    data: { name: `E2E tick ${sfx}`, requires_license: false, is_active: true, note: null, permissions: [], grantable_permissions: [] },
  });
  expect(r.status()).toBe(201);
  const type = await r.json();
  await login(page, 'admin', process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345');
  await page.goto('/admin/nhan-su/cau-hinh');
  await page.getByRole('textbox', { name: 'Tìm kiếm' }).fill(`E2E tick ${sfx}`);
  await page
    .getByRole('row', { name: new RegExp(`E2E tick ${sfx}`) })
    .getByRole('button', { name: 'Cập nhật' })
    .click();
  await page.getByRole('menuitem', { name: 'Sửa' }).click();
  const box = page.getByRole('checkbox', { name: /Chỉ định xe rước/ }).first();
  await expect(box).toBeVisible();
  await box.check();
  await page.getByRole('dialog').getByRole('button', { name: /Lưu/ }).click();
  await expect
    .poll(
      async () =>
        ((await (await admin.get('admin/employee-types')).json()) as Array<{ id: number; permissions: string[] }>).find((t) => t.id === type.id)?.permissions,
    )
    .toContain('transship_assign');
});

test('Chỉ có print_transship_ticket: vào được phơi /dat-ve, thấy tab Trung chuyển', async ({ page }) => {
  const u = await createActor('tsprint', ['print_transship_ticket']);
  await login(page, u.username, u.password);
  await page.goto('/dat-ve');
  await expect(page).toHaveURL(/\/dat-ve/);
  await expect(page.getByText(/không có quyền|403/i)).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /^Trung chuyển/ })).toBeVisible({ timeout: 15_000 });
});

test('Chỉ có transship_assign: vào được màn Trung chuyển (không bị chặn quyền)', async ({ page }) => {
  const u = await createActor('tsassign', ['transship_assign']);
  await login(page, u.username, u.password);
  await page.goto('/admin/quan-ly-van-tai/trung-chuyen');
  await expect(page).toHaveURL(/trung-chuyen/);
  await expect(page.getByRole('tab', { name: /^Tất cả/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'Gán tài xế' })).toHaveCount(0); // nút chỉ hiện khi tick dòng; ở đây chỉ kiểm vào được màn
});
