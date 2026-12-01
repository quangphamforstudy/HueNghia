import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/** Thanh phân trang dùng chung (TableFooter) ở tab Đăng nhập của trang Nhật ký — backend phân trang bằng limit / offset. */

const session = (id: number) => ({
  session_id: `s${id}`,
  username: 'lan.td',
  full_name: 'Trần Diệu Lan',
  device_label: 'Chrome trên Windows',
  platform: 'web',
  ip: '10.0.0.1',
  created_at: '2026-10-26T08:00:00Z',
  revoked_at: '2026-10-26T09:00:00Z',
  revoke_reason: 'logout',
  revoked_by_name: null,
  last_seen_at: '2026-10-26T08:55:00Z',
});

test('Nhật ký: hiện khoảng bản ghi; chuyển trang gửi offset; đổi số dòng gửi limit và về trang 1', async ({ page }) => {
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/admin/auth-log/sessions': { items: Array.from({ length: 50 }, (_, i) => session(i + 1)), total: 120 },
  });
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/auth-log/sessions') queries.push(u.searchParams);
  });
  const lastQuery = () => queries[queries.length - 1];
  await gotoReady(page, '/admin/he-thong/nhat-ky');

  await expect(page.getByText('Hiển thị 1 đến 50 của 120 mục')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Trước' })).toBeDisabled();
  await expect(page.getByRole('combobox', { name: 'Số dòng mỗi trang' })).toHaveValue('50');

  await page.getByRole('navigation', { name: 'Phân trang' }).getByRole('button', { name: '2', exact: true }).click();
  await expect(page.getByText('Hiển thị 51 đến 100 của 120 mục')).toBeVisible();
  await expect.poll(() => lastQuery()?.get('offset')).toBe('50');
  expect(lastQuery()?.get('limit')).toBe('50');

  await page.getByRole('combobox', { name: 'Số dòng mỗi trang' }).selectOption('100');
  await expect(page.getByText('Hiển thị 1 đến 100 của 120 mục')).toBeVisible();
  await expect.poll(() => lastQuery()?.get('limit')).toBe('100');
  expect(lastQuery()?.get('offset')).toBe('0');
});
