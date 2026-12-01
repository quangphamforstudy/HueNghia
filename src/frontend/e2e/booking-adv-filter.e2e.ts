import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { employee, rootSession, session } from './support/fixtures';

/**
 * Bộ lọc nâng cao của Zone 1 (/dat-ve): Trạm đi / Trạm đến lấy theo "trạm có thể nhận" của tuyến (Admin > Tuyến xe) và phải nằm trong trạm làm việc của nhân viên, Trung chuyển đi / đến gợi ý điểm dừng
 * theo trạm đã chọn và gửi pickup_stop_id / dropoff_stop_id lên máy chủ; đủ cặp trạm thì hiện giá từng loại xe.
 */

const TODAY = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

const trip = (id: number, name: string, from: number, to: number, time: string) => ({
  id,
  code: `PX0000${id}`,
  name,
  depart_date: TODAY,
  depart_time: `${time}:00`,
  direction_id: 1,
  direction_label: 'Hướng A',
  route_id: 1,
  route_label: 'Tuyến A',
  from_station_id: from,
  to_station_id: to,
  board_station_ids: [from],
  alight_station_ids: [to],
  vehicle_type_id: 1,
  vehicle_type_name: 'Giường 34',
  plate: '',
  driver_name: null,
  helper_name: null,
  status: 'open',
  sell_locked: false,
  seat_total: 4,
  seat_booked: 0,
});

const t1 = trip(1, 'Trạm A - Trạm B', 1, 2, '07:30');
const t2 = trip(2, 'Trạm B - Trạm A', 2, 1, '09:00');
const emptyMap = (t: ReturnType<typeof trip>) => ({
  trip: t,
  cols_per_row: 2,
  seats: [],
  tickets: [],
  cancellations: [],
  from_stations: [],
  to_stations: [],
  fares: [],
  route_stops: [],
});

function data(sess: unknown, routes: unknown[] = [], employees: unknown[] = []) {
  return {
    '/auth/session': sess,
    '/booking/trips': [t1, t2],
    '/booking/trips/1/seat-map': emptyMap(t1),
    '/booking/trips/2/seat-map': emptyMap(t2),
    '/booking/agents': [],
    '/booking/settings': { require_phone: true, require_name: false },
    '/booking/stop-stations': [
      { stop_station_id: 11, station_id: 1, name: 'Ngã tư A' },
      { stop_station_id: 22, station_id: 2, name: 'Ngã tư B' },
    ],
    '/stations': [
      { id: 1, name: 'Trạm A', region: 'HN', region_name: 'Hà Nội' },
      { id: 2, name: 'Trạm B', region: 'SG', region_name: 'Sài Gòn' },
      { id: 3, name: 'Trạm C', region: 'SG', region_name: 'Sài Gòn' },
    ],
    '/admin/routes': routes,
    '/admin/employees': employees,
    '/admin/price-frames': [
      {
        route_id: 1,
        frame_id: 'f1',
        from_station_ids: [1],
        to_station_ids: [2],
        vehicles: [{ vehicle_type: 'Giường 34', price: 250000, double_seat_price: 520000, pending: false }],
      },
    ],
  } as Record<string, unknown>;
}

const openFilter = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: /^Bộ lọc nâng cao/ }).click();
  return page.getByRole('dialog', { name: 'Bộ lọc nâng cao' });
};

test.describe('Bộ lọc nâng cao (/dat-ve)', () => {
  test('Trạm đi / Trạm đến chỉ gồm trạm có thể nhận của tuyến VÀ trạm làm việc của nhân viên; lọc Trạm đi giữ đúng phơi và hiện số ô đang lọc', async ({
    page,
  }) => {
    const route = {
      id: 1,
      direction_id: 1,
      label: 'Tuyến A',
      abbr: 'A',
      vehicle_type: '',
      from_station_ids: [1],
      to_station_ids: [2],
      pickup_station_ids: [3],
      active: true,
      sort_order: 0,
    };
    // Nhân viên làm việc ở Trạm A + B: Trạm C (có thể nhận của tuyến) nằm ngoài trạm làm việc nên không được chọn.
    await mockApi(page, data(session('u1', ['sell_ticket']), [route], [employee(1, 'Nhân viên', 2, { userId: 'u1', stationIds: [1, 2], primary: 1 })]));
    await gotoReady(page, '/dat-ve');
    await expect(page.getByText('Trạm B - Trạm A')).toBeVisible();
    // Nút Bộ lọc nâng cao nằm phía trên ô Hướng đi.
    const [btn, dir] = [await page.getByRole('button', { name: /^Bộ lọc nâng cao/ }).boundingBox(), await page.getByLabel('Hướng đi').boundingBox()];
    expect(btn!.y).toBeLessThan(dir!.y);
    const dialog = await openFilter(page);
    await dialog.locator('#afFrom').click();
    await expect(page.getByRole('option', { name: 'Trạm A' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Trạm B' })).toHaveCount(0);
    await page.getByRole('option', { name: 'Trạm A' }).click();
    await dialog.locator('#afTo').click();
    await expect(page.getByRole('option', { name: 'Trạm B' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Trạm C' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Trạm A' })).toHaveCount(0);
    await page.getByRole('option', { name: 'Trạm B' }).click();
    await dialog.getByRole('button', { name: 'Áp dụng' }).click();
    await expect(page.getByRole('button', { name: 'Bộ lọc nâng cao (2)' })).toBeVisible();
    await expect(page.getByText('Trạm A - Trạm B')).toBeVisible();
    await expect(page.getByText('Trạm B - Trạm A')).toHaveCount(0);
  });

  test('không chọn được Trạm đi trùng Trạm đến (và ngược lại), kể cả khi tuyến không giới hạn trạm', async ({ page }) => {
    await mockApi(page, data(rootSession())); // không khai báo tuyến → ô Trạm đi / đến gợi ý mọi trạm
    await gotoReady(page, '/dat-ve');
    const dialog = await openFilter(page);
    await dialog.locator('#afFrom').click();
    await page.getByRole('option', { name: 'Trạm A' }).click();
    await dialog.locator('#afTo').click();
    await expect(page.getByRole('option', { name: 'Trạm A' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Trạm B' })).toBeVisible();
    await page.getByRole('option', { name: 'Trạm B' }).click();
    await dialog.locator('#afFrom').click();
    await expect(page.getByRole('option', { name: 'Trạm B' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: 'Trạm C' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('chọn điểm trung chuyển đi: tự điền Trạm đi, gửi pickup_stop_id; Xóa bộ lọc trả lại đủ phơi', async ({ page }) => {
    await mockApi(page, data(rootSession()));
    await gotoReady(page, '/dat-ve');
    const dialog = await openFilter(page);
    await dialog.locator('#afPickup').click();
    const req = page.waitForRequest((r) => r.url().includes('/booking/trips?') && r.url().includes('pickup_stop_id=22'));
    await page.getByRole('option', { name: /Ngã tư B/ }).click();
    await expect(dialog.locator('#afFrom')).toHaveValue('Trạm B');
    await dialog.getByRole('button', { name: 'Áp dụng' }).click();
    await req;
    await expect(page.getByRole('button', { name: 'Bộ lọc nâng cao (2)' })).toBeVisible();
    await page.getByRole('button', { name: /^Bộ lọc nâng cao/ }).click();
    await page.getByRole('dialog', { name: 'Bộ lọc nâng cao' }).getByRole('button', { name: 'Xóa bộ lọc' }).click();
    await page.getByRole('dialog', { name: 'Bộ lọc nâng cao' }).getByRole('button', { name: 'Áp dụng' }).click();
    await expect(page.getByRole('button', { name: 'Bộ lọc nâng cao', exact: true })).toBeVisible();
    await expect(page.getByText('Trạm A - Trạm B')).toBeVisible();
  });

  test('gợi ý trung chuyển theo trạm đã chọn; đủ cặp trạm thì hiện giá từng loại xe', async ({ page }) => {
    await mockApi(page, data(rootSession()));
    await gotoReady(page, '/dat-ve');
    const dialog = await openFilter(page);
    await dialog.locator('#afFrom').click();
    await page.getByRole('option', { name: 'Trạm A' }).click();
    await dialog.locator('#afTo').click();
    await page.getByRole('option', { name: 'Trạm B' }).click();
    await dialog.locator('#afDrop').click();
    await expect(page.getByRole('option', { name: 'Ngã tư B' })).toBeVisible();
    await expect(page.getByRole('option', { name: /Ngã tư A/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toContainText('Giường 34');
    await expect(dialog).toContainText('250.000đ');
    await expect(dialog).toContainText('520.000đ');
  });
});
