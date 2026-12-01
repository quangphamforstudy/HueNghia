import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { staffData } from './support/fixtures';

/** R7, R8 — thông tin "rê chuột mới thấy" xem được bằng bàn phím; menu người dùng dùng được bằng bàn phím. */

test('R7: hạn bằng lái / lý do khoá hiện khi focus bằng bàn phím và có mô tả cho trình đọc màn hình', async ({ page }) => {
  const data = staffData();
  await mockApi(page, data);
  await gotoReady(page, '/admin/nhan-su/nhan-vien');
  const hint = page.locator('tr', { hasText: 'NV001' }).locator('[aria-describedby]');
  const tip = page.getByRole('tooltip', { name: /Hạn 31\/12\/2027/ });
  await expect(tip).toBeHidden();
  await hint.focus();
  await expect(tip).toBeVisible();
  await expect(hint).toHaveAccessibleDescription(/Hạn 31\/12\/2027/);

  await gotoReady(page, '/admin/nhan-su/tai-khoan');
  const locked = page.locator('tr', { hasText: 'dakhoa4' }).locator('[aria-describedby]');
  await locked.focus();
  await expect(page.getByRole('tooltip', { name: 'Đã khoá' })).toBeVisible();
});

test('R8: menu người dùng — mở thì focus vào mục đầu, Esc đóng và trả focus về nút, Tab ra ngoài thì đóng', async ({ page }) => {
  await mockApi(page, staffData());
  await gotoReady(page, '/admin/nhan-su/nhan-vien');
  const chip = page.getByRole('button', { name: /dev-admin/ });
  await chip.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Đăng xuất' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(chip).toBeFocused();

  await chip.click();
  await expect(menu).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
});
