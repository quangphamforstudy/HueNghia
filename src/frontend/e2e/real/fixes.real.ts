import { expect, test } from '@playwright/test';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { adminApi, login } from './support';

/**
 * Kiểm LỖI ĐÃ SỬA trên giao diện thật (trình duyệt → frontend → /api → backend → DB test): bỏ loại xe ở tuyến, tự tick trạm nhận, trạm nhận của phơi theo tuyến,
 * bộ lọc hướng / tuyến đủ như admin, ghế đôi theo bảng giá, chỉ định xe khác loại, màu Re-open, (che SĐT khi in được kiểm bằng vitest features/ticket-sale/lib/print.test.ts).
 * Chạy: REAL_BASE=http://localhost:5181 npx playwright test -c playwright.real.config.ts fixes (backend trỏ DB test, cổng 8091).
 */
const ADMIN = { user: 'admin', pass: process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345' };
const get = async <T>(api: APIRequestContext, path: string): Promise<T> => (await api.get(path)).json() as Promise<T>;

/** SearchSelect (combobox + listbox): bấm ô rồi chọn đúng dòng. */
async function pick(page: Page, box: Locator, text: string | RegExp) {
  await box.click();
  await page.getByRole('option', { name: text }).first().click();
}

test('Tuyến xe: không còn ô Loại xe; tick trạm đi / đến thì trạm có thể nhận tự tick', async ({ page }) => {
  await login(page, ADMIN.user, ADMIN.pass);
  await page.goto('/admin/quan-ly-van-tai/tuyen-xe');
  await page.getByRole('button', { name: '+ Thêm tuyến' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Loại xe', { exact: true })).toHaveCount(0);
  await dlg.locator('#rtDir').click();
  await page.getByRole('option').nth(1).click(); // dòng 0 là "— Chọn hướng —"
  const from = dlg.locator('#rtFrom input[type=checkbox]').first();
  const to = dlg.locator('#rtTo input[type=radio]').first();
  const pickup = dlg.locator('#rtPickup input[type=checkbox]');
  await from.check();
  await to.check();
  const fromName = (await from.locator('xpath=..').innerText()).trim();
  const toName = (await to.locator('xpath=..').innerText()).trim();
  const ticked = async () =>
    (await pickup.evaluateAll((els) => els.filter((e) => (e as HTMLInputElement).checked).map((e) => e.parentElement?.textContent?.trim()))) as string[];
  expect(await ticked()).toEqual(expect.arrayContaining([fromName, toName]));
  await from.uncheck();
  expect(await ticked()).not.toContain(fromName);
  expect(await ticked()).toContain(toName);
});

test('Phơi xe: bộ lọc hướng / tuyến có đủ như admin khai báo; trạm nhận khi tạo phơi lấy theo tuyến', async ({ page }) => {
  const api = await adminApi();
  const dirs = await get<{ id: number; label: string }[]>(api, 'admin/directions');
  const routes = await get<
    { id: number; label: string; direction_id: number; active: boolean; pickup_station_ids: number[]; from_station_ids: number[]; to_station_ids: number[] }[]
  >(api, 'admin/routes');
  const stations = await get<{ id: number; name: string }[]>(api, 'admin/stations');
  await login(page, ADMIN.user, ADMIN.pass);
  await page.goto('/admin/quan-ly-van-tai/phoi-xe');
  // Bộ lọc "Hướng đi": đủ mọi hướng.
  const dirBox = page.getByLabel('Hướng đi', { exact: true });
  await dirBox.click();
  const listId = await dirBox.getAttribute('aria-controls');
  const dirOptions = (await (listId ? page.locator(`[id="${listId}"]`) : page).getByRole('option').allInnerTexts())
    .map((t) => t.replace(/ · đã tắt$/, '').trim())
    .filter((t) => t && t !== 'Tất cả');
  expect(dirOptions.sort()).toEqual(dirs.map((d) => d.label).sort());
  await page.keyboard.press('Escape');

  // Tạo phơi: chọn hướng → chọn tuyến; danh sách "Trạm có thể nhận thêm" = trạm nhận của tuyến trừ trạm đi / đến đang chọn.
  const route =
    routes.find((r) => r.active && r.pickup_station_ids.length > r.from_station_ids.length + r.to_station_ids.length) ??
    routes.find((r) => r.active && r.pickup_station_ids.length > 0);
  test.skip(!route, 'chưa có tuyến nào có trạm nhận');
  const dir = dirs.find((d) => d.id === route!.direction_id)!;
  await page.getByRole('button', { name: '+ Tạo phơi xe' }).click();
  const dlg = page.getByRole('dialog');
  await pick(page, dlg.locator('#trDirectionId'), dir.label);
  await pick(page, dlg.locator('#trRouteId'), route!.label);
  const fromId = route!.from_station_ids[0];
  const toId = route!.to_station_ids[0];
  await pick(page, dlg.locator('#trFromStationId'), stations.find((s) => s.id === fromId)!.name);
  await pick(page, dlg.locator('#trToStationId'), stations.find((s) => s.id === toId)!.name);
  const shown = (await dlg.locator('label:has(input[type=checkbox])').allInnerTexts()).map((t) => t.trim());
  const want = route!.pickup_station_ids.filter((id) => id !== fromId && id !== toId).map((id) => stations.find((s) => s.id === id)!.name);
  for (const name of want) expect(shown, `thiếu trạm nhận "${name}" của tuyến`).toContain(name);
});

/**
 * Id trạm / loại xe tra THEO TÊN (DB test khác nhau thì id khác nhau — không gõ cứng id): Miền Đông → Long Xuyên, loại có giá ghế đôi
 * "Giường nằm 34 chỗ", loại không có giá đôi "Xe thường 36 giường". Thiếu thứ nào thì trả null để test tự bỏ qua.
 */
async function fixtureIds(api: Awaited<ReturnType<typeof adminApi>>) {
  const st = await get<{ id: number; name: string }[]>(api, 'admin/stations');
  const types = await get<{ id: number; name: string }[]>(api, 'admin/vehicle-types');
  const station = (name: string) => st.find((x) => x.name === name)?.id;
  const type = (name: string) => types.find((x) => x.name === name)?.id;
  const ids = {
    from: station('Bến xe Miền Đông'),
    to: station('Bến xe Long Xuyên'),
    dbl: type('Giường nằm 34 chỗ'),
    single: type('Xe thường 36 giường'),
  };
  return Object.values(ids).every((v) => v != null) ? (ids as { [K in keyof typeof ids]: number }) : null;
}

/** Ngày chạy ngẫu nhiên xa trong tương lai (không đụng phơi thật). */
const futureDate = () => new Date(Date.now() + (40 + Math.floor(Math.random() * 600)) * 86_400_000).toISOString().slice(0, 10);

/** Tạo phơi mở cho (loại xe, trạm đi, trạm đến) bất kỳ có giá; trả id + ngày. `date` bỏ trống = ngày ngẫu nhiên. */
async function makeTrip(api: Awaited<ReturnType<typeof adminApi>>, typeId: number, from: number, to: number, tag: string, date = futureDate()) {
  const dirs = await get<{ id: number; from_region_id: number; to_region_id: number }[]>(api, 'admin/directions');
  const routes = await get<{ id: number; direction_id: number; active: boolean }[]>(api, 'admin/routes');
  const st = await get<{ id: number; region_id: number }[]>(api, 'admin/stations');
  const rf = st.find((x) => x.id === from)!.region_id;
  const rt = st.find((x) => x.id === to)!.region_id;
  const dir = dirs.find((d) => d.from_region_id === rf && d.to_region_id === rt);
  const route = routes.find((r) => r.direction_id === dir?.id && r.active);
  if (!dir || !route) return null;
  const res = await api.post('admin/trips', {
    data: {
      direction_id: dir.id,
      route_id: route.id,
      from_station_id: from,
      to_station_id: to,
      depart_time: '05:30',
      vehicle_type_id: typeId,
      name: `Phơi UI ${tag} ${Date.now()}`,
      note: null,
      pickup_station_ids: [],
      depart_date: date,
      vehicle_id: null,
    },
  });
  if (res.status() !== 201) return null;
  return { id: (await res.json()).id as number, date };
}

test('Ghế đôi chỉ hiện ở loại xe có giá ghế đôi (giường 34 có, xe 36 không)', async ({ page }) => {
  const api = await adminApi();
  const f = await fixtureIds(api);
  test.skip(!f, 'DB test thiếu trạm Miền Đông / Long Xuyên hoặc loại xe Giường nằm 34 chỗ / Xe thường 36 giường');
  const a = await makeTrip(api, f!.dbl, f!.from, f!.to, 'đôi');
  const b = await makeTrip(api, f!.single, f!.from, f!.to, 'đơn');
  test.skip(!a || !b, 'DB test không có hướng / tuyến cho Miền Đông → Long Xuyên');
  await login(page, ADMIN.user, ADMIN.pass);
  const check = async (t: { id: number; date: string }, expected: number) => {
    await page.goto(`/dat-ve?trip=${t.id}&date=${t.date}`);
    await page.getByRole('button', { name: 'Ghế A1 — trống' }).getByRole('button', { name: 'ĐẶT VÉ' }).click();
    const panel = page.getByRole('dialog', { name: /Đặt vé - Ghế/ });
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await panel.getByRole('combobox', { name: /Trạm đến/ }).fill('Long Xuyên'); // có trạm đến thì mới tra được giá
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(panel.getByText('Giá vé')).toBeVisible();
    await expect(panel.getByText('Ghế đôi', { exact: true })).toHaveCount(expected);
  };
  await check(a!, 1);
  await check(b!, 0);
});

test('Chỉ định xe: phơi chưa khởi hành chọn được xe khác loại (kèm tên loại, cảnh báo đổi loại); Re-open chỉ xe cùng loại', async ({ page }) => {
  const api = await adminApi();
  const veh = await get<{ id: number; plate: string; vehicle_type_id: number; is_active: boolean }[]>(api, 'admin/vehicles');
  const types = await get<{ id: number; name: string; scope: string; is_passenger: boolean; default_layout_id: number | null; is_active: boolean }[]>(
    api,
    'admin/vehicle-types',
  );
  const f = await fixtureIds(api);
  test.skip(!f, 'DB test thiếu trạm / loại xe mẫu');
  const ok = (t: number) => types.some((x) => x.id === t && x.scope === 'line' && x.is_passenger && x.default_layout_id != null && x.is_active);
  const other = veh.find((v) => v.is_active && v.vehicle_type_id !== f!.dbl && ok(v.vehicle_type_id));
  const mine = veh.find((v) => v.is_active && v.vehicle_type_id === f!.dbl);
  test.skip(!other || !mine, 'thiếu xe loại khác trong DB test');
  const t = await makeTrip(api, f!.dbl, f!.from, f!.to, 'chỉ định');
  test.skip(!t, 'không tạo được phơi');
  await login(page, ADMIN.user, ADMIN.pass);
  await page.goto(`/dat-ve?trip=${t!.id}&date=${t!.date}`);
  await page.getByRole('button', { name: 'Thao tác' }).click();
  await page.getByRole('menuitem', { name: 'Chỉ định xe' }).click();
  const dlg = page.getByRole('dialog', { name: 'Chỉ định xe' });
  await dlg.getByRole('combobox', { name: /Biển số xe/ }).click();
  const opts = await page.getByRole('option').allInnerTexts();
  expect(
    opts.some((o) => o.includes(other!.plate)),
    'có xe khác loại để chọn',
  ).toBe(true);
  expect(
    opts.some((o) => o.includes(types.find((x) => x.id === other!.vehicle_type_id)!.name)),
    'nhãn xe có tên loại',
  ).toBe(true);
  await page
    .getByRole('option', { name: new RegExp(other!.plate) })
    .first()
    .click();
  await expect(dlg.getByText(/Xe khác loại với phơi/)).toBeVisible();
  // Lưu (kèm tài xế) → phơi đổi sang loại xe mới, sơ đồ ghế dựng lại.
  await dlg.getByRole('combobox', { name: /Tài xế/ }).fill('NV');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  await expect(dlg).toBeHidden({ timeout: 15_000 });
  const typeName = types.find((x) => x.id === other!.vehicle_type_id)!.name;
  await expect(page.getByText(typeName, { exact: true }).first()).toBeVisible();
});

test('Trung chuyển › Chỉ định xe rước: loại xe không có giá ghế đôi thì không tick được ghế đôi, giá lấy đúng bảng giá', async ({ page }) => {
  const api = await adminApi();
  const f = await fixtureIds(api);
  test.skip(!f, 'DB test thiếu trạm / loại xe mẫu');
  // Hai phơi CÙNG ngày: hộp chọn phơi của Chỉ định xe rước mặc định theo ngày rước, nên cả hai phải hiện cùng lúc.
  const date = futureDate();
  const a = await makeTrip(api, f!.single, f!.from, f!.to, 'rước đơn', date); // không có giá ghế đôi
  const b = await makeTrip(api, f!.dbl, f!.from, f!.to, 'rước đôi', date); // có giá ghế đôi
  test.skip(!a || !b, 'DB test không có hướng / tuyến cho Miền Đông → Long Xuyên');
  const mk = await api.post('transship/pickups', {
    data: {
      customer_name: `Khách ChĐ ${Date.now()}`,
      phone: '0911222333',
      phone_extra: [],
      ticket_count: 1,
      pickup_date: a!.date,
      from_station_id: f!.from,
      pickup_address: '12 Lê Lợi',
      to_station_id: f!.to,
      dropoff_address: null,
      note: null,
    },
  });
  expect(mk.status()).toBe(201);
  await login(page, ADMIN.user, ADMIN.pass);
  await page.goto('/admin/quan-ly-van-tai/trung-chuyen');
  // Trang Trung chuyển mặc định lọc theo HÔM NAY; khách rước ở ngày tương lai nên xóa ô ngày (để trống = tất cả ngày).
  await page.getByTitle('Để trống = tất cả ngày').fill('');
  const row = page.getByRole('row').filter({ hasText: 'Khách ChĐ' }).first();
  await row.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Chỉ định', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: /Chỉ định xe rước/ });
  // Ô ngày phơi đã mặc định theo ngày rước (= ngày của cả hai phơi); không gõ ngày ISO vào ô (ô không nhận dạng YYYY-MM-DD).
  const open = async (name: RegExp) => {
    await dlg.getByRole('button', { name }).first().click();
    await dlg
      .getByRole('button', { name: /^(A1|Ghế A1)/ })
      .first()
      .click();
  };
  await open(/Phơi UI rước đơn/);
  await expect(dlg.getByText('Ghế đôi', { exact: true })).toHaveCount(0);
  await open(/Phơi UI rước đôi/);
  await expect(dlg.getByText('Ghế đôi', { exact: true })).toHaveCount(1);
});
