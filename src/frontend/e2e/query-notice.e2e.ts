import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { staffData } from './support/fixtures';

/** R3 — truy vấn phụ lỗi: báo kèm nút Thử lại, không âm thầm hiện giá trị mặc định sai. */

const notice = (page: Page, label: string) => page.getByRole('alert').filter({ hasText: `Không tải được ${label}` });

test.describe('trang Tài khoản', () => {
  const row = (page: Page, username: string) => page.locator('tr', { hasText: username });

  test('danh sách nhân viên lỗi → báo lỗi; ô nhân viên / trạm / trạng thái hiện "—" (không phải "Chưa gắn nhân viên", "Hoạt động"); Thử lại thì đúng', async ({
    page,
  }) => {
    const api = await mockApi(page, staffData());
    api.setMode('/admin/employees', 'fail');
    await gotoReady(page, '/admin/nhan-su/tai-khoan');
    await expect(notice(page, 'danh sách nhân viên')).toBeVisible();
    const tamngung = row(page, 'tamngung3');
    await expect(tamngung).not.toContainText('Chưa gắn nhân viên');
    await expect(tamngung).not.toContainText('Chưa gán trạm');
    await expect(tamngung).not.toContainText('Hoạt động'); // thực ra nhân viên đang tạm ngưng
    // Tài khoản admin gốc không phụ thuộc danh sách nhân viên.
    await expect(row(page, 'admin').first()).toContainText('Hoạt động');

    api.setMode('/admin/employees', 'ok');
    await notice(page, 'danh sách nhân viên').getByRole('button', { name: 'Thử lại' }).click();
    await expect(notice(page, 'danh sách nhân viên')).toHaveCount(0);
    await expect(tamngung).toContainText('NV003');
    await expect(tamngung).toContainText('Tạm khóa');
  });

  test('danh mục trạng thái lỗi → tài khoản khoá theo nhân viên không bị hiện nhầm "Hoạt động"', async ({ page }) => {
    const api = await mockApi(page, staffData());
    api.setMode('/admin/employment-statuses', 'fail');
    await gotoReady(page, '/admin/nhan-su/tai-khoan');
    await expect(notice(page, 'danh mục trạng thái')).toBeVisible();
    await expect(row(page, 'tamngung3')).not.toContainText('Hoạt động');
  });
});

test.describe('trang Quản lý nhân viên', () => {
  test('danh sách tài khoản lỗi → báo lỗi; modal không ghi nhầm "Chưa có tài khoản"', async ({ page }) => {
    const api = await mockApi(page, staffData());
    api.setMode('/admin/users', 'fail');
    await gotoReady(page, '/admin/nhan-su/nhan-vien');
    await expect(notice(page, 'danh sách tài khoản')).toBeVisible();
    await rowMenu(page, 'NV001', 'Sửa hồ sơ');
    const dlg = page.getByRole('dialog');
    await expect(dlg).toContainText('Chưa tải được danh sách tài khoản.');
    await expect(dlg).not.toContainText('Chưa có tài khoản');
  });

  test('không lỗi → không có thanh cảnh báo', async ({ page }) => {
    await mockApi(page, staffData());
    await gotoReady(page, '/admin/nhan-su/nhan-vien');
    await expect(page.getByText('NV001')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});
