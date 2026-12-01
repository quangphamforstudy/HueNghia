import { expect, test } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { staffData } from './support/fixtures';

/** R6 + P2 — toast có loại (thành công / cảnh báo / lỗi); kết quả xử lý lô hiện trong modal thay vì toast tự tắt. */

test('cảnh báo: icon cảnh báo (không phải ✓), có nút đóng', async ({ page }) => {
  const api = await mockApi(page, staffData());
  api.setMode('/admin/employee-types', 'hold');
  await gotoReady(page, '/admin/nhan-su/nhan-vien', { networkIdle: false });
  await page.getByRole('button', { name: 'Thêm nhân viên mới' }).click();
  const toast = page.getByRole('status').filter({ hasText: 'Chưa tải xong' });
  await expect(toast).toHaveAttribute('data-tone', 'warning');
  await toast.getByRole('button', { name: 'Đóng thông báo' }).click();
  await expect(toast).toHaveCount(0);
});

test('lỗi thao tác: toast loại lỗi, role="alert"', async ({ page }) => {
  await mockApi(page, staffData(), { onWrite: () => ({ status: 500, body: { error: { code: 'INTERNAL', message: 'Máy chủ bận.' } } }) });
  await gotoReady(page, '/admin/nhan-su/cau-hinh');
  await rowMenu(page, 'Phòng vé', 'Ngừng dùng');
  const toast = page.getByRole('alert').filter({ hasText: 'Máy chủ bận.' });
  await expect(toast).toHaveAttribute('data-tone', 'error');
});

test('thành công: toast loại thành công, tự tắt, không có nút đóng', async ({ page }) => {
  await mockApi(page, staffData());
  await gotoReady(page, '/admin/nhan-su/cau-hinh');
  await rowMenu(page, 'Phòng vé', 'Ngừng dùng');
  const toast = page.getByRole('status').filter({ hasText: 'Đã ngừng dùng loại nhân viên.' });
  await expect(toast).toHaveAttribute('data-tone', 'success');
  await expect(toast.getByRole('button')).toHaveCount(0);
  await expect(toast).toHaveCount(0, { timeout: 8000 });
});

test('khoá hàng loạt có tài khoản lỗi → modal liệt kê từng tài khoản kèm lý do; đóng thì tải lại danh sách', async ({ page }) => {
  const api = await mockApi(page, staffData(), {
    // A3: status-many trả kết quả từng tài khoản; u2 bị từ chối.
    onWrite: (w) =>
      w.path === '/admin/users/status-many'
        ? {
            status: 200,
            body: {
              results: (w.body as { ids: string[] }).ids.map((id) =>
                id === 'u2' ? { id, ok: false, error: { code: 'CONFLICT', message: 'Tài khoản đang được xử lý.' } } : { id, ok: true },
              ),
            },
          }
        : undefined,
  });
  await gotoReady(page, '/admin/nhan-su/tai-khoan');
  await page.getByLabel('Chọn tất cả trong trang').check();
  await page.getByRole('button', { name: 'Khóa các tài khoản đã chọn' }).click();
  await page.locator('#lkReason').fill('Kiểm thử');
  await page.getByRole('dialog').locator('button[type="submit"]').click();

  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('Đã khóa 1/2 tài khoản. Không khóa được 1 tài khoản:');
  await expect(dlg.getByRole('listitem')).toHaveText(['phongve2: Tài khoản đang được xử lý.']);
  await expect(dlg.locator('button[type="submit"]')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Đã khóa 1/2 tài khoản.' })).toBeVisible();

  const before = api.gets('/admin/users');
  await dlg.getByRole('button', { name: 'Đóng' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => api.gets('/admin/users')).toBeGreaterThan(before);
});
