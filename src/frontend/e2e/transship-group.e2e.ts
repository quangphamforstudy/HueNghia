import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * Trang Trung chuyển (Admin) — vé nhóm (mỗi ghế một vé, cùng group_ticket_id) giống hệt nhau về khách / hành trình / tài xế / trạng thái / giờ in / ghi chú
 * gộp MỘT dòng "A1, A2, A3"; thao tác (in vé, ghi chú) vẫn áp cho TỪNG vé. Một vé đã khác (vd được gán tài xế) thì tách dòng riêng.
 */

const waiting = { status: 'waiting' };
const ticket = (id: number, seat: string, o: Record<string, unknown> = {}) => ({
  key: `T:${id}`,
  ticket_id: id,
  ticket_no: `SGCD-00${id}`,
  ticket_status: 'sold',
  group_ticket_id: 7,
  pickup_request_id: null,
  customer_name: 'Nguyễn Thị Linh',
  phone: '0988000222',
  phone_extra: [],
  guest_count: 1,
  seat_codes: [seat],
  trip_id: 1,
  trip_name: 'Bến xe Miền Đông - Bến xe Châu Đốc',
  depart_date: '2026-11-15',
  depart_time: '07:30:00',
  from_place: 'Bến xe Miền Đông',
  to_place: 'Bến xe Châu Đốc',
  from_station_id: 1,
  to_station_id: 2,
  guest_type: 'Trung chuyển',
  pickup_address: '5 Hai Bà Trưng',
  dropoff_address: null,
  note: null,
  unit_price: 250000,
  is_double_seat: false,
  created_at: '2026-11-15T01:00:00Z',
  sold_at: '2026-11-15T02:00:00Z',
  pickup_day: '2026-11-15',
  dropoff_day: '',
  pickup: waiting,
  dropoff: waiting,
  ...o,
});
const data = (rows: unknown[]) => ({
  '/auth/session': rootSession(),
  '/transship/rows': rows,
  '/transship/print-banner': null,
  '/transship/notices': [],
  '/transship/options': { drivers: [], vehicles: [], stations: [{ id: 1, name: 'Bến xe Miền Đông' }, { id: 2, name: 'Bến xe Châu Đốc' }], driver_vehicles: [] },
  '/booking/stop-stations': [],
});
const URL = '/admin/quan-ly-van-tai/trung-chuyen';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-15T06:00:00'));
});

test('3 vé cùng nhóm, giống hệt nhau → một dòng "A1, A2, A3" kèm nhãn "3 vé"; in vé trung chuyển ghi giờ in cho từng vé', async ({ page }) => {
  const api = await mockApi(page, data([ticket(1, 'A1'), ticket(2, 'A2'), ticket(3, 'A3')]));
  await gotoReady(page, URL);
  await expect(page.getByRole('checkbox', { name: /^Chọn Nguyễn Thị Linh/ })).toHaveCount(1);
  await expect(page.getByText('3 vé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'A1, A2, A3' })).toBeVisible();
  await page.getByRole('checkbox', { name: /^Chọn Nguyễn Thị Linh/ }).check();
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'In vé trung chuyển' }).click();
  await popup;
  await expect
    .poll(() => api.writes.find((w) => w.path === '/transship/legs/print-tickets')?.body)
    .toEqual({
      items: [
        { ticket_id: 1, pickup_request_id: null, leg: 'pickup' },
        { ticket_id: 2, pickup_request_id: null, leg: 'pickup' },
        { ticket_id: 3, pickup_request_id: null, leg: 'pickup' },
      ],
    });
});

test('một vé trong nhóm đã khác (đã gán tài xế) → tách dòng; khác nhóm cũng không gộp', async ({ page }) => {
  const driven = { status: 'enroute', driver_id: 3, driver_name: 'Anh Bình', started_at: '2026-11-15T03:00:00Z' };
  await mockApi(page, data([ticket(1, 'A1'), ticket(2, 'A2'), ticket(3, 'A3', { pickup: driven }), ticket(4, 'B1', { group_ticket_id: 8 })]));
  await gotoReady(page, URL);
  // A1 + A2 gộp (2 vé), A3 riêng (khác tài xế), B1 riêng (khác nhóm).
  await expect(page.getByRole('checkbox', { name: /^Chọn Nguyễn Thị Linh/ })).toHaveCount(3);
  await expect(page.getByText('2 vé', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'A1, A2' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'A3', exact: true })).toBeVisible();
});
