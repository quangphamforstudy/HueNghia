import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { staffData } from './support/fixtures';

/** F2 — modal Nhân viên chỉ mở khi danh mục (loại NV, trạm, trạng thái) đã tải xong; không còn đường xoá bằng lái / sai trạm. */

const STAFF = '/admin/nhan-su/nhan-vien';

async function noDialog(page: Page, toast: string) {
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: toast })).toBeVisible();
}

test('loại NV đang tải → chặn Thêm/Sửa; tải xong thì mở được', async ({ page }) => {
  const api = await mockApi(page, staffData());
  api.setMode('/admin/employee-types', 'hold');
  await gotoReady(page, STAFF, { networkIdle: false });
  await page.getByRole('button', { name: 'Thêm nhân viên mới' }).click();
  await noDialog(page, 'Chưa tải xong loại nhân viên');
  await rowMenu(page, 'NV001', 'Sửa hồ sơ');
  await noDialog(page, 'Chưa tải xong loại nhân viên');
  api.setMode('/admin/employee-types', 'ok');
  await api.releaseReads();
  await rowMenu(page, 'NV001', 'Sửa hồ sơ');
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('loại NV lỗi → báo kèm Thử lại, chặn Sửa; thử lại xong thì lưu giữ nguyên bằng lái và tick sẵn trạm của khu vực', async ({ page }) => {
  const api = await mockApi(page, staffData());
  api.setMode('/admin/employee-types', 'fail');
  await gotoReady(page, STAFF);
  const notice = page.getByRole('alert').filter({ hasText: 'Không tải được danh sách loại nhân viên' });
  await expect(notice).toBeVisible();
  await rowMenu(page, 'NV001', 'Sửa hồ sơ');
  await noDialog(page, 'bấm Thử lại');
  api.setMode('/admin/employee-types', 'ok'); // backend hết lỗi
  await notice.getByRole('button', { name: 'Thử lại' }).click();
  await expect(notice).toHaveCount(0);

  await rowMenu(page, 'NV001', 'Sửa hồ sơ');
  const dlg = page.getByRole('dialog');
  await expect(page.locator('#emLicense')).toHaveValue('D');
  for (const name of ['Trạm A', 'Trạm B']) await expect(dlg.getByLabel(name, { exact: true })).toBeChecked();
  await dlg.getByRole('button', { name: 'Lưu thông tin' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const patch = api.writes.find((w) => w.method === 'PATCH' && w.path === '/admin/employees/1');
  expect(patch?.body).toMatchObject({ license: 'D', license_expiry: '2027-12-31' });
});

test('trạm đang tải → chặn Sửa hồ sơ', async ({ page }) => {
  const api = await mockApi(page, staffData());
  api.setMode('/stations', 'hold');
  await gotoReady(page, STAFF, { networkIdle: false });
  await rowMenu(page, 'NV001', 'Sửa hồ sơ');
  await noDialog(page, 'Chưa tải xong loại nhân viên và trạm');
});

test('danh mục trạng thái lỗi → chặn Đổi trạng thái', async ({ page }) => {
  const api = await mockApi(page, staffData());
  api.setMode('/admin/employment-statuses', 'fail');
  await gotoReady(page, STAFF);
  await rowMenu(page, 'NV001', 'Đổi trạng thái');
  await noDialog(page, 'Chưa tải xong danh mục trạng thái');
});
