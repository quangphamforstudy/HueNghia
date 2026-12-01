import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession, session } from './support/fixtures';

/**
 * C18 — lơ xe quét QR vé lên xe (/quet-ve): POST /booking/boarding/scan { qr_text }, quét lại → 409 ALREADY_BOARDED, bấm nhầm → undo
 * (khóa undo_boarding; nhân viên bán vé KHÔNG có nút bỏ xác nhận). Camera cần thiết bị thật nên test đi đường nhập tay / máy quét cầm tay.
 */

const PAGE = '/quet-ve';
const QR = 'HN1|{"t":"SGCD-009","s":"A3","n":"Lê Thị Chỉ Định"}|0000000000000000';
const RESULT = {
  ticket_no: 'SGCD-009',
  seat_code: 'A3',
  customer_name: 'Lê Thị Chỉ Định',
  trip_name: 'Bến xe Miền Đông - Bến xe Châu Đốc',
  depart_date: '2026-11-15',
  depart_time: '07:30:00',
  boarded_at: '2026-11-15T00:35:00.000Z',
};
const lơ = (extra: string[] = []) => session('lo-xe', ['scan_boarding', ...extra]);

const submitQr = async (page: import('@playwright/test').Page, qr = QR) => {
  await page.locator('#bdQr').fill(qr);
  await page.getByRole('button', { name: 'Xác nhận lên xe' }).click();
};

test('quét thành công: gửi nguyên văn qr_text, hiện ghế / vé / khách / chuyến; không có quyền hoàn tác thì không có nút', async ({ page }) => {
  const api = await mockApi(page, { '/auth/session': lơ() }, { onWrite: () => ({ status: 200, body: RESULT }) });
  await gotoReady(page, PAGE);
  await submitQr(page);

  const result = page.getByRole('status');
  await expect(result).toContainText('Đã xác nhận lên xe');
  await expect(result).toContainText('Ghế A3');
  await expect(result).toContainText('SGCD-009 · Lê Thị Chỉ Định');
  await expect(result).toContainText('Bến xe Miền Đông - Bến xe Châu Đốc');
  await expect(result).toContainText('15/11/2026 07:30');
  await expect(page.getByRole('button', { name: /Hoàn tác/ })).toHaveCount(0);
  expect(api.writes).toEqual([{ method: 'POST', path: '/booking/boarding/scan', body: { qr_text: QR } }]);
  await expect(page.locator('#bdQr')).toHaveValue(''); // sẵn sàng quét vé kế tiếp
});

test('quét lại vé đã lên xe (409 ALREADY_BOARDED): cảnh báo vàng kèm câu của backend, không phải lỗi đỏ', async ({ page }) => {
  await mockApi(
    page,
    { '/auth/session': lơ() },
    { onWrite: () => ({ status: 409, body: { error: { code: 'ALREADY_BOARDED', message: 'Vé SGCD-009 (ghế A3) đã lên xe lúc 07:35.' } } }) },
  );
  await gotoReady(page, PAGE);
  await submitQr(page);
  await expect(page.getByRole('status')).toContainText('Vé này đã lên xe');
  await expect(page.getByRole('status')).toContainText('Vé SGCD-009 (ghế A3) đã lên xe lúc 07:35.');
});

test('không phải tài xế / phụ xe của phơi (403): báo lỗi của backend', async ({ page }) => {
  await mockApi(
    page,
    { '/auth/session': lơ() },
    { onWrite: () => ({ status: 403, body: { error: { code: 'FORBIDDEN', message: 'Chỉ tài xế hoặc phụ xe của phơi này mới quét được.' } } }) },
  );
  await gotoReady(page, PAGE);
  await submitQr(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Không xác nhận được' })).toContainText('Chỉ tài xế hoặc phụ xe của phơi này mới quét được.');
});

test('có undo_boarding: Hoàn tác gửi POST /booking/boarding/undo với cùng qr_text và báo vé chưa lên xe', async ({ page }) => {
  const api = await mockApi(
    page,
    { '/auth/session': lơ(['undo_boarding']) },
    { onWrite: (w) => ({ status: 200, body: w.path.endsWith('/undo') ? { ...RESULT, boarded_at: null } : RESULT }) },
  );
  await gotoReady(page, PAGE);
  await submitQr(page);
  await expect(page.getByRole('status')).toContainText('Đã xác nhận lên xe');
  await page.getByRole('button', { name: 'Hoàn tác (quét nhầm)' }).click();
  await expect(page.getByRole('status')).toContainText('Đã hoàn tác');
  await expect(page.getByRole('button', { name: /Hoàn tác/ })).toHaveCount(0);
  expect(api.writes.map((w) => `${w.path} ${JSON.stringify(w.body)}`)).toEqual([
    `/booking/boarding/scan ${JSON.stringify({ qr_text: QR })}`,
    `/booking/boarding/undo ${JSON.stringify({ qr_text: QR })}`,
  ]);
});

test('lơ xe chỉ có scan_boarding: đăng nhập vào thẳng trang quét', async ({ page }) => {
  await mockApi(page, { '/auth/session': lơ() });
  await gotoReady(page, '/');
  await expect(page).toHaveURL(/\/quet-ve$/);
  await expect(page.getByRole('heading', { name: 'Quét vé lên xe' })).toBeVisible();
});

test('không có scan_boarding: trang quét báo không có quyền; admin gốc vào được và thấy mục menu', async ({ page }) => {
  await mockApi(page, { '/auth/session': session('nv', ['sell_ticket']) });
  await gotoReady(page, PAGE);
  await expect(page.getByText('Không có quyền truy cập')).toBeVisible();

  await mockApi(page, { '/auth/session': rootSession() });
  await gotoReady(page, '/admin/quan-ly-van-tai/tram-xe');
  await expect(page.locator('nav[aria-label="Menu quản trị"]')).toContainText('Quét vé lên xe');
});
