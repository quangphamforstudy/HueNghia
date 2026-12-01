import { expect, test } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { rootSession, session } from './support/fixtures';

/**
 * Trang Giữ xe (Plan/ERD_GiuXe): Sổ giữ xe (nhận xe, danh sách, trả xe) và Thiết lập giá (bảng khoảng ngày + tính thử), khóa access_parking /
 * manage_parking_rates. Dữ liệu tĩnh theo hợp đồng ở entities/parking/api/parkingApi.ts; kiểm request ghi gửi đúng hình dạng.
 */

const PAGE = '/admin/giu-xe';
const DAY = 86_400_000;

const band = (order: number, from: number, through: number, rate: number, discount = 0) => ({
  band_order: order,
  from_day: from,
  through_day: through,
  daily_rate_vnd: rate,
  discount_vnd: discount,
});
const BANDS = [band(1, 1, 7, 20_000), band(2, 7, 30, 15_000, 30_000)];
const RATES = { updated_at: '2026-11-13T05:00:00.000Z', updated_by_name: 'Quản trị viên', bands: BANDS };

const ticket = (code: string, t: Record<string, unknown> = {}) => ({
  ticket_code: code,
  vehicle_type: 'Xe máy',
  license_plate: '59X1-123.45',
  customer_name: 'Nguyễn Văn An',
  phone: '0903111222',
  note: 'Dãy A',
  received_at_epoch_ms: Date.now() - 2 * DAY - 3_600_000,
  received_by_name: 'Quản trị viên',
  checkout_at_epoch_ms: null,
  returned_by_name: '',
  charged_days: null,
  subtotal_vnd: null,
  discount_vnd: null,
  total_vnd: null,
  bands: BANDS,
  ...t,
});
const PARKED = ticket('GX-0000AA01');
const RETURNED = ticket('GX-0000AA02', {
  license_plate: '51H-678.90',
  customer_name: 'Trần Thị Mai',
  phone: '0903333444',
  checkout_at_epoch_ms: Date.now() - DAY,
  returned_by_name: 'Quản trị viên',
  charged_days: 3,
  subtotal_vnd: 60_000,
  discount_vnd: 0,
  total_vnd: 60_000,
});
const LIST = { items: [PARKED, RETURNED], total: 2, parked_count: 1, returned_count: 1 };

test('danh sách có cột SĐT và Trả xe riêng, đếm đang giữ / đã trả, xe đang giữ ghi phí tạm tính', async ({ page }) => {
  await mockApi(page, { '/auth/session': rootSession(), '/admin/parking/rates': RATES, '/admin/parking/tickets': LIST });
  await gotoReady(page, PAGE);

  const heads = page.locator('thead th');
  await expect(heads.filter({ hasText: 'SĐT' })).toBeVisible();
  await expect(heads.filter({ hasText: 'Nhận xe' })).toBeVisible();
  await expect(heads.filter({ hasText: 'Trả xe' })).toBeVisible();
  await expect(page.getByText('1 đang giữ · 1 đã trả')).toBeVisible();

  const parked = page.locator('tr', { hasText: 'GX-0000AA01' });
  await expect(parked).toContainText('0903111222');
  await expect(parked).toContainText('Đang giữ');
  await expect(parked).toContainText('(tạm)');
  const returned = page.locator('tr', { hasText: 'GX-0000AA02' });
  await expect(returned).toContainText('Đã trả');
  await expect(returned).toContainText('60.000đ');
});

test('nhận xe: xe máy thiếu biển số bị chặn; đủ thông tin thì gửi đúng thân request', async ({ page }) => {
  const api = await mockApi(
    page,
    { '/auth/session': rootSession(), '/admin/parking/rates': RATES, '/admin/parking/tickets': LIST },
    { onWrite: (w) => (w.path === '/admin/parking/tickets' ? { status: 200, body: ticket('GX-0000AA03') } : undefined) },
  );
  await gotoReady(page, PAGE);

  await page.getByRole('button', { name: 'Ghi nhận xe' }).click();
  await expect(page.getByText('Vui lòng nhập biển số.')).toBeVisible();
  expect(api.writes).toEqual([]);

  await page.getByLabel('Biển số').fill('59x1-123.45');
  await page.getByLabel('Tên khách').fill('  Nguyễn Văn An ');
  await page.getByLabel('Số điện thoại').fill('0903111222');
  await page.getByLabel('Ghi chú / vị trí đỗ').fill('Dãy A');
  await page.getByRole('button', { name: 'Ghi nhận xe' }).click();
  await expect(page.getByText('Phiếu GX-0000AA03')).toBeVisible();
  expect(api.writes).toEqual([
    {
      method: 'POST',
      path: '/admin/parking/tickets',
      body: { vehicle_type: 'Xe máy', license_plate: '59X1-123.45', customer_name: 'Nguyễn Văn An', phone: '0903111222', note: 'Dãy A' },
    },
  ]);
});

test('chưa có bảng giá: không nhận xe được', async ({ page }) => {
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/admin/parking/rates': { updated_at: null, updated_by_name: '', bands: [] },
    '/admin/parking/tickets': { items: [], total: 0, parked_count: 0, returned_count: 0 },
  });
  await gotoReady(page, PAGE);
  await expect(page.getByRole('button', { name: 'Ghi nhận xe' })).toBeDisabled();
  await expect(page.getByText('Hãy thiết lập giá giữ xe')).toBeVisible();
});

test('trả xe: hộp thoại hiện số ngày và phí, xác nhận gửi expected_charged_days', async ({ page }) => {
  const api = await mockApi(
    page,
    { '/auth/session': rootSession(), '/admin/parking/rates': RATES, '/admin/parking/tickets': LIST },
    { onWrite: () => ({ status: 200, body: RETURNED }) },
  );
  await gotoReady(page, PAGE);

  // Chỉ phiếu đang giữ có "Trả xe"; phiếu đã trả chỉ có In biên lai.
  await page.locator('tr', { hasText: 'GX-0000AA02' }).locator('[aria-haspopup="menu"]').click();
  await expect(page.getByRole('menuitem', { name: 'Trả xe' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await rowMenu(page, 'GX-0000AA01', 'Trả xe');
  const dialog = page.getByRole('dialog', { name: 'Trả xe' });
  await expect(dialog).toContainText('Số ngày tính phí');
  await expect(dialog).toContainText('60.000đ'); // 3 ngày × 20.000đ
  await dialog.getByRole('button', { name: 'Xác nhận trả xe' }).click();
  await expect(page.getByText('Đã trả xe GX-0000AA02')).toBeVisible();
  expect(api.writes).toEqual([{ method: 'POST', path: '/admin/parking/tickets/GX-0000AA01/return', body: { expected_charged_days: 3 } }]);
});

test('thiết lập giá: khoảng sau không lớn hơn mốc bắt đầu bị chặn; sửa hợp lệ gửi PUT kèm expected_updated_at', async ({ page }) => {
  const api = await mockApi(page, { '/auth/session': rootSession(), '/admin/parking/rates': RATES, '/admin/parking/tickets': LIST });
  await gotoReady(page, PAGE);
  await page.getByRole('tab', { name: 'Thiết lập giá' }).click();

  const save = page.getByRole('button', { name: 'Lưu bảng giá' });
  await expect(save).toBeDisabled(); // chưa sửa gì
  await page.getByLabel('Khoảng 2: đến ngày').fill('7');
  await save.click();
  await expect(page.getByText(/Phải lớn hơn 7/)).toBeVisible();
  expect(api.writes).toEqual([]);

  await page.getByLabel('Khoảng 2: đến ngày').fill('60');
  await page.getByLabel('Khoảng 2: giá mỗi ngày').fill('14'); // theo nghìn: 14 = 14.000đ
  await save.click();
  await expect(page.getByText('Đã lưu bảng giá giữ xe.')).toBeVisible();
  expect(api.writes).toEqual([
    {
      method: 'PUT',
      path: '/admin/parking/rates',
      body: {
        bands: [
          { from_day: 1, through_day: 7, daily_rate_vnd: 20_000, discount_vnd: 0 },
          { from_day: 7, through_day: 60, daily_rate_vnd: 14_000, discount_vnd: 30_000 },
        ],
        expected_updated_at: RATES.updated_at,
      },
    },
  ]);
});

test('tính thử phí: chọn khoảng theo tổng số ngày, giá ngày áp toàn bộ, giảm trừ một lần', async ({ page }) => {
  await mockApi(page, { '/auth/session': rootSession(), '/admin/parking/rates': RATES, '/admin/parking/tickets': LIST });
  await gotoReady(page, PAGE);
  await page.getByRole('tab', { name: 'Thiết lập giá' }).click();

  await page.getByLabel('Số ngày gửi').fill('10');
  // 10 ngày thuộc khoảng 7–30: 10 × 15.000 = 150.000, giảm 30.000 → 120.000
  await expect(page.getByText('150.000đ')).toBeVisible(); // trước giảm
  await expect(page.getByText('120.000đ')).toBeVisible(); // phí giữ xe
  await expect(page.getByText('Giảm giá', { exact: true })).toBeVisible();
});

test('chỉ có manage_parking_rates: mở thẳng Thiết lập giá, không có tab Sổ giữ xe', async ({ page }) => {
  await mockApi(page, { '/auth/session': session('u-rates', ['manage_parking_rates']), '/admin/parking/rates': RATES });
  await gotoReady(page, PAGE);
  await expect(page.getByRole('tab', { name: 'Sổ giữ xe' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lưu bảng giá' })).toBeVisible();
  await expect(page.getByLabel('Khoảng 1: đến ngày')).toBeEnabled();
});

test('chỉ có access_parking: xem được bảng giá nhưng các ô bị khóa, không có nút lưu', async ({ page }) => {
  await mockApi(page, { '/auth/session': session('u-view', ['access_parking']), '/admin/parking/rates': RATES, '/admin/parking/tickets': LIST });
  await gotoReady(page, PAGE);
  await page.getByRole('tab', { name: 'Thiết lập giá' }).click();
  await expect(page.getByLabel('Khoảng 1: đến ngày')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Lưu bảng giá' })).toHaveCount(0);
});

test('không có quyền Giữ xe: trang 403, menu không có mục Giữ xe', async ({ page }) => {
  await mockApi(page, { '/auth/session': session('u-none', ['view_customers']) });
  await gotoReady(page, PAGE);
  await expect(page.getByText('Không có quyền truy cập')).toBeVisible();
  await expect(page.locator('nav[aria-label="Menu quản trị"]')).not.toContainText('Giữ xe');
});
