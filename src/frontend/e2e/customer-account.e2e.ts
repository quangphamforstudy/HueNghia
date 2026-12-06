import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * Tài khoản khách đặt vé online (BACKEND_TODO C35): đăng ký bằng SĐT + OTP qua Zalo, đăng nhập bằng mật khẩu, "Vé của tôi";
 * và tab Tài khoản khách ở Admin > Khách hàng (khóa / mở khóa cần lý do).
 */

const PROFILE = {
  customer_id: 7,
  customer_code: 'KH0007',
  phone: '0912345678',
  full_name: 'Nguyễn Văn A',
  email: '',
  phone_verified_at: '2026-12-04T05:00:00Z',
};
const SITE = {
  hotline: '1900 6067',
  email: '',
  company_name: 'Nhà xe Huệ Nghĩa',
  slogan: '',
  max_seats: 10,
  hold_minutes: 15,
  online_payment_enabled: true,
  booking_cutoff_minutes: 60,
  offices: [],
};

/** /customer/me trả 401 cho tới khi `login()` được gọi (mô phỏng cookie phiên khách); đăng ký trước mockApi sẽ bị mockApi ghi đè nên gọi SAU nó. */
async function customerSession(page: Page) {
  let me: unknown = null;
  await page.route('**/api/customer/me', (route) =>
    me
      ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) })
      : route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Bạn chưa đăng nhập.' } }),
        }),
  );
  return { login: () => void (me = PROFILE) };
}

test('đăng ký: gửi OTP qua Zalo rồi nhập mã → tạo tài khoản, đăng nhập luôn và vào Vé của tôi', async ({ page }) => {
  const api = await mockApi(
    page,
    { '/public/site': SITE, '/customer/orders': [] },
    {
      onWrite: (w) =>
        w.path === '/customer/auth/otp'
          ? { status: 200, body: { resend_after_sec: 60, expires_in_sec: 300 } }
          : w.path === '/customer/auth/register'
            ? { status: 200, body: PROFILE }
            : undefined,
    },
  );
  const session = await customerSession(page);
  await page.goto('/khach/dang-nhap?mode=register');
  await page.getByLabel('Họ và tên').fill('Nguyễn Văn A');
  await page.getByLabel('Số điện thoại (có Zalo)').fill('+84 912 345 678');
  await page.locator('input[autocomplete="new-password"]').nth(0).fill('matkhau123');
  await page.locator('input[autocomplete="new-password"]').nth(1).fill('matkhau123');
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Gửi mã xác thực qua Zalo' }).click();

  await expect(page.getByText(/đã gửi qua Zalo tới số/)).toBeVisible();
  expect(api.writes.find((w) => w.path === '/customer/auth/otp')?.body).toMatchObject({ phone: '0912345678', purpose: 'register' });
  await expect(page.getByRole('button', { name: /Gửi lại sau \d+s/ })).toBeDisabled();

  await page.getByLabel('Mã xác thực').fill('12 34 56');
  session.login(); // backend set cookie phiên khách khi đăng ký xong
  await page.getByRole('button', { name: 'Xác nhận và tạo tài khoản' }).click();
  await expect(page.getByRole('heading', { name: 'Vé của tôi' })).toBeVisible();
  await expect(page.getByText('Bạn chưa có đơn đặt vé nào.')).toBeVisible();
  expect(api.writes.find((w) => w.path === '/customer/auth/register')?.body).toMatchObject({
    phone: '0912345678',
    otp: '123456',
    full_name: 'Nguyễn Văn A',
    password: 'matkhau123',
    consent: true,
  });
});

test('đăng ký: form trống / mật khẩu yếu / chưa đồng ý thì báo lỗi từng ô và KHÔNG gửi OTP', async ({ page }) => {
  const api = await mockApi(page, { '/public/site': SITE });
  await customerSession(page);
  await page.goto('/khach/dang-nhap?mode=register');
  await page.getByRole('button', { name: 'Gửi mã xác thực qua Zalo' }).click();
  await expect(page.getByText('Vui lòng nhập họ và tên.')).toBeVisible();
  await expect(page.getByText('Vui lòng nhập số điện thoại.')).toBeVisible();
  await expect(page.getByText('Mật khẩu tối thiểu 8 ký tự.')).toBeVisible();
  await expect(page.getByText('Bạn cần đồng ý để nhà xe gửi vé và mã xác thực qua Zalo.')).toBeVisible();
  expect(api.writes).toHaveLength(0);
});

test('đăng nhập sai mật khẩu: hiện lỗi của máy chủ, ở lại trang; Quên mật khẩu mở form gửi OTP', async ({ page }) => {
  const api = await mockApi(
    page,
    { '/public/site': SITE },
    {
      onWrite: (w) =>
        w.path === '/customer/auth/login'
          ? { status: 401, body: { error: { code: 'INVALID_CREDENTIALS', message: 'Số điện thoại hoặc mật khẩu chưa đúng.' } } }
          : undefined,
    },
  );
  await customerSession(page);
  await page.goto('/khach/dang-nhap');
  await page.getByLabel('Số điện thoại').fill('0912345678');
  await page.getByLabel('Mật khẩu').fill('sai-mat-khau-1');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).last().click();
  await expect(page.getByRole('alert').filter({ hasText: 'Số điện thoại hoặc mật khẩu chưa đúng.' })).toBeVisible();
  expect(api.writes.find((w) => w.path === '/customer/auth/login')?.body).toEqual({ phone: '0912345678', password: 'sai-mat-khau-1' });
  await expect(page).toHaveURL(/\/khach\/dang-nhap/);

  await page.getByRole('button', { name: 'Quên mật khẩu?' }).click();
  await expect(page.getByText('Mã xác thực sẽ được gửi qua Zalo.')).toBeVisible();
});

test('Vé của tôi: chưa đăng nhập thì hiện khung đăng nhập tại chỗ; đã đăng nhập thấy đơn kèm trạng thái Zalo', async ({ page }) => {
  await mockApi(page, {
    '/public/site': SITE,
    '/customer/orders': [
      {
        order_code: 'ABCDEFGH2345',
        status: 'paid',
        total_amount_vnd: 500000,
        hold_expires_at: null,
        trip: { route_label: 'Sài Gòn – Long Xuyên', depart_date: '2026-12-10', depart_time: '07:30:00' },
        ticket_nos: ['HN100102'],
        seat_codes: ['A1', 'A2'],
        zalo_status: 'failed',
      },
    ],
  });
  const session = await customerSession(page);
  await page.goto('/khach/ve-cua-toi');
  await expect(page.getByText('Đăng nhập để xem vé')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Đăng ký' })).toBeVisible();

  session.login();
  await page.reload();
  const card = page.getByRole('article', { name: 'Đơn ABCDEFGH2345' });
  await expect(card).toContainText('Sài Gòn – Long Xuyên');
  await expect(card).toContainText('Đã thanh toán');
  await expect(card).toContainText('A1, A2');
  await expect(card).toContainText('Chưa gửi được vé qua Zalo');
  await expect(card.getByRole('button', { name: 'Gửi lại' })).toBeVisible();
});

const customer = (i: number, account?: Record<string, unknown>) => ({
  customer_id: `c${i}`,
  customer_code: `KH000${i}`,
  full_name: `Khách ${i}`,
  phone: `09000000${i}`,
  trip_count: 1,
  ...(account ? { account } : {}),
});

test('Admin > Khách hàng > Tài khoản khách: lọc theo tài khoản; khóa bắt buộc lý do; mở khóa và đổi SĐT gửi đúng', async ({ page }) => {
  const items = [
    customer(1, { status: 'active', registered_at: '2026-11-01T00:00:00Z', last_login_at: '2026-12-03T00:00:00Z' }),
    customer(2, { status: 'locked', registered_at: '2026-11-02T00:00:00Z', locked_reason: 'Giữ ghế rồi bỏ', locked_at: '2026-12-01T00:00:00Z' }),
  ];
  const api = await mockApi(page, { '/auth/session': rootSession(), '/admin/customers': { items, total: 2 } });
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/admin/customers') queries.push(u.searchParams);
  });
  await gotoReady(page, '/admin/quan-ly-van-tai/khach-hang');
  await page.getByRole('tab', { name: 'Tài khoản khách' }).click();
  await expect(page.locator('tbody tr').filter({ hasText: 'KH0001' })).toContainText('Đang hoạt động');
  await expect(page.locator('tbody tr').filter({ hasText: 'KH0002' })).toContainText('Đã khóa');
  await expect(page.locator('tbody tr').filter({ hasText: 'KH0002' })).toContainText('Giữ ghế rồi bỏ');
  expect(queries[queries.length - 1].get('account')).toBe('has');
  await page.getByLabel('Tài khoản').selectOption('locked');
  await expect.poll(() => queries[queries.length - 1].get('account')).toBe('locked');
  await page.getByLabel('Tài khoản').selectOption('has');

  await rowMenu(page, 'KH0001', 'Khóa tài khoản');
  await page.getByRole('button', { name: 'Khóa', exact: true }).click();
  await expect(page.getByText('Nhập lý do.')).toBeVisible();
  expect(api.writes).toHaveLength(0);
  await page.getByLabel(/Lý do khóa/).fill('Nghi giữ ghế bừa');
  await page.getByRole('button', { name: 'Khóa', exact: true }).click();
  await expect.poll(() => api.writes.find((w) => w.path === '/admin/customers/c1/account/lock')?.body).toEqual({ reason: 'Nghi giữ ghế bừa' });

  await rowMenu(page, 'KH0002', 'Mở khóa tài khoản');
  await page.getByRole('button', { name: 'Mở khóa', exact: true }).click();
  await expect.poll(() => api.writes.some((w) => w.path === '/admin/customers/c2/account/unlock')).toBe(true);

  await rowMenu(page, 'KH0001', 'Đổi số điện thoại');
  await page.getByLabel(/Số điện thoại mới/).fill('0988777666');
  await page.getByLabel(/^Lý do/).fill('Khách báo mất số');
  await page.getByRole('button', { name: 'Đổi số', exact: true }).click();
  await expect.poll(() => api.writes.find((w) => w.path === '/admin/customers/c1/phone')?.body).toEqual({ phone: '0988777666', reason: 'Khách báo mất số' });
});
