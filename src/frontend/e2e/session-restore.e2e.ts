import { expect, test } from '@playwright/test';
import { mockApi } from './support/api';
import { staffData } from './support/fixtures';

/** R5 — khôi phục phiên lúc mở app: lỗi mạng / máy chủ khác với "chưa đăng nhập". */

test('máy chủ lỗi → báo kèm Thử lại (không đẩy về trang đăng nhập); máy chủ ổn lại thì vào app', async ({ page }) => {
  const api = await mockApi(page, staffData());
  api.setMode('/auth/session', 'fail');
  await page.goto('/admin/nhan-su/nhan-vien');
  const alert = page.getByRole('alert').filter({ hasText: 'Không kiểm tra được phiên đăng nhập' });
  await expect(alert).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/nhan-su\/nhan-vien$/);
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toHaveCount(0);

  api.setMode('/auth/session', 'ok');
  await alert.getByRole('button', { name: 'Thử lại' }).click();
  await expect(page.getByText('NV001')).toBeVisible();
});

test('401 (chưa đăng nhập / hết phiên) → vẫn về trang đăng nhập như cũ', async ({ page }) => {
  const data = staffData();
  delete data['/auth/session'];
  await mockApi(page, data);
  await page.route(/\/api\/auth\/session$/, (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
  await page.goto('/admin/nhan-su/nhan-vien');
  await expect(page).toHaveURL(/\/login\?returnTo=/);
});
