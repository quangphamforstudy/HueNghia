import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, session } from './support/fixtures';

/** Admin > Phòng vé (lịch sử phơi xe, view_trip_history) và Admin > Khách hàng (view_customers): trang chỉ đọc, dữ liệu do backend tổng hợp. */

const OFFICE = '/admin/quan-ly-van-tai/phong-ve';
const CUSTOMERS = '/admin/quan-ly-van-tai/khach-hang';

const departure = {
  trip_id: 7,
  trip_label: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  route_label: 'Sài Gòn - An Giang',
  trip_date: '2026-10-30',
  departure_time: '07:30:00',
  plate: '67B-012.34',
  driver_name: 'Lê Văn Cường',
  helper_name: 'Lê Quang Minh',
  departed_at: '2026-10-30T00:20:00Z',
  departed_by_name: 'Nguyễn Thị Hoa',
  orig_ticket_count: 14,
  orig_passenger_count: 16,
  status: 'REOPEN_CLOSED',
  frozen_at: null,
};
const reopen = {
  reopen_event_id: 'r1',
  trip_id: 7,
  trip_label: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  seq: 1,
  status: 'CLOSED',
  reason: 'Khách đến muộn',
  opened_at: '2026-10-30T01:00:00Z',
  opened_by_name: 'Trần Diệu Lan',
  closed_at: '2026-10-30T01:10:00Z',
  closed_by_name: 'Trần Diệu Lan',
  tickets_added: 2,
  passengers_added: 2,
  amount_added: 540000,
};
const cancelled = {
  trip_id: 9,
  trip_label: '508 Kinh Dương Vương - Bến xe Cần Thơ',
  route_label: 'Sài Gòn - Cần Thơ',
  trip_date: '2026-10-29',
  departure_time: '06:00:00',
  cancel_reason: 'Không đủ khách',
  cancelled_at: '2026-10-28T10:00:00Z',
  cancelled_by_name: 'Quản trị viên',
};
const daily = {
  event_id: 'e1',
  occurred_at: '2026-10-30T00:20:00Z',
  trip_id: 7,
  trip_label: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  event: 'depart',
  detail: 'Giờ 07:30, xe 67B-012.34',
  user_name: 'Nguyễn Thị Hoa',
};

const officeData = (sess: unknown = rootSession()) => ({
  '/auth/session': sess,
  '/admin/trip-history/departures': { items: [departure], total: 1 },
  '/admin/trip-history/reopens': { items: [reopen], total: 1 },
  '/admin/trip-history/cancelled': { items: [cancelled], total: 1 },
  '/admin/trip-history/daily': [daily],
});

test('Phòng vé: 4 tab chỉ đọc, hiện đúng dữ liệu từng tab và gửi bộ lọc ngày', async ({ page }) => {
  await mockApi(page, officeData());
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/trip-history/departures') queries.push(u.searchParams);
  });
  await gotoReady(page, OFFICE);
  await expect(page.locator('tbody tr')).toContainText(['Bến xe Miền Đông - Bến xe Long Xuyên']);
  await expect(page.locator('tbody tr')).toContainText('Nguyễn Thị Hoa');
  await expect(page.locator('tbody tr')).toContainText('14 / 16');
  await expect(page.locator('tbody tr')).toContainText('Đã đóng Re-open');
  expect(queries[queries.length - 1].get('limit')).toBe('50');
  expect(queries[queries.length - 1].get('offset')).toBe('0');

  await page.getByLabel('Từ ngày (ngày chạy)').fill('01/10/2026');
  await expect.poll(() => queries[queries.length - 1].get('from')).toBe('2026-10-01');

  await page.getByRole('tab', { name: 'Lịch sử Re-open' }).click();
  await expect(page.locator('tbody tr')).toContainText(['Khách đến muộn']);
  await expect(page.locator('tbody tr')).toContainText('2 vé / 2 khách');

  await page.getByRole('tab', { name: 'Phơi đã hủy' }).click();
  await expect(page.locator('tbody tr')).toContainText(['Không đủ khách']);

  await page.getByRole('tab', { name: 'Phơi trong ngày' }).click();
  await expect(page.locator('tbody tr')).toContainText(['Giờ 07:30, xe 67B-012.34']);
  await expect(page.locator('tbody tr')).toContainText('Khởi hành');
  // trang chỉ đọc: không có nút Thêm / Sửa / Xóa nào
  await expect(page.getByRole('button', { name: /Thêm|Sửa|Xóa|Hủy phơi/ })).toHaveCount(0);
});

test('Phòng vé: cần khóa view_trip_history; người không có khóa → 403, có khóa → vào được và thấy mục menu', async ({ page }) => {
  await mockApi(page, officeData(session('khong-quyen', ['view_customers'])));
  await gotoReady(page, OFFICE);
  await expect(page.getByText('Không có quyền truy cập')).toBeVisible();

  const p2 = await page.context().newPage();
  await mockApi(p2, officeData(session('co-quyen', ['view_trip_history'])));
  await gotoReady(p2, OFFICE);
  await expect(p2.getByRole('tab', { name: 'Lịch sử khởi hành xe' })).toBeVisible();
  await expect(p2.getByRole('link', { name: 'Phòng vé' })).toBeVisible();
});

const customer = (i: number, trips: number) => ({
  customer_id: `c${i}`,
  customer_code: `KH000${i}`,
  full_name: `Khách ${i}`,
  phone: `09000000${i}`,
  trip_count: trips,
  first_stop: 'Bến xe Miền Đông',
  last_stop: 'Bến xe Long Xuyên',
  first_seen_at: '2026-09-01T00:00:00Z',
  last_seen_at: '2026-10-29T00:00:00Z',
});

const customerData = (sess: unknown = rootSession()) => ({
  '/auth/session': sess,
  '/admin/customers': { items: [customer(1, 6), customer(2, 5)], total: 2 },
  '/admin/customers/pickup-areas': {
    matched: [{ station_name: 'Bến xe Miền Đông', stop_name: 'Ngã tư Thủ Đức', pickups: 41 }],
    unmatched: [{ text: 'đối diện cây xăng', pickups: 9 }],
  },
});

test('Khách hàng: danh sách, khách thường xuyên (chỉ từ 6 chuyến: gửi sort=trips&min_trips=6, không cột phân loại) và khu vực rước khách', async ({ page }) => {
  await mockApi(page, customerData());
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/customers') queries.push(u.searchParams);
  });
  await gotoReady(page, CUSTOMERS);
  await expect(page.locator('tbody tr').first()).toContainText('KH0001');
  expect(queries[queries.length - 1].get('sort')).toBe('code');
  await page.getByPlaceholder('Mã KH, tên, số điện thoại...').fill('khách 1');
  await expect.poll(() => queries[queries.length - 1].get('q')).toBe('khách 1');

  await page.getByRole('tab', { name: 'Khách thường xuyên' }).click();
  await expect.poll(() => queries[queries.length - 1].get('sort')).toBe('trips');
  expect(queries[queries.length - 1].get('min_trips')).toBe('6');
  await expect(page.locator('tbody tr').filter({ hasText: 'KH0001' })).toContainText('6');
  await expect(page.getByRole('columnheader', { name: 'Phân loại' })).toHaveCount(0);
  await expect(page.getByText('Vãng lai', { exact: true })).toHaveCount(0); // không còn huy hiệu phân loại (chỉ ghi chú nói không liệt kê)
  await page.getByRole('tab', { name: 'Danh sách khách hàng' }).click();
  await expect.poll(() => queries[queries.length - 1].get('min_trips')).toBeNull();
  await page.getByRole('tab', { name: 'Khách thường xuyên' }).click();

  await page.getByRole('tab', { name: 'Khu vực hay rước khách' }).click();
  await expect(page.locator('tbody tr').filter({ hasText: 'Ngã tư Thủ Đức' })).toContainText('41');
  await expect(page.locator('tbody tr').filter({ hasText: 'đối diện cây xăng' })).toContainText('9');
});

test('Khách hàng: cần khóa view_customers', async ({ page }) => {
  await mockApi(page, customerData(session('khong-quyen', ['view_trip_history'])));
  await gotoReady(page, CUSTOMERS);
  await expect(page.getByText('Không có quyền truy cập')).toBeVisible();
});
