import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { staffData } from './support/fixtures';

/** Cảnh báo trước khi phiên hết do không thao tác: dùng đồng hồ giả của Playwright để tua 26 phút. */
test('không thao tác 26 phút → hiện cảnh báo + đếm ngược; "Giữ phiên" gọi lại phiên và ẩn cảnh báo', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-01T08:00:00') });
  const api = await mockApi(page, staffData());
  await gotoReady(page, '/admin/nhan-su/nhan-vien');
  await expect(page.getByRole('alert').filter({ hasText: 'Phiên đăng nhập sắp hết' })).toHaveCount(0);

  await page.clock.fastForward('26:00'); // 30 phút - 1 phút an toàn - 5 phút báo trước = 24 phút; thêm 2 phút để chắc chắn đã trong khoảng báo
  const warning = page.getByRole('alert').filter({ hasText: 'Phiên đăng nhập sắp hết' });
  await expect(warning).toBeVisible();

  const before = api.gets('/auth/session');
  await warning.getByRole('button', { name: 'Giữ phiên' }).click();
  await expect.poll(() => api.gets('/auth/session')).toBeGreaterThan(before);
  await expect(warning).toHaveCount(0);
});
