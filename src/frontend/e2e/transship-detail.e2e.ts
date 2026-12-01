import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, session } from './support/fixtures';

/**
 * Trang Trung chuyển — nút "Chi tiết" của khách Rước liền: mở lại form "Rước liền" điền sẵn thông tin.
 * Khách CÒN CHỜ + có transship_pickup → sửa được (PATCH /transship/pickups/:id, SĐT chính khóa, SĐT phụ cũ chỉ xem, chỉ thêm số mới).
 * Khách đã chỉ định xe → chỉ xem thông tin vé (sửa ở màn Đặt vé). Không có transship_pickup → chỉ xem.
 */

const leg = { status: 'waiting' };
const base = {
  ticket_status: null,
  guest_type: 'Trung chuyển',
  seat_codes: [],
  trip_id: null,
  trip_name: null,
  depart_date: null,
  depart_time: null,
  from_place: 'Bến xe Miền Đông',
  to_place: 'Bến xe Châu Đốc',
  from_station_id: 1,
  to_station_id: 2,
  dropoff_address: null,
  unit_price: 0,
  is_double_seat: false,
  created_at: '2026-11-15T01:00:00Z',
  sold_at: null,
  dropoff_day: '',
  pickup: leg,
  dropoff: leg,
};
const waiting = {
  ...base,
  key: 'P:5',
  ticket_id: null,
  ticket_no: null,
  pickup_request_id: 5,
  customer_name: 'Trần Văn Rước',
  phone: '0977000111',
  phone_extra: ['0911222333'],
  guest_count: 2,
  pickup_address: '12 Lê Lợi',
  note: 'gọi trước',
  pickup_day: '2026-11-15',
};
const assigned = {
  ...base,
  key: 'T:9',
  ticket_id: 9,
  ticket_no: 'SGCD-009',
  ticket_status: 'sold',
  pickup_request_id: 6,
  customer_name: 'Lê Thị Chỉ Định',
  phone: '0988000222',
  phone_extra: [],
  guest_count: 1,
  seat_codes: ['A3'],
  trip_id: 1,
  trip_name: 'Bến xe Miền Đông - Bến xe Châu Đốc',
  depart_date: '2026-11-15',
  depart_time: '07:30:00',
  pickup_address: '5 Hai Bà Trưng',
  note: null,
  unit_price: 250000,
  sold_at: '2026-11-15T02:00:00Z',
  pickup_day: '2026-11-15',
};
const data = (sess: unknown = rootSession()) => ({
  '/auth/session': sess,
  '/transship/rows': [waiting, assigned],
  '/transship/print-banner': null,
  '/transship/notices': [],
  '/transship/options': {
    drivers: [],
    vehicles: [],
    stations: [
      { id: 1, name: 'Bến xe Miền Đông' },
      { id: 2, name: 'Bến xe Châu Đốc' },
      { id: 3, name: 'Bến xe Long Xuyên' },
    ],
    driver_vehicles: [],
  },
  '/booking/stop-stations': [],
});

// Trang mở lên lọc ngày hôm nay → cố định "hôm nay" = ngày của dữ liệu mẫu.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-15T06:00:00'));
});

test('khách Rước liền đang chờ: Chi tiết điền sẵn form, sửa rồi lưu gửi PATCH (SĐT chính khóa, SĐT phụ cũ giữ nguyên)', async ({ page }) => {
  const api = await mockApi(page, data());
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');

  // Vé Trung chuyển thường không có nút; cả hai dòng Rước liền đều có.
  await expect(page.getByRole('button', { name: /^Chi tiết khách rước liền/ })).toHaveCount(2);
  await page.getByRole('button', { name: 'Chi tiết khách rước liền Trần Văn Rước' }).click();

  const dlg = page.getByRole('dialog', { name: 'Chi tiết khách rước liền' });
  await expect(dlg.getByText('Xem và sửa thông tin khách rước liền đang chờ')).toBeVisible();
  await expect(dlg.getByLabel('Họ và tên')).toHaveValue('Trần Văn Rước');
  await expect(dlg.getByLabel('Số điện thoại', { exact: false }).first()).toHaveAttribute('readonly', '');
  await expect(dlg.getByLabel('Số điện thoại phụ đã lưu 1')).toHaveValue('0911222333');
  await expect(dlg.getByLabel('Số lượng vé')).toHaveValue('2');
  await expect(dlg.getByLabel('Trung chuyển đi')).toHaveValue('12 Lê Lợi');
  await expect(dlg.getByLabel('Ghi chú')).toHaveValue('gọi trước');
  await expect(dlg).toContainText('Chờ chỉ định xe');
  await expect(dlg).toContainText('15/11/2026');

  await dlg.getByLabel('Họ và tên').fill('Trần Văn Rước Mới');
  await dlg.getByLabel('Số lượng vé').fill('3');
  await dlg.getByRole('button', { name: 'Thêm số điện thoại khác' }).click();
  await dlg.getByLabel('Số điện thoại phụ 1').fill('0933444555');
  await dlg.getByRole('button', { name: 'Lưu thay đổi' }).click();

  await expect(dlg).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Đã cập nhật khách rước liền: Trần Văn Rước Mới' })).toBeVisible();
  const w = api.writes.find((x) => x.method === 'PATCH' && x.path === '/transship/pickups/5');
  expect(w?.body).toEqual({
    customer_name: 'Trần Văn Rước Mới',
    phone_extra: ['0911222333', '0933444555'],
    ticket_count: 3,
    from_station_id: 1,
    pickup_address: '12 Lê Lợi',
    pickup_stop_id: null,
    to_station_id: 2,
    dropoff_address: null,
    dropoff_stop_id: null,
    note: 'gọi trước',
  });
});

test('Chi tiết không đổi gì thì không gửi request', async ({ page }) => {
  const api = await mockApi(page, data());
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');
  await page.getByRole('button', { name: 'Chi tiết khách rước liền Trần Văn Rước' }).click();
  await page.getByRole('dialog', { name: 'Chi tiết khách rước liền' }).getByRole('button', { name: 'Lưu thay đổi' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Không có thay đổi nào để lưu.' })).toBeVisible();
  expect(api.writes.filter((x) => x.method === 'PATCH')).toHaveLength(0);
});

test('khách Rước liền đã chỉ định xe: chỉ xem thông tin vé, có nút mở vé ở Đặt vé', async ({ page }) => {
  await mockApi(page, data());
  await gotoReady(page, '/admin/quan-ly-van-tai/trung-chuyen');
  await page.getByRole('button', { name: 'Chi tiết khách rước liền Lê Thị Chỉ Định' }).click();

  const dlg = page.getByRole('dialog', { name: 'Chi tiết khách rước liền' });
  await expect(dlg).toContainText('Đã chỉ định xe (vé SGCD-009)');
  await expect(dlg).toContainText('A3');
  await expect(dlg).toContainText('07:30 · 15/11/2026');
  await expect(dlg).toContainText('Đã bán');
  await expect(dlg.getByLabel('Họ và tên')).toBeDisabled();
  await expect(dlg.getByRole('button', { name: 'Lưu thay đổi' })).toHaveCount(0);

  // Màn Đặt vé đọc ?trip / date / focus rồi xoá khỏi URL (test không giả lập phơi) → bắt URL lúc chuyển trang.
  const nav = page.waitForURL(/\/dat-ve\?trip=1&date=2026-11-15&focus=9$/);
  await dlg.getByRole('button', { name: 'Mở vé ở Đặt vé' }).click();
  await nav;
});

test('không có quyền transship_pickup: Chi tiết chỉ xem', async ({ page }) => {
  await mockApi(page, data(session('pv', ['view_transship'])));
  await gotoReady(page, '/dat-ve/trung-chuyen');
  await page.getByRole('button', { name: 'Chi tiết khách rước liền Trần Văn Rước' }).click();
  const dlg = page.getByRole('dialog', { name: 'Chi tiết khách rước liền' });
  await expect(dlg).toContainText('Chỉ xem — cần quyền nhập khách Rước liền (transship_pickup) để sửa');
  await expect(dlg.getByLabel('Họ và tên')).toBeDisabled();
  await expect(dlg.getByRole('button', { name: 'Lưu thay đổi' })).toHaveCount(0);
});
