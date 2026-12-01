import { expect, test } from '@playwright/test';
import { rowMenu, gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * C1 — chống ghi đè cho trạm xe, điểm dừng, tỉnh, hướng, khung giá (backend 2026-11-23): sửa gửi `expected_updated_at` = updated_at lúc mở form;
 * 409 STALE → báo "vừa được người khác thay đổi", đọc lại mốc mới, bấm Lưu lần nữa mới ghi đè.
 */

const AT = '2026-11-10T03:04:05.000Z';
const NEWER = '2026-11-12T08:00:00.000Z';
const audit = { created_at: AT, updated_at: AT, created_by_name: 'A', updated_by_name: 'A', updated_by_code: 'NV001' };

const region = { id: 1, code: 'HN', name: 'Hà Nội', active: true, sort_order: 1, ...audit };
const station = {
  id: 1,
  code: 'T1',
  name: 'Trạm A',
  address: null,
  region_id: 1,
  hotline_cargo: null,
  hotline_ticket: null,
  active: true,
  sort_order: 1,
  ...audit,
};
const stop = { id: 1, station_id: 1, code: 'D001', name: 'Ngã tư A', address: null, hotline: null, active: true, sort_order: 1, ...audit };
const direction = {
  id: 1,
  code: 'hn-hn',
  label: 'Hà Nội - Hà Nội',
  from_region_id: 1,
  to_region_id: 1,
  via_region_ids: [],
  active: true,
  sort_order: 1,
  ...audit,
};

const base = () => ({
  '/auth/session': rootSession(),
  '/admin/regions': [region],
  '/admin/stations': [station],
  '/admin/stop-stations': [stop],
  '/admin/directions': [direction],
  '/admin/routes': [],
  '/admin/employees': [],
});
const stale = { status: 409, body: { error: { code: 'STALE', message: 'Bản ghi vừa được người khác thay đổi.' } } };

test('sửa trạm: gửi expected_updated_at; STALE → báo, đọc lại mốc mới; Lưu lần nữa gửi mốc mới', async ({ page }) => {
  let patches = 0;
  const data = base();
  const api = await mockApi(page, data, {
    onWrite: (w) => {
      if (w.method !== 'PATCH') return undefined;
      patches += 1;
      if (patches > 1) return undefined;
      (data['/admin/stations'] as Array<Record<string, unknown>>)[0].updated_at = NEWER; // người khác vừa lưu
      return stale;
    },
  });
  await gotoReady(page, '/admin/quan-ly-van-tai/tram-xe');
  await rowMenu(page, 'Trạm A', 'Sửa trạm');
  const dlg = page.getByRole('dialog', { name: 'Sửa trạm' });
  await dlg.getByLabel('Địa chỉ').fill('12 Lê Lợi');
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg).toContainText('Trạm xe vừa được người khác thay đổi');
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg).toHaveCount(0);

  const sent = api.writes.filter((w) => w.method === 'PATCH').map((w) => (w.body as { expected_updated_at?: string }).expected_updated_at);
  expect(sent).toEqual([AT, NEWER]);
});

test('sửa điểm dừng: gửi expected_updated_at lúc mở form', async ({ page }) => {
  const api = await mockApi(page, base());
  await gotoReady(page, '/admin/quan-ly-van-tai/tram-xe');
  await page.getByRole('tab', { name: /Điểm dừng/ }).click();
  await rowMenu(page, 'Ngã tư A', 'Sửa điểm dừng');
  const dlg = page.getByRole('dialog', { name: 'Sửa điểm dừng' });
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg).toHaveCount(0);
  const patch = api.writes.find((w) => w.method === 'PATCH' && w.path === '/admin/stop-stations/1');
  expect((patch?.body as { expected_updated_at?: string }).expected_updated_at).toBe(AT);
});

test('đổi tên tỉnh ngay trên dòng: gửi expected_updated_at; STALE → báo và tải lại', async ({ page }) => {
  let patches = 0;
  const api = await mockApi(page, base(), { onWrite: (w) => (w.method === 'PATCH' && ++patches === 1 ? stale : undefined) });
  await gotoReady(page, '/admin/quan-ly-van-tai/tram-xe');
  await page.getByRole('button', { name: /Cập nhật danh mục tỉnh/ }).click();
  const dlg = page.getByRole('dialog', { name: 'Cập nhật danh mục tỉnh' });
  await dlg.getByLabel('Tên tỉnh', { exact: true }).fill('Hà Nội mới');
  await dlg.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(page.getByText('Tỉnh vừa được người khác thay đổi')).toBeVisible();
  const patch = api.writes.find((w) => w.method === 'PATCH');
  expect(patch?.body).toMatchObject({ name: 'Hà Nội mới', expected_updated_at: AT });
});

test('sửa khung giá: gửi expected_updated_at lúc mở form; STALE → báo, Lưu lần nữa gửi mốc mới', async ({ page }) => {
  let patches = 0;
  const frame = {
    route_id: 1,
    frame_id: 'f1',
    from_station_ids: [1],
    to_station_ids: [2],
    vehicles: [{ vehicle_type: 'Giường 34', price: 250000, double_seat_price: 0, pending: false }],
    updated_at: AT,
    updated_by_code: 'NV001',
    updated_by_name: 'A',
  };
  const data = {
    ...base(),
    '/admin/stations': [station, { ...station, id: 2, code: 'T2', name: 'Trạm B' }],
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
    '/admin/price-frames': [frame],
  } as Record<string, unknown>;
  const api = await mockApi(page, data, {
    onWrite: (w) => {
      if (w.method !== 'PATCH') return undefined;
      patches += 1;
      if (patches > 1) return undefined;
      frame.updated_at = NEWER; // người khác vừa lưu khung
      return stale;
    },
  });
  await gotoReady(page, '/admin/quan-ly-van-tai/quan-ly-gia');
  await rowMenu(page, 'Tuyến A-B', 'Sửa');
  const dlg = page.getByRole('dialog', { name: 'Sửa khung giá' });
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg).toContainText('Khung giá vừa được người khác thay đổi');
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg).toHaveCount(0);
  const sent = api.writes.filter((w) => w.method === 'PATCH').map((w) => (w.body as { expected_updated_at?: string }).expected_updated_at);
  expect(sent).toEqual([AT, NEWER]);
});
