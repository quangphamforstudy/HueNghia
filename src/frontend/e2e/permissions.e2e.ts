import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { permissionData, rootSession, session } from './support/fixtures';

/**
 * F1 — phân quyền theo trang (menu, route, trang vào) và trần ủy quyền của nhân sự.
 * A = trưởng nhân sự (user-a, NV010), được cấp sell_ticket + book_ticket cho người khác.
 */

const FORBIDDEN = 'Không có quyền truy cập';
const sidebar = (page: Page) => page.locator('nav[aria-label="Menu quản trị"]');
// grantable = quyền được phép cấp của loại "Trưởng nhân sự" (backend trả sẵn trong phiên, C2).
const HR = session('user-a', ['manage_hr', 'view_staff_stats'], { grantable: ['sell_ticket', 'book_ticket'] });

async function openAs(page: Page, sess: unknown, path: string) {
  const api = await mockApi(page, permissionData(sess));
  await gotoReady(page, path);
  return api;
}

test.describe('phân quyền theo trang', () => {
  test('chỉ có manage_stations: vào thẳng Trạm xe, menu chỉ có Trạm xe; gõ URL Tài khoản → 403', async ({ page }) => {
    await openAs(page, session('user-b', ['manage_stations']), '/');
    await expect(page).toHaveURL(/\/admin\/quan-ly-van-tai\/tram-xe$/);
    await expect(sidebar(page)).toContainText('Trạm xe');
    for (const hidden of ['Dashboard', 'Tuyến xe', 'Tài khoản', 'Quản lý nhân viên', 'Kế toán']) await expect(sidebar(page)).not.toContainText(hidden);
    await gotoReady(page, '/admin/nhan-su/tai-khoan');
    await expect(page.getByText(FORBIDDEN)).toBeVisible();
    await expect(sidebar(page)).toBeVisible();
    await page.getByRole('link', { name: 'Về trang được phép' }).click();
    await expect(page).toHaveURL(/\/tram-xe$/);
  });

  test('không có quyền trang admin nào: trang chủ báo chưa được cấp quyền; /admin → 403', async ({ page }) => {
    // change_price không mở trang nào (sell_ticket nay vào được màn Đặt vé /dat-ve — ERD_DatVe B16).
    await openAs(page, session('user-c', ['change_price']), '/');
    await expect(page.getByText('chưa được cấp quyền')).toBeVisible();
    await gotoReady(page, '/admin');
    await expect(page.getByText(FORBIDDEN)).toBeVisible();
  });

  test('admin gốc: menu đầy đủ như cũ, vào được mọi trang', async ({ page }) => {
    await openAs(page, rootSession(), '/');
    await expect(page).toHaveURL(/\/admin\/nhan-su\/nhan-vien$/);
    for (const item of ['Dashboard', 'Trạm xe', 'Tài khoản', 'Cấu hình nhân sự', 'Kế toán']) await expect(sidebar(page)).toContainText(item);
    await gotoReady(page, '/admin/nhan-su/tai-khoan');
    await expect(page.getByText(FORBIDDEN)).toHaveCount(0);
  });

  test('A (manage_hr + view_staff_stats): vào Cấu hình nhân sự, menu đúng 3 mục nhân sự', async ({ page }) => {
    await openAs(page, HR, '/');
    await expect(page).toHaveURL(/\/admin\/nhan-su\/cau-hinh$/);
    for (const item of ['Cấu hình nhân sự', 'Quản lý nhân viên', 'Thống kê nhân sự']) await expect(sidebar(page)).toContainText(item);
    for (const hidden of ['Tài khoản', 'Trạm xe', 'Dashboard']) await expect(sidebar(page)).not.toContainText(hidden);
  });
});

test.describe('trần ủy quyền — Cấu hình nhân sự', () => {
  test('loại nhóm nhân sự: A chỉ "Xem", modal chỉ đọc', async ({ page }) => {
    await openAs(page, HR, '/admin/nhan-su/cau-hinh');
    await expect(page.getByText('Loại nhóm nhân sự chỉ xem')).toBeVisible();
    await page.locator('tr', { hasText: 'Trưởng nhân sự' }).locator('[aria-haspopup="menu"]').click();
    await expect(page.getByRole('menuitem', { name: 'Sửa' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Ngừng dùng' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Xem' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.locator('button[type="submit"]')).toHaveCount(0);
    await expect(dlg.getByLabel('Quản lý nhân sự', { exact: true })).toBeChecked();
    await expect(dlg.getByLabel('Quản lý nhân sự', { exact: true })).toBeDisabled();
  });

  test('A thêm loại thường: không có ô "Loại nhân sự"; quyền ngoài trần khoá; chỉ gửi quyền trong trần', async ({ page }) => {
    const api = await openAs(page, HR, '/admin/nhan-su/cau-hinh');
    await page.getByRole('button', { name: 'Thêm loại nhân viên' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible(); // form phải mở (trước đây test kiểm "không có ô X" khi form chưa mở → pass nhầm rồi fail ở bước sau)
    await expect(dlg.getByText('Loại nhân sự (nhóm được bảo vệ)')).toHaveCount(0);
    await expect(dlg.getByLabel('Quản lý nhân sự', { exact: true })).toHaveCount(0);
    await expect(dlg.getByLabel('Bán vé', { exact: true })).toBeEnabled();
    await expect(dlg.getByLabel('Xem sổ', { exact: true })).toBeDisabled();
    await expect(dlg.getByLabel('In phơi', { exact: true })).toBeDisabled();
    await dlg.getByLabel('Chọn cả nhóm Vé & ghế').check(); // chọn cả nhóm chỉ lấy ô được phép
    await expect(dlg.getByLabel('Chọn cả nhóm Kế toán')).toBeDisabled();
    await page.locator('#etName').fill('Bán vé mới');
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const post = api.writes.find((w) => w.method === 'POST' && w.path === '/admin/employee-types');
    expect(((post?.body as { permissions: string[] }).permissions ?? []).sort()).toEqual(['book_ticket', 'sell_ticket']);
  });

  test('A sửa loại thường có quyền cũ ngoài trần: quyền cũ bỏ được, quyền mới ngoài trần vẫn khoá', async ({ page }) => {
    const api = await openAs(page, HR, '/admin/nhan-su/cau-hinh');
    await rowMenu(page, 'Bán và in phơi', 'Sửa');
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg.getByLabel('In phơi', { exact: true })).toBeChecked();
    await expect(dlg.getByLabel('In phơi', { exact: true })).toBeEnabled();
    await expect(dlg.getByLabel('Xem sổ', { exact: true })).toBeDisabled();
    await dlg.getByLabel('In phơi', { exact: true }).uncheck();
    await dlg.getByRole('button', { name: 'Lưu' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const patch = api.writes.find((w) => w.method === 'PATCH' && w.path === '/admin/employee-types/6');
    expect((patch?.body as { permissions: string[] }).permissions).toEqual(['sell_ticket']);
  });
});

test.describe('trần ủy quyền + nhóm được bảo vệ — Quản lý nhân viên', () => {
  const typeOptions = (page: Page) =>
    page
      .locator('#emType option')
      .evaluateAll((els) => Object.fromEntries((els as HTMLOptionElement[]).filter((e) => e.value).map((e) => [e.textContent!.split(' — ')[0], e.disabled])));

  test('A gán loại: chỉ quyền MỚI THÊM bị xét; loại ít quyền hơn luôn được; loại nhóm nhân sự bị khoá', async ({ page }) => {
    await openAs(page, HR, '/admin/nhan-su/nhan-vien');
    await rowMenu(page, 'NV001', 'Sửa hồ sơ'); // đang là Phòng vé (sell_ticket)
    expect(await typeOptions(page)).toEqual({ 'Tài xế': false, 'Phòng vé': false, 'Kế toán': true, 'Trưởng nhân sự': true, 'Bán và in phơi': true });
    await page.getByRole('dialog').getByRole('button', { name: 'Huỷ' }).click();

    await rowMenu(page, 'NV002', 'Sửa hồ sơ'); // đang là Bán và in phơi (sell_ticket + print_trip)
    expect(await typeOptions(page)).toMatchObject({ 'Phòng vé': false, 'Tài xế': false, 'Bán và in phơi': false, 'Kế toán': true });
    await page.getByRole('dialog').getByRole('button', { name: 'Huỷ' }).click();

    await page.getByRole('button', { name: 'Thêm nhân viên mới' }).click(); // gán lần đầu: xét toàn bộ quyền
    expect(await typeOptions(page)).toMatchObject({ 'Phòng vé': false, 'Bán và in phơi': true });
  });

  test('A: hồ sơ của mình và hồ sơ nhóm nhân sự không có Sửa / Đổi trạng thái', async ({ page }) => {
    await openAs(page, HR, '/admin/nhan-su/nhan-vien');
    const actions = (code: string) => page.locator('tr', { hasText: code }).locator('td').last();
    await expect(actions('NV010')).toContainText('Hồ sơ của bạn');
    await expect(actions('NV011')).toContainText('Chỉ admin gốc');
    await expect(actions('NV001').locator('[aria-haspopup="menu"]')).toHaveCount(1);
  });

  test('admin gốc: sửa được hồ sơ nhóm nhân sự', async ({ page }) => {
    await openAs(page, rootSession(), '/admin/nhan-su/nhan-vien');
    await expect(page.locator('tr', { hasText: 'NV011' }).locator('[aria-haspopup="menu"]')).toHaveCount(1);
  });
});
