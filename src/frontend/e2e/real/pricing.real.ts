import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ADMIN_PASSWORD, PRICING, adminApi, clearFrames, createActor, login } from './support';

/**
 * Quản lý giá trên STACK THẬT: UI → backend → DB đã seed (khung mẫu lấy từ dữ liệu giả của frontend).
 * Dữ liệu thử nằm ở tuyến "Bình Dương - Tân Châu" (không có khung mẫu), dọn trước và sau bài.
 */
const ROUTE = 'Bình Dương - Tân Châu';
const ROUTE2 = 'Sài Gòn - Tân Châu';
const VT = 'Ghế ngồi 45 chỗ';
const SEARCH = 'Tên tuyến, mã, trạm, loại xe...';
const row = (page: Page, route = ROUTE) => page.locator('tbody tr', { hasText: route });
const toast = (page: Page, text: string | RegExp) => expect(page.getByText(text).first()).toBeVisible();

async function openPricing(page: Page) {
  await page.goto(PRICING);
  await expect(page.getByRole('button', { name: '+ Thêm khung giá' })).toBeVisible();
  await expect(page.locator('tbody tr').first()).toBeVisible();
}

async function addFrame(page: Page, route: string, price: string, dbl = '') {
  await page.getByRole('button', { name: '+ Thêm khung giá' }).click();
  const dlg = page.getByRole('dialog', { name: 'Thêm khung giá' });
  await dlg.locator('#pfRoute').click();
  await page.getByRole('option', { name: route }).click();
  await dlg.getByRole('checkbox', { name: VT }).check();
  await dlg.getByLabel(`Giá ghế đơn — ${VT}`).fill(price);
  if (dbl) await dlg.getByLabel(`Giá ghế đôi — ${VT}`).fill(dbl);
  await dlg.getByRole('button', { name: 'Lưu' }).click();
  return dlg;
}

async function addStation(page: Page, which: 'đi' | 'đến', station: string, nth = 0) {
  await row(page)
    .nth(nth)
    .getByRole('button', { name: `Thêm điểm ${which}` })
    .click();
  const dlg = page.getByRole('dialog', { name: new RegExp(`Thêm điểm ${which}`) });
  await dlg.getByRole('checkbox', { name: station }).check();
  await dlg.getByRole('button', { name: 'Thêm', exact: true }).click();
  return dlg;
}

async function rowMenu(page: Page, item: 'Sửa' | 'Xoá', nth = 0) {
  // Cột Thao tác là td thứ 7 (STT, Tuyến, Loại xe, Điểm đi, Điểm đến, Cập nhật — ẩn dưới 1440px nhưng vẫn nằm trong DOM —, Thao tác).
  await row(page).nth(nth).locator('td').nth(6).getByRole('button').click();
  await page.getByRole('menuitem', { name: item }).click();
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => clearFrames(ROUTE));
test.afterAll(async () => clearFrames(ROUTE));

test.describe('admin gốc', () => {
  test.beforeEach(async ({ page }) => {
    await login(page, 'admin', ADMIN_PASSWORD);
    await openPricing(page);
  });

  test('hiện khung mẫu từ DB: giá đơn / đôi, giá chờ áp, trạm', async ({ page }) => {
    const sg = row(page, 'Sài Gòn - Long Xuyên').first();
    await expect(sg).toContainText('250.000đ');
    await expect(sg).toContainText('450.000đ');
    await expect(sg).toContainText('230.000đ');
    await expect(sg).toContainText('Bến xe Miền Đông');
    await expect(sg).toContainText('Bến xe Long Xuyên');
    await expect(row(page, ROUTE2)).toContainText('280.000đ');
    await expect(row(page, ROUTE2)).toContainText('chờ áp');
  });

  test('tìm kiếm và đặt lại bộ lọc', async ({ page }) => {
    await page.getByPlaceholder(SEARCH).fill('Tân Châu');
    await expect(row(page, ROUTE2)).toBeVisible();
    await expect(row(page, 'Sài Gòn - Long Xuyên')).toHaveCount(0);
    await page.getByPlaceholder(SEARCH).fill('không-có-gì-khớp-xyz');
    await expect(page.getByText('Không tìm thấy khung giá phù hợp.')).toBeVisible();
    await page.getByRole('button', { name: 'Đặt lại' }).click();
    await expect(row(page, 'Sài Gòn - Long Xuyên').first()).toBeVisible();
  });

  test('form thêm: thiếu loại xe / thiếu giá → báo lỗi, không lưu', async ({ page }) => {
    await page.getByRole('button', { name: '+ Thêm khung giá' }).click();
    const dlg = page.getByRole('dialog', { name: 'Thêm khung giá' });
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await expect(dlg.getByText('Chọn ít nhất 1 loại xe.')).toBeVisible();
    await dlg.getByRole('checkbox', { name: VT }).check();
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await expect(dlg.getByText(/Nhập giá ghế đơn/)).toBeVisible();
    // Ô giá nhập theo NGHÌN đồng (ThousandField) nên không còn giá lẻ để báo lỗi; chỉ gõ giá để form có thay đổi chưa lưu.
    await dlg.getByLabel(`Giá ghế đơn — ${VT}`).fill('99');
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await expect(dlg.getByText('Có thay đổi chưa lưu. Đóng và bỏ các thay đổi?')).toBeVisible(); // form đã sửa → hỏi trước khi bỏ
    await dlg.getByRole('button', { name: 'Bỏ thay đổi' }).click();
    await expect(dlg).toHaveCount(0);
  });

  test('thêm khung → giá chờ → thêm điểm đi/đến → giá vào cặp → F5 còn → sửa giá → xoá', async ({ page }) => {
    await addFrame(page, ROUTE, '99', '180');
    await toast(page, /Đã thêm khung giá/);
    await expect(row(page)).toContainText('99.000đ');
    await expect(row(page)).toContainText('180.000đ');
    await expect(row(page)).toContainText('chờ áp');

    await addStation(page, 'đi', 'Bến xe Bình Dương');
    await toast(page, /Đã thêm 1 trạm đi/);
    await expect(row(page)).toContainText('chờ áp'); // chưa có điểm đến → vẫn là giá chờ
    await addStation(page, 'đến', 'Bến xe Tân Châu');
    await toast(page, /Đã thêm 1 trạm đến/);
    await expect(row(page)).toContainText('99.000đ');
    await expect(row(page)).not.toContainText('chờ áp'); // đủ đi + đến → giá đã ghi vào cặp

    await page.reload();
    await expect(row(page)).toContainText('99.000đ');
    await expect(row(page)).toContainText('Bến xe Bình Dương');

    await rowMenu(page, 'Sửa');
    const dlg = page.getByRole('dialog', { name: 'Sửa khung giá' });
    await dlg.getByLabel(`Giá ghế đơn — ${VT}`).fill('105');
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await toast(page, 'Đã lưu khung giá.');
    await expect(row(page)).toContainText('105.000đ');

    await rowMenu(page, 'Xoá');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Xoá|Xóa/ })
      .last()
      .click();
    await expect(row(page)).toHaveCount(0);
  });

  test('trùng cặp + loại xe với khung khác → báo lỗi ngay trong modal, khung cũ giữ nguyên giá', async ({ page }) => {
    // Khung 1 giữ cặp BD→TC (qua API cho nhanh); khung 2 tạo bằng UI rồi cố lấy cùng cặp.
    const api = await adminApi();
    const routes = await (await api.get('admin/routes')).json();
    const rid = routes.find((r: { label: string }) => r.label === ROUTE).id;
    const st = await (await api.get('admin/stations')).json();
    const id = (n: string) => st.find((s: { name: string }) => s.name === n).id;
    const vehicles = [{ vehicle_type: VT, price: 50000, double_seat_price: 0 }];
    const f1 = await (await api.post('admin/price-frames', { data: { route_id: rid, vehicles } })).json();
    await api.patch(`admin/price-frames/${rid}/${f1.frame_id}`, {
      data: { from_station_ids: [id('Bến xe Bình Dương')], to_station_ids: [id('Bến xe Tân Châu')], vehicles },
    });
    await api.dispose();

    await page.reload();
    await addFrame(page, ROUTE, '60');
    await toast(page, /Đã thêm khung giá/);
    await expect(row(page)).toHaveCount(2);
    await addStation(page, 'đi', 'Bến xe Bình Dương', 1);
    await toast(page, /Đã thêm 1 trạm đi/); // chưa có điểm đến → chưa có cặp → chưa trùng
    const dlg = await addStation(page, 'đến', 'Bến xe Tân Châu', 1);
    await expect(dlg.getByText(/đã thuộc khung giá của tuyến/)).toBeVisible();
    await page.getByRole('button', { name: 'Huỷ' }).click();
    await expect(row(page).first()).toContainText('50.000đ');
  });

  test('chọn nhiều + xoá hàng loạt; khung mẫu không bị xoá nhầm', async ({ page }) => {
    await page.getByPlaceholder(SEARCH).fill('Bình Dương');
    await expect(row(page).first()).toBeVisible();
    await page.getByRole('checkbox', { name: 'Chọn tất cả trong trang' }).check();
    await expect(page.getByText(/Đã chọn \d+ khung giá/)).toBeVisible();
    await page.getByRole('button', { name: 'Xoá các khung giá đã chọn' }).click();
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /Xoá|Xóa/ })
      .last()
      .click();
    await expect(row(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Đặt lại' }).click();
    await expect(row(page, 'Sài Gòn - Long Xuyên').first()).toBeVisible();
  });
});

test.describe('phân quyền trên giao diện', () => {
  test('user chỉ có manage_prices: vào được trang, thấy dữ liệu, thêm được khung', async ({ page }) => {
    const u = await createActor('A', ['manage_prices']);
    await login(page, u.username, u.password);
    await openPricing(page);
    await expect(row(page, 'Sài Gòn - Long Xuyên').first()).toContainText('250.000đ');
    await addFrame(page, ROUTE, '70');
    await toast(page, /Đã thêm khung giá/);
    await expect(row(page)).toContainText('70.000đ');
    await clearFrames(ROUTE);
  });

  test('user không có manage_prices (sell_ticket): trang giá bị chặn', async ({ page }) => {
    const u = await createActor('B', ['sell_ticket']);
    await login(page, u.username, u.password);
    await page.goto(PRICING);
    await expect(page.getByRole('button', { name: '+ Thêm khung giá' })).toHaveCount(0);
    await expect(page.getByText('Chưa có khung giá nào')).toHaveCount(0);
    await expect(page.locator('tbody tr', { hasText: 'Sài Gòn - Long Xuyên' })).toHaveCount(0);
  });

  test('chưa đăng nhập: chuyển về /login', async ({ page }) => {
    await page.goto(PRICING);
    await expect(page).toHaveURL(/\/login/);
  });
});
