import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, session, staffData } from './support/fixtures';

/** Nhật ký đăng nhập — ERD_NhatKyHoatDong v4.2: không còn duyệt đăng nhập; thiết bị khác bị từ chối khi tài khoản đang có phiên sống. */

const LOG = '/admin/he-thong/nhat-ky';

const activeSession = {
  session_id: 's-live',
  username: 'lan.td',
  full_name: 'Trần Diệu Lan',
  device_label: 'Chrome trên Windows',
  platform: 'web',
  ip: '10.0.0.1',
  created_at: '2026-10-26T08:00:00Z',
  revoked_at: null,
  revoke_reason: null,
  revoked_by_name: null,
  last_seen_at: '2026-10-26T08:55:00Z',
};

const device = {
  device_id: 'd1',
  username: 'lan.td',
  full_name: 'Trần Diệu Lan',
  label: 'Edge trên Windows',
  platform: 'web',
  first_ip: '10.0.0.2',
  last_ip: '10.0.0.2',
  first_seen_at: '2026-10-20T08:00:00Z',
  last_seen_at: '2026-10-26T08:00:00Z',
  status: 'active',
  blocked_by_name: null,
  blocked_at: null,
  block_note: null,
  shared_with: 0,
};

const logData = (sess: unknown) => ({
  '/auth/session': sess,
  '/admin/auth-log/sessions': { items: [activeSession], total: 1 },
  '/admin/auth-log/events': { items: [], total: 0 },
  '/admin/auth-log/devices': [device],
  '/admin/auth-log/locked-accounts': [],
});

test('tab theo khóa quyền: admin gốc có Đăng nhập, Sự kiện, Thiết bị; không còn Chờ duyệt / Lịch sử duyệt', async ({ page }) => {
  await mockApi(page, logData(rootSession()));
  await gotoReady(page, LOG);
  for (const name of ['Đăng nhập', 'Sự kiện', 'Thiết bị']) await expect(page.getByRole('tab', { name })).toBeVisible();
  for (const name of ['Chờ duyệt', 'Lịch sử duyệt']) await expect(page.getByRole('tab', { name })).toHaveCount(0);
});

test('chỉ view_activity_logs: không có tab Thiết bị; chỉ manage_devices: vào thẳng tab Thiết bị', async ({ page }) => {
  await mockApi(page, logData(session('giam-sat', ['view_activity_logs'])));
  await gotoReady(page, LOG);
  await expect(page.getByRole('tab', { name: 'Sự kiện' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Thiết bị' })).toHaveCount(0);

  const p2 = await page.context().newPage();
  await mockApi(p2, logData(session('chan-tb', ['manage_devices'])));
  await gotoReady(p2, LOG);
  await expect(p2.getByRole('tab', { name: 'Đăng nhập' })).toHaveCount(0);
  await expect(p2.getByRole('tab', { name: 'Thiết bị' })).toBeVisible();
  await expect(p2.getByText('Edge trên Windows')).toBeVisible();
});

test('tab Sự kiện: lọc "Lý do chặn" gửi reason=session_active_other_device', async ({ page }) => {
  await mockApi(page, logData(rootSession()));
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/auth-log/events') queries.push(u.searchParams);
  });
  await gotoReady(page, LOG);
  await page.getByRole('tab', { name: 'Sự kiện' }).click();
  await expect.poll(() => queries.length).toBeGreaterThan(0);
  expect(queries[queries.length - 1].get('reason')).toBeNull();

  await page.getByRole('combobox', { name: /Lý do chặn/ }).click();
  await page.getByRole('option', { name: 'Tài khoản đang có phiên sống ở thiết bị khác' }).click();
  await expect.poll(() => queries[queries.length - 1].get('reason')).toBe('session_active_other_device');
});

test('tab Đăng nhập: Thu hồi phiên đang hoạt động gửi đúng endpoint', async ({ page }) => {
  const api = await mockApi(page, logData(rootSession()));
  await gotoReady(page, LOG);
  await page.locator('tr', { hasText: 'lan.td' }).getByRole('button', { name: 'Thu hồi' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Thu hồi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(api.writes.map((w) => `${w.method} ${w.path}`)).toEqual(['POST /admin/auth-log/sessions/s-live/revoke']);
});

test('tab Thiết bị: chặn bắt buộc ghi chú, gửi { note }', async ({ page }) => {
  const api = await mockApi(page, logData(rootSession()));
  await gotoReady(page, LOG);
  await page.getByRole('tab', { name: 'Thiết bị' }).click();
  await page.locator('tr', { hasText: 'Edge trên Windows' }).locator('[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Chặn thiết bị' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.locator('button[type="submit"]').click(); // chưa nhập ghi chú
  await expect(dlg.getByText('Vui lòng nhập lý do.')).toBeVisible();
  expect(api.writes).toHaveLength(0);
  await page.locator('#reasonText').fill('Máy lạ');
  await dlg.locator('button[type="submit"]').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(api.writes).toEqual([{ method: 'POST', path: '/admin/auth-log/devices/d1/block', body: { note: 'Máy lạ' } }]);
});

test('trang Tài khoản: không còn cột "Phiên đang sống" và nút "Duyệt đăng nhập"', async ({ page }) => {
  await mockApi(page, staffData());
  await gotoReady(page, '/admin/nhan-su/tai-khoan');
  await expect(page.getByRole('button', { name: 'Thêm tài khoản mới' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Phiên đang sống' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Duyệt đăng nhập/ })).toHaveCount(0);
});

test('đăng nhập khi tài khoản đang có phiên ở thiết bị khác → báo chung chung, không lộ thông tin phiên kia', async ({ page }) => {
  await mockApi(
    page,
    {},
    {
      onWrite: (w) =>
        w.path === '/auth/login'
          ? { status: 409, body: { error: { code: 'SESSION_ACTIVE_OTHER_DEVICE', message: 'Tài khoản đang đăng nhập ở thiết bị khác.' } } }
          : undefined,
    },
  );
  await page.route(/\/api\/auth\/session$/, (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
  await page.goto('/login');
  await page.getByLabel('Tên đăng nhập').fill('lan.td');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('MatKhau@123');
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('đang đăng nhập ở thiết bị khác');
  await expect(alert).not.toContainText(/Chrome|Edge|10\.0\./);
  await expect(page).toHaveURL(/\/login/);
});
