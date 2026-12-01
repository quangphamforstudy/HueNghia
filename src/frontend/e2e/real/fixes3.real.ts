import { expect, test } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { adminApi, login, sfx } from './support';

/**
 * Lỗi đã sửa lượt 2 cần dữ liệu thật: (1) ghế hủy đã đặt lại vẫn còn trong tab Ghế hủy, (2) bản in phơi tách tiền ứng khỏi Tổng tiền.
 * Tự tạo phơi hôm nay (có xe + tài xế) rồi đặt / hủy / đặt lại / khởi hành bằng API, kiểm kết quả trên giao diện.
 * Chạy trên DB TEST (backend cổng 8091): npx playwright test -c playwright.real.config.ts fixes3
 */
const PASS = process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345';
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const j = async (r: Awaited<ReturnType<APIRequestContext['get']>>): Promise<any> => r.json(); // eslint-disable-line @typescript-eslint/no-explicit-any

async function makeTrip(api: APIRequestContext, tag: string) {
  const [dirs, routes, stations, types, vehicles, emps, etypes] = (await Promise.all(
    ['directions', 'routes', 'stations', 'vehicle-types', 'vehicles', 'employees', 'employee-types'].map(async (p) => j(await api.get('admin/' + p))),
  )) as Json[][];
  const dir = dirs.find((d) => d.active && routes.some((x) => x.direction_id === d.id && x.active))!;
  const route = routes.find((x) => x.direction_id === dir.id && x.active)!;
  const from = stations.find((s) => s.active && s.region_id === dir.from_region_id)!;
  const to = stations.find((s) => s.active && s.region_id === dir.to_region_id)!;
  const type = types.find((t) => t.scope === 'line' && t.is_passenger && t.is_active && !t.deleted_at && t.default_layout_id != null)!;
  const vehicle = (vehicles.find((v) => v.is_active && v.vehicle_type_id === type.id) ??
    vehicles.find((v) => v.is_active && types.find((t) => t.id === v.vehicle_type_id)?.scope === 'line'))!;
  const driverType = etypes.find((t) => t.code === 'driver')!;
  const driver = emps.find((e) => e.status_code === 'working' && e.employee_type_id === driverType.id)!;
  const res = await api.post('admin/trips', {
    data: {
      direction_id: dir.id,
      route_id: route.id,
      from_station_id: from.id,
      to_station_id: to.id,
      depart_time: '23:30',
      vehicle_type_id: type.id,
      name: `Phơi e2e ${tag} ${sfx}`,
      note: null,
      pickup_station_ids: [],
      depart_date: today(),
      vehicle_id: vehicle.id,
      driver_id: driver.id,
      helper_id: null,
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  return { trip: (await res.json()) as Json, from, to };
}

test('Ghế hủy đã đặt lại vẫn còn trong tab Ghế hủy', async ({ page }) => {
  const api = await adminApi();
  const { trip, from, to } = await makeTrip(api, 'huy');
  const seats = ((await j(await api.get(`booking/trips/${trip.id}/seat-map`))).seats as Json[]).filter(
    (s) => s.ticket_id == null && !s.is_hidden && s.floor_type !== 'extra',
  );
  const [a, b] = seats;
  const customer = `Khách hủy e2e ${sfx}`;
  const booked = await api.post('booking/tickets', {
    data: {
      trip_id: trip.id,
      seat_codes: [a.seat_code],
      customer_name: customer,
      phone: `09${sfx}01`.slice(0, 10),
      phone_extra: [],
      guest_type: 'Khách trạm',
      from_station_id: from.id,
      to_station_id: to.id,
      first_stop: from.name,
      last_stop: to.name,
      pickup_address: null,
      dropoff_address: null,
      has_luggage: false,
      luggage_note: null,
      note: null,
      agent_id: null,
      unit_price: a.price || 280000,
      is_double_seat: false,
      zero_price_reason: null,
      deposit: null,
      rebook: false,
    },
  });
  expect(booked.status(), await booked.text()).toBe(201);
  expect((await api.post(`booking/trips/${trip.id}/cancel-seats`, { data: { seat_codes: [a.seat_code], reason: 'e2e hủy', refund: null } })).status()).toBe(
    200,
  );
  const cancel = ((await j(await api.get(`booking/trips/${trip.id}/seat-map`))).cancellations as Json[])[0];
  const restored = await api.post(`booking/cancellations/${cancel.cancellation_id}/restore`, { data: { to_trip_id: trip.id, to_seat_code: b.seat_code } });
  expect(restored.status(), await restored.text()).toBe(201);

  await login(page, 'admin', PASS);
  await page.goto(`/dat-ve?trip=${trip.id}&date=${today()}`);
  await page.getByRole('tab', { name: /^Ghế hủy/ }).click();
  await expect(page.getByRole('tab', { name: /^Ghế hủy \(1\)/ })).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: customer })).toHaveCount(1);
});

test('In phơi: tiền ứng nằm bảng riêng, không lẫn trong Tóm tắt / Tổng tiền', async ({ page }) => {
  const api = await adminApi();
  const { trip } = await makeTrip(api, 'in');
  const dep = await api.post(`closing/trips/${trip.id}/depart`, { data: { advance_amount: 500000 } });
  expect(dep.status(), await dep.text()).toBe(200);

  // Thay window.open: ghi HTML bản in vào window.__printed (không mở popup / hộp thoại in của trình duyệt, tránh treo khi chạy có giao diện).
  await page.addInitScript(() => {
    const w = window as unknown as { __printed: string; open: unknown };
    w.__printed = '';
    w.open = () => ({ document: { open: () => undefined, write: (h: string) => void (w.__printed += h), close: () => undefined }, focus: () => undefined });
  });
  await login(page, 'admin', PASS);
  await page.goto(`/dat-ve?trip=${trip.id}&date=${today()}`);
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Xem phơi' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'In phơi' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __printed: string }).__printed)).toContain('không tính vào Tổng tiền');
  const html = await page.evaluate(() => (window as unknown as { __printed: string }).__printed);
  const [summary, advance] = html.split('Tiền ứng cho tài xế (không tính vào Tổng tiền)');
  expect(advance, 'có bảng tiền ứng riêng').toBeDefined();
  expect(summary).toContain('Tổng tiền');
  expect(summary).not.toContain('Đã đưa tài xế');
  expect(advance).toContain('Đã đưa tài xế');
  expect(advance).toContain('500.000đ');
});

test('Re-open: đặt vé, bán vé và đóng Re-open trên giao diện đều thành công (không báo "Chưa kết nối được máy chủ")', async ({ page }) => {
  const api = await adminApi();
  const { trip } = await makeTrip(api, 'ro');
  expect((await api.post(`closing/trips/${trip.id}/depart`, { data: { advance_amount: 0 } })).status()).toBe(200);
  expect((await api.post(`closing/trips/${trip.id}/reopen`, { data: { reason: 'e2e' } })).status()).toBe(200);

  await login(page, 'admin', PASS);
  await page.goto(`/dat-ve?trip=${trip.id}&date=${today()}`);
  const status = new Map<string, number>();
  page.on('response', (r) => {
    if (r.request().method() === 'POST' && r.url().includes('/api/')) status.set(r.url().split('/api/')[1], r.status());
  });
  const book = async (seat: string, button: 'Đặt vé' | 'Bán vé') => {
    await page
      .getByRole('button', { name: new RegExp(`Ghế ${seat} — trống`) })
      .getByRole('button', { name: 'ĐẶT VÉ' })
      .click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Họ và tên').fill('Test Re-open');
    await dlg
      .getByLabel(/Số điện thoại/)
      .first()
      .fill('0987654321');
    const to = dlg.getByPlaceholder('Chọn trạm đến...');
    await to.click();
    await to.pressSequentially('Long');
    await to.press('ArrowDown');
    await to.press('Enter');
    const price = dlg.getByRole('textbox', { name: 'Giá vé' });
    if (
      await price.waitFor({ state: 'visible', timeout: 3000 }).then(
        () => true,
        () => false,
      )
    )
      await price.fill('280'); // phơi chưa có bảng giá → nhập tay; ô Giá vé nhập theo NGHÌN đồng (ThousandField): 280 = 280.000đ
    await dlg.getByRole('button', { name: button }).click();
    if (button === 'Bán vé')
      await page
        .getByRole('dialog')
        .last()
        .getByRole('button', { name: /Tiền mặt|Xác nhận/ })
        .first()
        .click();
  };
  await book('A1', 'Đặt vé');
  await expect(page.getByText(/Chưa kết nối được máy chủ/)).toHaveCount(0);
  await expect.poll(() => status.get('booking/tickets')).toBe(201);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Đóng Re-open' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Đóng Re-open|Xác nhận/ })
    .last()
    .click();
  await expect.poll(() => status.get(`closing/trips/${trip.id}/reopen/close`)).toBe(200);
  await expect(page.getByText(/Chưa kết nối được máy chủ/)).toHaveCount(0);
});
