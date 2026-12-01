import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * Ô tìm kiếm trên thanh trên khu Đặt vé — cùng quy trình search-box của ticketstaff bản cũ: gợi ý gom theo khách + nhóm "Vé rước liền",
 * Enter / bấm khách → trang "Tìm kiếm vé khách hàng", không có vé mà có khách Rước liền → Trung chuyển đã lọc, ở Lịch sử thì lọc luôn trang.
 */

const hit = (id: number, name: string, phone: string, seat: string) => ({
  ticket_id: id,
  ticket_no: `SGCD-00${id}`,
  trip_id: 1,
  trip_name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  depart_date: '2026-11-09',
  depart_time: '07:30:00',
  customer_name: name,
  phone,
  seat_codes: [seat],
  status: 'hold',
});
const historyRow = (id: number, status: 'hold' | 'sold', seat: string) => ({
  ticket_id: id,
  ticket_no: `SGCD-00${id}`,
  status,
  trip_id: 1,
  trip_name: 'Bến xe Miền Đông - Bến xe Long Xuyên',
  route_label: 'Sài Gòn - Long Xuyên',
  depart_date: '2026-11-09',
  depart_time: '07:30:00',
  plate: '67B-012.34',
  vehicle_type_name: 'Giường nằm 34',
  driver_name: 'Lê Văn Cường',
  helper_name: null,
  customer_name: 'Trần Thị Mai',
  phone: '0912345678',
  phone_extra: [],
  guest_type: 'Trung chuyển',
  first_stop: 'Bến xe Miền Đông',
  last_stop: 'Bến xe Long Xuyên',
  pickup_address: '88 Hậu Giang, Q6',
  dropoff_address: null,
  note: null,
  zero_price_reason: null,
  seat_codes: [seat],
  seat_count: 1,
  sub_seat_count: 0,
  total_amount: 320000,
  booked_by_name: 'Nguyễn Thị Hoa',
  booked_by_code: 'NV00002',
  booked_station_name: 'Bến xe Miền Đông',
  sold_by_name: status === 'sold' ? 'Nguyễn Thị Hoa' : null,
  sold_by_code: status === 'sold' ? 'NV00002' : null,
  acted_at: '2026-11-09T01:00:00Z',
});
const waitingPickup = {
  key: 'P:5',
  ticket_id: null,
  ticket_no: null,
  ticket_status: null,
  pickup_request_id: 5,
  guest_type: 'Trung chuyển',
  customer_name: 'Trần Văn Rước',
  phone: '0977000111',
  from_place: 'Bến xe Miền Đông',
  to_place: 'Bến xe Châu Đốc',
};
const data = (over: Record<string, unknown> = {}) => ({
  '/auth/session': rootSession(),
  '/booking/search': [hit(1, 'Trần Thị Mai', '0912345678', 'A1'), hit(2, 'Trần Thị Mai', '0912345678', 'A2'), hit(3, 'Trần Văn Bình', '0909111222', 'B1')],
  '/booking/history': { items: [historyRow(1, 'hold', 'A1'), historyRow(2, 'sold', 'A2')], total: 2 },
  '/booking/history/filters': { directions: [], routes: [], staff: [], stations: [] },
  '/transship/rows': [waitingPickup],
  ...over,
});
const box = (page: import('@playwright/test').Page) => page.getByRole('banner').getByRole('searchbox');

test('gợi ý gom theo khách + nhóm "Vé rước liền"; bấm khách → trang Tìm kiếm vé khách hàng; nút chân mở panel vé', async ({ page }) => {
  await mockApi(page, data());
  await gotoReady(page, '/dat-ve/tim-kiem');
  await box(page).fill('tran');
  const list = page.getByRole('listbox', { name: 'Gợi ý tìm kiếm' });
  // 2 vé cùng khách gom thành 1 dòng → còn 2 khách + 1 khách Rước liền.
  await expect(list.getByRole('option')).toHaveCount(3);
  await expect(list.getByRole('option').first()).toContainText('Trần Thị Mai0912345678');
  await expect(list.getByRole('option').first()).toContainText('07:30 · 09/11/2026 · Bến xe Miền Đông - Bến xe Long Xuyên');
  await expect(list.getByRole('option').first()).toContainText('A1');
  await expect(list.getByText('Vé rước liền')).toBeVisible();
  await expect(list.getByRole('option', { name: /Trần Văn Rước/ })).toContainText('Bến xe Miền Đông → Bến xe Châu Đốc');

  await list.getByRole('option').first().click();
  await expect(page).toHaveURL(/\/dat-ve\/tim-kiem\?q=0912345678$/);
  await expect(box(page)).toHaveValue('0912345678');
  const result = page.getByRole('region', { name: 'Tìm kiếm vé khách hàng' });
  await expect(result.getByRole('heading', { name: 'Tìm kiếm vé khách hàng' })).toBeVisible();
  await expect(result.locator('article')).toHaveCount(2);
  await expect(result.locator('article').first()).toContainText('TC đi: 88 Hậu Giang, Q6');
  await expect(result.locator('article').first()).toContainText('NV: Đặt NV00002 · Bán —');

  await result
    .locator('article')
    .first()
    .getByRole('button', { name: /^SGCD-001/ })
    .click();
  await expect(page).toHaveURL(/\/dat-ve\?trip=1&date=2026-11-09&ticket=1$|\/dat-ve$/);
});

test('Enter: ô trống → nhắc nhập; có từ khoá → trang kết quả; không có vé mà có khách Rước liền → Trung chuyển đã lọc sẵn', async ({ page }) => {
  await mockApi(page, data({ '/booking/history': { items: [], total: 0 } }));
  await gotoReady(page, '/dat-ve/tim-kiem');
  await box(page).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Vui lòng nhập số điện thoại, tên hoặc mã vé để tìm kiếm' })).toBeVisible();

  await box(page).fill('0977000111');
  await box(page).press('Enter');
  await expect(page).toHaveURL(/\/dat-ve\/trung-chuyen\?q=0977000111$/);
  await expect(box(page)).toHaveValue('0977000111');
  await expect(box(page)).toHaveAttribute('placeholder', 'Tìm tên, SĐT khách trung chuyển...');
});

test('ở trang Lịch sử: ô tìm kiếm chung lọc luôn trang (đồng bộ ô tìm kiếm của trang), không có gợi ý; sang trang khác thì xoá ô', async ({ page }) => {
  await mockApi(page, data());
  await gotoReady(page, '/dat-ve/lich-su');
  await expect(box(page)).toHaveAttribute('placeholder', 'Tìm tên, SĐT trong lịch sử...');
  await box(page).fill('Mai');
  await expect(page).toHaveURL(/\/dat-ve\/lich-su\?q=Mai$/);
  await expect(page.getByRole('listbox', { name: 'Gợi ý tìm kiếm' })).toHaveCount(0);
  await expect(page.getByPlaceholder('Tên, SĐT, mã vé...')).toHaveValue('Mai');

  await page.getByRole('link', { name: 'Quản lý vé' }).click();
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toHaveAttribute('placeholder', 'Tìm kiếm theo SĐT, Mã vé, Tên hành khách...');
});
