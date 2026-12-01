import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, stations } from './support/fixtures';

/** Thống kê nhân sự (ERD_NhanSu v3.2): người từng được gán làm tài xế / lơ xe nhưng không có chuyến trong khoảng lọc vẫn hiện với số 0. */

const row = (id: number, line: number, shuttle: number) => ({
  employee_id: id,
  employee_code: `NV0000${id}`,
  full_name: `Người ${id}`,
  phone_number: '0900000000',
  line_trips: line,
  shuttle_legs: shuttle,
});

test('tab Tài xế: người không có chuyến hiện số 0 (xếp cuối), Tổng cộng = 0; tab Phụ xe cũng vậy', async ({ page }) => {
  await mockApi(page, { '/auth/session': rootSession(), '/admin/hr-stats/trips': [row(1, 0, 0), row(2, 5, 2)] });
  await gotoReady(page, '/admin/nhan-su/thong-ke');
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Người 2');
  await expect(rows.nth(0).locator('td').last()).toHaveText('7');
  await expect(rows.nth(1)).toContainText('Người 1');
  await expect(rows.nth(1).locator('td')).toHaveText(['2', 'NV00001', 'Người 1', '0900000000', '0', '0', '0']);

  await page.getByRole('tab', { name: 'Chuyến phụ xe' }).click();
  await expect(page.locator('tbody tr').filter({ hasText: 'Người 1' }).locator('td').nth(4)).toHaveText('0');
});

test('lọc Khu vực và Trạm gửi region / station; Đặt lại xóa cả hai', async ({ page }) => {
  await mockApi(page, { '/auth/session': rootSession(), '/stations': stations(), '/admin/hr-stats/trips': [row(1, 3, 0)] });
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/hr-stats/trips') queries.push(u.searchParams);
  });
  await gotoReady(page, '/admin/nhan-su/thong-ke');
  await expect(page.getByText('Người 1')).toBeVisible();
  expect(queries[queries.length - 1].get('region')).toBeNull();

  await page.getByLabel('Khu vực').selectOption('HN');
  await expect.poll(() => queries[queries.length - 1].get('region')).toBe('HN');
  await page.getByLabel('Trạm xe').selectOption({ label: 'Trạm B' });
  await expect.poll(() => queries[queries.length - 1].get('station')).toBe('2');

  await page.getByRole('button', { name: 'Đặt lại' }).click();
  await expect.poll(() => queries[queries.length - 1].get('station')).toBeNull();
  expect(queries[queries.length - 1].get('region')).toBeNull();
});

test('tab Lịch sử kết ca: hiện kết ca của nhân viên, lọc loại nhân viên gửi type_code', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const closing = (id: number, name: string, type: string, diff: number) => ({
    shift_closing_id: id,
    user_id: `u-${id}`,
    user_name: name,
    employee_code: `NV0000${id}`,
    employee_type_name: type,
    station_id: 1,
    station_name: '508 Kinh Dương Vương',
    closed_on_behalf_by_name: null,
    period_from: null,
    closed_at: '2026-11-20T03:00:00.000Z',
    is_legacy: false,
    sold_ticket_count: 5,
    booked_ticket_count: 2,
    cash_amount: 1_000_000,
    transfer_amount: 500_000,
    expense_amount: 0,
    advance_given_amount: 0,
    advance_returned_amount: 0,
    payable_amount: 1_500_000,
    actual_cash: 1_000_000 + diff,
    actual_transfer: 500_000,
    diff_amount: diff,
    note: null,
  });
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/stations': stations(),
    '/admin/hr-stats/shift-closings': [
      closing(1, 'Lan Tổng Đài', 'Nhân viên tổng đài', 0),
      closing(2, 'Bảo Phòng Vé', 'Nhân viên phòng vé', -10_000),
      { ...closing(3, 'admin', '', 0), employee_type_name: null, employee_code: 'ADMIN' }, // admin gốc: không thuộc loại nhân viên nào
    ],
  });
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/hr-stats/shift-closings') queries.push(u.searchParams);
  });
  await gotoReady(page, '/admin/nhan-su/thong-ke');
  await page.getByRole('tab', { name: 'Lịch sử kết ca' }).click();
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Lan Tổng Đài');
  await expect(rows.nth(0)).toContainText('Khớp');
  await expect(rows.nth(1)).toContainText('-10.000');
  const scrolls = await page.locator('table').evaluate((t) => {
    for (let el: HTMLElement | null = t.parentElement; el; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') return true;
    return false;
  });
  expect(scrolls).toBe(false);
  await page.getByPlaceholder('Mã NV, tên nhân viên...').fill('bảo');
  await expect(rows).toHaveCount(1);
  expect(queries[queries.length - 1].get('type_code')).toBeNull();

  // Lọc "Admin": chỉ còn kết ca của admin gốc, không gửi type_code lên máy chủ.
  await page.getByRole('button', { name: 'Đặt lại' }).click();
  await page.getByLabel('Loại nhân viên').selectOption({ label: 'Admin' });
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0)).toContainText('admin');
  expect(queries[queries.length - 1].get('type_code')).toBeNull();
});
