import { expect, test } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { staffData } from './support/fixtures';

/**
 * R2 — thao tác nhanh không ghi đè thay đổi người khác vừa lưu: đọc lại bản ghi mới nhất rồi chỉ đổi đúng trường.
 * "Người khác sửa" = đổi dữ liệu của API giả sau khi trang đã tải (danh sách trên trang là bản cũ).
 */

type Rec = Record<string, unknown>;

test('đổi trạng thái nhân viên giữ SĐT người khác vừa sửa (không gửi lại hồ sơ cũ)', async ({ page }) => {
  const data = staffData();
  const api = await mockApi(page, data);
  await gotoReady(page, '/admin/nhan-su/nhan-vien');
  await expect(page.getByText('NV002')).toBeVisible();
  (data['/admin/employees'] as Rec[])[1].phone_number = '0999999999'; // người khác vừa sửa SĐT của NV002

  await rowMenu(page, 'NV002', 'Đổi trạng thái');
  await page.locator('#stStatus').selectOption('suspended');
  await page.locator('#stReason').fill('Nghỉ phép dài');
  await page.getByRole('dialog').getByRole('button', { name: 'Lưu trạng thái' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const patch = api.writes.find((w) => w.method === 'PATCH' && w.path === '/admin/employees/2');
  expect(patch?.body).toMatchObject({ phone_number: '0999999999', status_code: 'suspended', reason: 'Nghỉ phép dài' });
});

test('trạng thái vừa bị người khác đổi → báo, không ghi đè', async ({ page }) => {
  const data = staffData();
  const api = await mockApi(page, data);
  await gotoReady(page, '/admin/nhan-su/nhan-vien');
  await expect(page.getByText('NV002')).toBeVisible();
  (data['/admin/employees'] as Rec[])[1].status_code = 'suspended'; // người khác vừa cho tạm ngưng

  await rowMenu(page, 'NV002', 'Đổi trạng thái');
  await page.locator('#stStatus').selectOption('left');
  await page.locator('#stReason').fill('Thôi việc');
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('button', { name: 'Lưu trạng thái' }).click();
  await expect(dlg).toContainText('Trạng thái vừa được người khác thay đổi');
  expect(api.writes.filter((w) => w.method === 'PATCH')).toEqual([]);
});

test('ngừng dùng loại nhân viên giữ quyền người khác vừa thêm', async ({ page }) => {
  const data = staffData();
  const api = await mockApi(page, data);
  await gotoReady(page, '/admin/nhan-su/cau-hinh');
  // Ô trong bảng — sidebar admin gốc cũng có mục "Phòng vé" (getByText sẽ khớp cả hai).
  await expect(page.getByRole('cell', { name: 'Phòng vé' })).toBeVisible();
  (data['/admin/employee-types'] as Rec[])[1].permissions = ['sell_ticket']; // người khác vừa gán quyền cho loại Phòng vé

  await rowMenu(page, 'Phòng vé', 'Ngừng dùng');
  await expect.poll(() => api.writes.length).toBe(1);
  expect(api.writes[0]).toMatchObject({ method: 'PATCH', path: '/admin/employee-types/2', body: { is_active: false, permissions: ['sell_ticket'] } });
});
