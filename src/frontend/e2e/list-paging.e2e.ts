import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { account, employee, rootSession, staffData } from './support/fixtures';

/** Phân trang phía frontend ở các trang danh sách (TableFooter, 15 dòng/trang mặc định). */

/** 20 nhân viên phòng vé NV101..NV120, mỗi người một tài khoản pv101..pv120. */
function manyStaff() {
  const d = staffData();
  const emps = Array.from({ length: 20 }, (_, i) => employee(101 + i, `Nhân Viên ${101 + i}`, 2));
  d['/admin/employees'] = emps;
  d['/admin/users'] = [account('dev-admin', null, 'admin'), ...emps.map((e) => account(`u${e.id}`, e.id, `pv${e.id}`))];
  return d;
}

test('Quản lý nhân viên: 15 dòng/trang, STT liên tục, đổi bộ lọc thì về trang 1', async ({ page }) => {
  await mockApi(page, manyStaff());
  await gotoReady(page, '/admin/nhan-su/nhan-vien');
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(15);
  await expect(page.getByText('Hiển thị 1 đến 15 của 20 mục')).toBeVisible();

  await page.getByRole('navigation', { name: 'Phân trang' }).getByRole('button', { name: '2', exact: true }).click();
  await expect(rows).toHaveCount(5);
  await expect(rows.first().locator('td').first()).toHaveText('16');
  await expect(rows.first()).toContainText('NV116');

  await page.getByLabel('Tìm kiếm nhân viên').fill('Nhân Viên 1');
  await expect(page.getByText('Hiển thị 1 đến 15 của 20 mục')).toBeVisible(); // về trang 1
  await page.getByLabel('Tìm kiếm nhân viên').fill('NV105');
  await expect(rows).toHaveCount(1);
  await expect(page.getByText('Hiển thị 1 đến 1 của 1 mục')).toBeVisible();
});

test('Tài khoản: "chọn tất cả trong trang" từng trang, lựa chọn giữ qua các trang; khoá lô gửi đủ', async ({ page }) => {
  const api = await mockApi(page, manyStaff());
  await gotoReady(page, '/admin/nhan-su/tai-khoan');
  const nav = page.getByRole('navigation', { name: 'Phân trang' });
  // 21 tài khoản: trang 1 có dòng admin (chính mình — không chọn được) → chọn trong trang được 14.
  await page.getByLabel('Chọn tất cả trong trang').check();
  await expect(page.getByText('Đã chọn 14 tài khoản')).toBeVisible();

  await nav.getByRole('button', { name: '2', exact: true }).click();
  await expect(page.getByLabel('Chọn tất cả trong trang')).not.toBeChecked();
  await page.getByLabel('Chọn tất cả trong trang').check();
  await expect(page.getByText('Đã chọn 20 tài khoản')).toBeVisible();
  await page.getByLabel('Chọn tất cả trong trang').uncheck();
  await expect(page.getByText('Đã chọn 14 tài khoản')).toBeVisible(); // chỉ bỏ các dòng của trang 2
  await page.getByLabel('Chọn tất cả trong trang').check();

  await nav.getByRole('button', { name: '1', exact: true }).click();
  await expect(page.getByLabel('Chọn tất cả trong trang')).toBeChecked(); // trang 1 vẫn đang chọn
  await page.getByRole('button', { name: 'Khóa các tài khoản đã chọn' }).click();
  await page.locator('#lkReason').fill('Kiểm thử');
  await page.getByRole('dialog').locator('button[type="submit"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // A3: một request status-many mang đủ 20 tài khoản.
  const posts = api.writes.filter((w) => w.path === '/admin/users/status-many');
  expect(posts).toHaveLength(1);
  expect((posts[0].body as { ids: string[] }).ids).toHaveLength(20);
});

test('Sơ đồ ghế: thẻ phân trang 12 thẻ/trang', async ({ page }) => {
  const seats = [{ seat_code: 'A01', floor: 1, sort_order: 1, label: null, is_hidden: false }];
  const layout = (id: number) => ({
    id,
    name: `Sơ đồ ${id}`,
    description: null,
    is_double_deck: false,
    cols_per_row: 2,
    driver_seat_label: null,
    is_active: true,
    deleted_at: null,
    seats,
  });
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/admin/seat-layouts': Array.from({ length: 14 }, (_, i) => layout(i + 1)),
    '/admin/vehicle-types': [],
    '/admin/vehicles': [],
  });
  await gotoReady(page, '/admin/thiet-lap-van-tai/so-do-ghe');
  await expect(page.locator('article')).toHaveCount(12);
  await expect(page.getByText('Hiển thị 1 đến 12 của 14 mục')).toBeVisible();
  await page.getByRole('navigation', { name: 'Phân trang' }).getByRole('button', { name: '2', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(2);
});

test('Loại xe: chọn trong trang từng trang, giữ lựa chọn qua các trang', async ({ page }) => {
  const vt = (id: number) => ({
    id,
    name: `Loại ${String(id).padStart(2, '0')}`,
    description: null,
    scope: 'line',
    is_passenger: true,
    is_cargo: false,
    seat_count: 16,
    default_layout_id: null,
    is_active: true,
    deleted_at: null,
  });
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/admin/vehicle-types': Array.from({ length: 20 }, (_, i) => vt(i + 1)),
    '/admin/seat-layouts': [],
    '/admin/vehicles': [],
  });
  await gotoReady(page, '/admin/thiet-lap-van-tai/loai-xe');
  await expect(page.locator('tbody tr')).toHaveCount(15);
  await page.getByLabel('Chọn tất cả trong trang').check();
  await expect(page.getByText('Đã chọn 15 loại xe')).toBeVisible();
  await page.getByRole('navigation', { name: 'Phân trang' }).getByRole('button', { name: '2', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(5);
  await page.getByLabel('Chọn tất cả trong trang').check();
  await expect(page.getByText('Đã chọn 20 loại xe')).toBeVisible();
});

test('Cấu hình nhân sự và Thống kê nhân sự có thanh phân trang', async ({ page }) => {
  const d = staffData();
  d['/admin/employee-types'] = Array.from({ length: 18 }, (_, i) => ({
    id: i + 1,
    code: `L${i + 1}`,
    name: `Loại NV ${i + 1}`,
    requires_license: false,
    is_active: true,
    note: null,
    created_at: null,
    permissions: [],
    grantable_permissions: [],
    employee_count: 0,
  }));
  d['/admin/hr-stats/trips'] = Array.from({ length: 17 }, (_, i) => ({
    employee_id: i + 1,
    employee_code: `NV${i + 1}`,
    full_name: `Tài xế ${i + 1}`,
    phone_number: null,
    line_trips: i,
    shuttle_legs: 0,
  }));
  await mockApi(page, d);
  await gotoReady(page, '/admin/nhan-su/cau-hinh');
  await expect(page.getByText('Hiển thị 1 đến 15 của 18 mục')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(15);
  await gotoReady(page, '/admin/nhan-su/thong-ke');
  await page.getByRole('tab', { name: /tài xế/i }).click();
  await expect(page.getByText('Hiển thị 1 đến 15 của 17 mục')).toBeVisible();
});
