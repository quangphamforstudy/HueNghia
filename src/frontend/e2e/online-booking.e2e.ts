import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * Đặt vé online (Plan/ERD_ThanhToanOnline) — các phần KHÔNG phụ thuộc VNPAY: cài đặt trang khách (hạn giữ cố định, mốc đóng bán, chống lạm dụng),
 * chuyến đã đóng bán online trước giờ chạy, tag "Online" ở cột Người bán trang Lịch sử.
 */

/* ---------- Cài đặt trang khách ---------- */

const settings = (over: Record<string, unknown> = {}) => ({
  hotline: '1900 6067',
  email: 'hotro@huenghia.vn',
  company_name: 'Nhà xe Huệ Nghĩa',
  slogan: '',
  max_seats: 10,
  online_payment_enabled: true,
  online_booking_cutoff_minutes: 180,
  online_max_open_orders_per_ip: 3,
  online_max_orders_per_ip_per_hour: 10,
  online_captcha_enabled: true,
  online_hold_minutes: 15,
  online_min_hold_minutes: 5,
  ...over,
});
const SETTINGS_PAGE = '/admin/nhan-su/cai-dat-trang-khach';

test('cài đặt trang khách: hạn giữ chỗ hiện cố định 15 phút (không có ô nhập); sửa mốc đóng bán + captcha gửi đúng khóa, không gửi hạn giữ', async ({ page }) => {
  const api = await mockApi(page, { '/auth/session': rootSession(), '/admin/site-settings': settings() }, { onWrite: (w) => ({ status: 200, body: settings(w.body as object) }) });
  await gotoReady(page, SETTINGS_PAGE);
  await expect(page.getByText('15 phút', { exact: false }).first()).toBeVisible();
  await expect(page.getByLabel(/Giữ chỗ vé chưa thanh toán/)).toHaveCount(0);

  await page.getByLabel(/Đóng bán online trước giờ chạy/).fill('120');
  await page.getByLabel(/Bật captcha ẩn/).uncheck();
  await page.getByRole('button', { name: 'Lưu cài đặt' }).click();
  await expect.poll(() => api.writes.length).toBe(1);
  const put = api.writes[0];
  expect(put).toMatchObject({ method: 'PUT', path: '/admin/site-settings' });
  expect(put.body).toMatchObject({ online_booking_cutoff_minutes: 120, online_captcha_enabled: false, online_payment_enabled: true, online_max_open_orders_per_ip: 3, online_max_orders_per_ip_per_hour: 10 });
  expect(put.body).not.toHaveProperty('hold_hours');
  expect(put.body).not.toHaveProperty('online_hold_minutes');
});

test('cài đặt trang khách: số phút / ngưỡng IP sai thì báo lỗi và không gửi', async ({ page }) => {
  const api = await mockApi(page, { '/auth/session': rootSession(), '/admin/site-settings': settings() });
  await gotoReady(page, SETTINGS_PAGE);
  await page.getByLabel(/Đóng bán online trước giờ chạy/).fill('abc');
  await page.getByLabel(/Đơn chờ thanh toán tối đa mỗi IP/).fill('0');
  await page.getByRole('button', { name: 'Lưu cài đặt' }).click();
  await expect(page.getByText(/Số phút đóng bán trước giờ chạy là số nguyên từ 0 đến 1440/)).toBeVisible();
  await expect(page.getByText(/Số đơn chờ tối đa mỗi IP là số nguyên từ 1 đến 50/)).toBeVisible();
  expect(api.writes).toHaveLength(0);
});

/* ---------- Trang khách: đóng bán online trước giờ chạy ---------- */

const trip = (id: number, departTime: string) => ({
  id,
  depart_time: departTime,
  duration_min: 360,
  vehicle_type: 'Giường nằm 34',
  amenities: [],
  price: 250000,
  seats_empty: 20,
  seats_total: 34,
  from_station: '508 Kinh Dương Vương',
  to_station: 'Trạm Long Xuyên',
});
const customerData = (siteOver: Record<string, unknown> = {}) => ({
  '/public/site': { hotline: '1900 6067', email: '', company_name: 'Nhà xe Huệ Nghĩa', slogan: '', max_seats: 10, hold_minutes: 15, online_payment_enabled: true, booking_cutoff_minutes: 180, offices: [], ...siteOver },
  '/public/regions': [
    { id: 1, name: 'Sài Gòn' },
    { id: 2, name: 'An Giang' },
  ],
  '/public/route-stations': {
    pickups: [{ id: 1, name: '508 Kinh Dương Vương', address: 'Bình Tân', kind: 'main' }],
    dropoffs: [{ id: 4, name: 'Trạm Long Xuyên', address: 'Long Xuyên', kind: 'main' }],
  },
  // 08:00 hôm nay: 10:00 (còn 2 giờ) và 11:04 (3 giờ 4 phút) đã đóng; 11:05 (đúng 3 giờ 5 phút) và 14:00 còn đặt được.
  '/public/trips': [trip(1, '10:00:00'), trip(2, '11:04:00'), trip(3, '11:05:00'), trip(4, '14:00:00')],
  '/public/trips/3/seats': [{ code: 'A1', floor: 'down', taken: false, price: 250000 }],
});
const BOOKING_URL = '/khach/dat-ve?di=1&den=2&ngay=2026-12-10';

async function toTripStep(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Tìm chuyến xe' }).waitFor();
  // Radio bị lớp biểu tượng che (kiểu thẻ chọn): bấm vào nhãn như khách thật.
  await page.locator('label', { hasText: '508 Kinh Dương Vương' }).click();
  await page.getByRole('button', { name: 'Tìm chuyến xe' }).click();
}

test('trang khách: chuyến còn dưới 3 giờ 5 phút đã đóng bán online (không chọn chỗ được); từ đúng mốc đó trở lên vẫn đặt được', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T08:00:00'));
  await mockApi(page, customerData());
  await page.goto(BOOKING_URL);
  await toTripStep(page);

  const card = (time: string) => page.locator('li', { has: page.locator(`strong:text-is("${time}")`) });
  await expect(card('10:00')).toContainText('Đã đóng bán online');
  await expect(card('10:00').getByRole('button')).toBeDisabled();
  await expect(card('11:04').getByRole('button')).toBeDisabled();
  await expect(card('11:05').getByRole('button', { name: 'Chọn chỗ' })).toBeEnabled();
  await expect(card('14:00').getByRole('button', { name: 'Chọn chỗ' })).toBeEnabled();
  await expect(page.getByText(/Vé online đóng bán trước giờ chạy khoảng 3 giờ/)).toBeVisible();

  await card('11:05').getByRole('button', { name: 'Chọn chỗ' }).click();
  await expect(page.getByRole('button', { name: /^Ghế A1/ })).toBeVisible();
});

test('trang khách: mốc đóng bán lấy từ cài đặt (60 phút) và admin tắt đặt vé online thì mọi chuyến bị khóa kèm thông báo', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-10T08:00:00'));
  await mockApi(page, customerData({ booking_cutoff_minutes: 60 }));
  await page.goto(BOOKING_URL);
  await toTripStep(page);
  const card = (time: string) => page.locator('li', { has: page.locator(`strong:text-is("${time}")`) });
  await expect(card('10:00').getByRole('button', { name: 'Chọn chỗ' })).toBeEnabled(); // còn 2 giờ, cutoff 1 giờ
  await expect(card('08:55')).toHaveCount(0);

  const off = await page.context().newPage();
  await mockApi(off, customerData({ online_payment_enabled: false }));
  await off.clock.setFixedTime(new Date('2026-12-10T08:00:00'));
  await off.goto(BOOKING_URL);
  await toTripStep(off);
  await expect(off.getByText('Đặt vé online tạm ngưng', { exact: false })).toBeVisible();
  await expect(off.getByRole('button', { name: 'Chọn chỗ' })).toHaveCount(0);
  await expect(off.getByRole('button', { name: 'Đã đóng bán' }).first()).toBeDisabled();
});

/* ---------- Lịch sử: tag Online ở cột Người đặt và Người bán ---------- */

const historyRow = (id: number, name: string, over: Record<string, unknown>) => ({
  ticket_id: id,
  ticket_no: `SGCD-00${id}`,
  status: 'sold',
  trip_id: 1,
  trip_name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  route_label: 'Sài Gòn - Long Xuyên',
  depart_date: '2026-12-10',
  depart_time: '07:30:00',
  plate: '67B-012.34',
  vehicle_type_name: 'Giường nằm 34',
  driver_name: 'Lê Văn Cường',
  helper_name: null,
  customer_name: name,
  phone: '0912345678',
  phone_extra: [],
  guest_type: 'Khách trạm',
  first_stop: 'Bến xe Miền Đông',
  last_stop: 'Bến xe Long Xuyên',
  pickup_address: null,
  dropoff_address: null,
  note: null,
  zero_price_reason: null,
  seat_codes: ['A1'],
  seat_count: 1,
  sub_seat_count: 0,
  total_amount: 320000,
  booked_by_name: 'Nguyễn Thị Hoa',
  booked_by_code: 'NV00002',
  booked_station_name: 'Bến xe Miền Đông',
  sold_by_name: 'Nguyễn Thị Hoa',
  sold_by_code: 'NV00002',
  channel: 'counter',
  acted_at: '2026-12-09T10:00:00Z',
  ...over,
});

test('Lịch sử: vé online hiện tag "Online" ở cột Người đặt và (khi đã bán) cột Người bán; vé quầy vẫn hiện mã nhân viên; vé online chưa bán chỉ có Người đặt', async ({ page }) => {
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/booking/history': {
      items: [
        historyRow(1, 'Khách Online', { channel: 'online', sold_by_name: 'system_online', sold_by_code: null, booked_by_name: 'system_online', booked_by_code: null }),
        historyRow(2, 'Khách Quầy', {}),
        historyRow(3, 'Khách Chờ Trả', { channel: 'online', status: 'hold', sold_by_name: null, sold_by_code: null, booked_by_name: 'system_online', booked_by_code: null }),
      ],
      total: 3,
    },
    '/booking/history/cancellations': { items: [], total: 0 },
    '/booking/history/filters': { directions: [], routes: [], staff: [], stations: [] },
  });
  await gotoReady(page, '/dat-ve/lich-su');
  const online = page.locator('tr', { hasText: 'Khách Online' });
  await expect(online.getByText('Online', { exact: true })).toHaveCount(2); // Người đặt + Người bán
  await expect(online).not.toContainText('system_online');
  const counter = page.locator('tr', { hasText: 'Khách Quầy' });
  await expect(counter).toContainText('NV00002');
  await expect(counter.getByText('Online', { exact: true })).toHaveCount(0);
  const waiting = page.locator('tr', { hasText: 'Khách Chờ Trả' });
  await expect(waiting.getByText('Online', { exact: true })).toHaveCount(1); // chỉ Người đặt; Người bán là "—" vì chưa bán
  await expect(waiting).not.toContainText('system_online');
});
