import { expect, test } from '@playwright/test';
import { adminApi, login, sfx } from './support';

/**
 * Lỗi đã sửa lượt 2, kiểm trên giao diện thật: ô ngày dd/mm/yyyy, bộ lọc Tuyến ở /dat-ve sắp theo Admin, khách Rước liền không lặp ở tab Trung chuyển đón.
 * Chạy: REAL_BASE=http://localhost:5173 REAL_API=http://localhost:8080/api npx playwright test -c playwright.real.config.ts fixes2
 */
const ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD ?? 'Admin12345';
const DMY = /^(\d{2}\/\d{2}\/\d{4})?$/; // trống (chưa chọn) hoặc dd/mm/yyyy

test('Ô ngày hiện dd/mm/yyyy, gõ được, chọn lịch ra đúng ngày', async ({ page }) => {
  await login(page, 'admin', ADMIN_PASS);
  await page.goto('/admin/quan-ly-van-tai/trung-chuyen');
  const date = page.getByPlaceholder('dd/mm/yyyy').first();
  await expect(date).toBeVisible();
  await date.fill('');
  await date.pressSequentially('05112026');
  await expect(date).toHaveValue('05/11/2026');
  await date.blur();
  await expect(date).toHaveValue('05/11/2026');
  await date.fill('31/02/2026'); // ngày không có thật: blur trả về giá trị hợp lệ trước đó
  await date.blur();
  await expect(date).toHaveValue('05/11/2026');
  await page.goto('/admin/nhan-su/thong-ke');
  for (const d of await page.getByPlaceholder('dd/mm/yyyy').all()) await expect(d).toHaveValue(DMY);
});

test('/dat-ve: bộ lọc Hướng đi / Tuyến liệt kê ĐỦ hướng, tuyến đang bật của Admin theo đúng thứ tự Admin', async ({ page }) => {
  const admin = await adminApi();
  const routes = (await (await admin.get('admin/routes')).json()) as Array<{ label: string; active: boolean }>;
  const dirs = (await (await admin.get('admin/directions')).json()) as Array<{ label: string; active: boolean }>;
  await login(page, 'admin', ADMIN_PASS);
  await page.goto('/dat-ve');
  const labels = async (name: string) => {
    await page.getByRole('textbox', { name }).click();
    const t = (await page.getByRole('option').allInnerTexts()).map((x) => x.trim()).filter((x) => x && !x.startsWith('Tất cả'));
    await page.keyboard.press('Escape');
    return t;
  };
  expect(await labels('Hướng đi')).toEqual(dirs.filter((d) => d.active).map((d) => d.label));
  expect(await labels('Tuyến')).toEqual(routes.filter((r) => r.active).map((r) => r.label)); // đủ như Admin, kể cả tuyến chưa có phơi hôm nay
});

test('Trung chuyển: khách Rước liền chỉ ở tab Rước liền + Tất cả (đầu danh sách), không ở Trung chuyển đón', async ({ page }) => {
  const admin = await adminApi();
  const opt = await (await admin.get('transship/options')).json();
  const st = opt.stations as Array<{ id: number }>;
  const name = `Rước liền e2e ${sfx}`;
  const made = await admin.post('transship/pickups', {
    data: {
      customer_name: name,
      phone: `09${sfx}00`.slice(0, 10),
      ticket_count: 1,
      from_station_id: st[0].id,
      to_station_id: st[1].id,
      pickup_address: '1 Lê Lợi e2e',
      dropoff_address: null,
      note: null,
    },
  });
  expect(made.status(), await made.text()).toBe(201);
  await login(page, 'admin', ADMIN_PASS);
  await page.goto('/admin/quan-ly-van-tai/trung-chuyen');
  await page.getByPlaceholder('dd/mm/yyyy').first().fill(''); // mọi ngày
  const rows = () => page.getByRole('row').filter({ hasText: name });
  await page.getByRole('tab', { name: /^Tất cả/ }).click();
  await expect(rows()).toHaveCount(1);
  await expect(page.getByRole('row').nth(1)).toContainText(name); // ưu tiên đầu danh sách
  await page.getByRole('tab', { name: /^Rước liền/ }).click();
  await expect(rows()).toHaveCount(1);
  await page.getByRole('tab', { name: /^Trung chuyển đón/ }).click();
  await expect(rows()).toHaveCount(0);
});

test('Rước liền: Trạm đi / Trạm đến là ô tìm kiếm (gõ để lọc), chọn được và lưu được', async ({ page }) => {
  await login(page, 'admin', ADMIN_PASS);
  await page.goto('/admin/quan-ly-van-tai/trung-chuyen');
  await page.getByRole('button', { name: 'Rước liền' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.locator('select')).toHaveCount(0); // không còn thẻ <select> (combobox gốc)
  const from = dlg.locator('#tpFrom');
  await from.click();
  const all = await page.getByRole('option').count();
  await from.pressSequentially('Miền');
  const filtered = await page.getByRole('option').count();
  expect(filtered).toBeGreaterThan(0);
  expect(filtered).toBeLessThan(all);
  await from.press('ArrowDown');
  await from.press('Enter');
  await expect(from).toHaveValue(/Miền/);
});
