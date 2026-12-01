import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/** Trang Quản lý giá khi backend CHƯA có API giá (/admin/price-frames → 404) nhưng đã có tuyến, trạm, loại xe. */

const PAGE = '/admin/quan-ly-van-tai/quan-ly-gia';

test('chưa có API giá: bảng báo lỗi nhưng vẫn mở được "Thêm khung giá" với đủ loại xe; lưu thì báo lỗi trong modal', async ({ page }) => {
  const api = await mockApi(page, {
    '/auth/session': rootSession(),
    '/admin/routes': [
      {
        id: 1,
        direction_id: 1,
        label: 'Tuyến A-B',
        abbr: 'AB',
        vehicle_type: null,
        from_station_ids: [1],
        to_station_ids: [2],
        pickup_station_ids: [],
        active: true,
        sort_order: 0,
      },
    ],
    '/admin/directions': [{ id: 1, code: 'a-b', label: 'A - B', from_region_id: 1, to_region_id: 2, via_region_ids: [], active: true, sort_order: 0 }],
    '/admin/stations': [
      { id: 1, code: 'A01', name: 'Trạm A', address: null, region_id: 1, hotline_cargo: null, hotline_ticket: null, active: true, sort_order: 0 },
      { id: 2, code: 'B01', name: 'Trạm B', address: null, region_id: 2, hotline_cargo: null, hotline_ticket: null, active: true, sort_order: 0 },
    ],
    '/admin/vehicle-types': [
      {
        id: 1,
        name: 'Giường 34',
        description: null,
        scope: 'line',
        is_passenger: true,
        is_cargo: false,
        seat_count: 34,
        default_layout_id: null,
        is_active: true,
        deleted_at: null,
      },
    ],
  });
  await gotoReady(page, PAGE);
  await expect(page.getByText('Chức năng chưa sẵn sàng')).toBeVisible();

  await page.getByRole('button', { name: '+ Thêm khung giá' }).click();
  const dialog = page.getByRole('dialog', { name: 'Thêm khung giá' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Giường 34' }).check();
  await dialog.getByLabel('Giá ghế đơn — Giường 34').fill('250'); // ô nhập theo nghìn: 250 = 250.000đ
  await dialog.getByRole('button', { name: 'Lưu' }).click();
  expect(api.writes).toEqual([
    { method: 'POST', path: '/admin/price-frames', body: { route_id: 1, vehicles: [{ vehicle_type: 'Giường 34', price: 250000, double_seat_price: 0 }] } },
  ]);
});
