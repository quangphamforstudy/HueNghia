import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { permissionData, rootSession, session, staffData } from './support/fixtures';

const ACCOUNTS = '/admin/nhan-su/tai-khoan';
/** Ô Thao tác của dòng tài khoản (cột kế cuối — cột cuối là ô tick). */
const actions = (page: Page, username: string) => page.locator('tr', { hasText: username }).locator('td').nth(-2);

test('F4 — "Chọn tất cả" bỏ qua tài khoản khoá theo nhân viên; khoá lô chỉ gửi tài khoản khoá được', async ({ page }) => {
  const api = await mockApi(page, staffData());
  await gotoReady(page, ACCOUNTS);
  await expect(page.getByLabel('Chọn tamngung3')).toBeDisabled();
  await page.getByLabel('Chọn tất cả trong trang').check();
  await expect(page.getByText('Đã chọn 2 tài khoản')).toBeVisible();
  await page.getByRole('button', { name: 'Khóa các tài khoản đã chọn' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('2 tài khoản');
  await page.locator('#lkReason').fill('Kiểm thử');
  await dlg.locator('button[type="submit"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // A3: một request status-many cho cả lô.
  expect(api.writes.filter((w) => w.method === 'POST')).toEqual([
    { method: 'POST', path: '/admin/users/status-many', body: { ids: expect.arrayContaining(['u1', 'u2']), is_active: false, reason: 'Kiểm thử' } },
  ]);
  expect((api.writes[0].body as { ids: string[] }).ids).toHaveLength(2);
});

test.describe('nhóm được bảo vệ (ERD quy tắc b, c, p)', () => {
  test('HR: tài khoản admin gốc, nhóm nhân sự và của chính mình không có thao tác; không tạo tài khoản cho nhóm nhân sự', async ({ page }) => {
    await mockApi(page, permissionData(session('user-a', ['manage_hr', 'manage_accounts'])));
    await gotoReady(page, ACCOUNTS);
    await expect(actions(page, 'admin')).toContainText('Chỉ admin gốc');
    await expect(actions(page, 'truongns')).toContainText('Tài khoản của bạn');
    await expect(actions(page, 'pv1').locator('[aria-haspopup="menu"]')).toHaveCount(1);
    await expect(page.getByLabel('Chọn truongns')).toBeDisabled();
    await page.getByLabel('Chọn tất cả trong trang').check();
    await expect(page.getByText('Đã chọn 1 tài khoản')).toBeVisible();

    await page.getByRole('button', { name: 'Thêm tài khoản mới' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const options = page.locator('#acEmployee option');
    await expect(options.first()).not.toHaveText(/Đang tải/); // mở form thì tải lại danh sách nhân viên
    const texts = await options.allInnerTexts();
    expect(texts.some((t) => t.includes('Bán In Hai'))).toBe(true);
    expect(texts.some((t) => t.includes('Nhân Sự Hai'))).toBe(false);
  });

  test('admin gốc: thao tác được với tài khoản nhóm nhân sự, tạo được tài khoản cho nhóm nhân sự', async ({ page }) => {
    await mockApi(page, permissionData(rootSession()));
    await gotoReady(page, ACCOUNTS);
    for (const name of ['truongns', 'pv1']) await expect(actions(page, name).locator('[aria-haspopup="menu"]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Thêm tài khoản mới' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    const options = page.locator('#acEmployee option');
    await expect(options.first()).not.toHaveText(/Đang tải/);
    expect((await options.allInnerTexts()).some((t) => t.includes('Nhân Sự Hai'))).toBe(true);
  });
});

test('khóa nhập sai (ERD_NhanSu v3.2): hiện "Tạm khóa", có Mở khóa nhập sai; bấm gửi đúng endpoint và không có ở dòng của chính mình', async ({ page }) => {
  const data = staffData();
  data['/admin/users'] = (data['/admin/users'] as Array<Record<string, unknown>>).map((u) =>
    u.user_id === 'u2' || u.user_id === 'dev-admin' ? { ...u, failed_login_locked: true } : u,
  );
  const api = await mockApi(page, data);
  await gotoReady(page, ACCOUNTS);
  const row = page.locator('tr', { hasText: 'phongve2' });
  await expect(row).toContainText('Tạm khóa');
  await row.locator('[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Mở khóa nhập sai' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mở khóa' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(api.writes.map((w) => `${w.method} ${w.path}`)).toEqual(['POST /admin/auth-log/locked-accounts/u2/unlock']);
  // dòng của chính mình (admin gốc đang đăng nhập): không có thao tác
  await expect(actions(page, 'admin').locator('[aria-haspopup="menu"]')).toHaveCount(0);
});
