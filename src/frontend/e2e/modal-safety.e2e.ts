import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi, rowMenu } from './support/api';
import { rootSession, staffData } from './support/fixtures';

/** R1 — đóng modal an toàn: đang lưu không đóng, form đã sửa thì hỏi lại, chỉ modal trên cùng xử lý Esc. */

const DISCARD = 'Có thay đổi chưa lưu';

async function openStaffEditor(page: Page, opts: { holdWrites?: boolean } = {}) {
  const api = await mockApi(page, staffData(), opts);
  await gotoReady(page, '/admin/nhan-su/nhan-vien');
  await rowMenu(page, 'NV001', 'Sửa hồ sơ');
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  return { api, dlg };
}

const clickBackdrop = (page: Page) => page.mouse.click(5, 5); // nền mờ, modal nằm giữa màn hình

test('chưa sửa gì → Esc đóng ngay', async ({ page }) => {
  await openStaffEditor(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('đã sửa → Esc / bấm nền hỏi lại; câu hỏi hiện trong khung nhìn; Esc quay lại sửa; "Bỏ thay đổi" mới đóng', async ({ page }) => {
  const { dlg } = await openStaffEditor(page);
  await page.locator('#emName').fill('Tên Đang Sửa');
  await page.keyboard.press('Escape');
  await expect(dlg).toContainText(DISCARD);
  const keep = dlg.getByRole('button', { name: 'Tiếp tục sửa' });
  await expect(keep).toBeFocused();
  await expect(keep).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(dlg).not.toContainText(DISCARD);
  await expect(page.locator('#emName')).toHaveValue('Tên Đang Sửa');
  await clickBackdrop(page);
  await expect(dlg).toContainText(DISCARD);
  await dlg.getByRole('button', { name: 'Bỏ thay đổi' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('đã sửa → Huỷ hỏi lại; "Tiếp tục sửa" giữ nguyên form và KHÔNG gửi dữ liệu', async ({ page }) => {
  const { api, dlg } = await openStaffEditor(page);
  await page.locator('#emPhone').fill('0900000000');
  await dlg.getByRole('button', { name: 'Huỷ' }).click();
  await expect(dlg).toContainText(DISCARD);
  await dlg.getByRole('button', { name: 'Tiếp tục sửa' }).click();
  await page.waitForTimeout(500); // lỗi cũ: React dùng lại nút làm submit → form tự gửi sau click
  expect(api.writes).toEqual([]);
  await expect(dlg).toBeVisible();
  await expect(dlg).not.toContainText(DISCARD);
  await expect(page.locator('#emPhone')).toHaveValue('0900000000');
});

test('đang lưu → Esc / bấm nền không đóng, Huỷ bị khoá; lưu xong mới đóng', async ({ page }) => {
  const { api, dlg } = await openStaffEditor(page, { holdWrites: true });
  await dlg.getByRole('button', { name: 'Lưu thông tin' }).click();
  await expect(dlg.getByRole('button', { name: 'Đang lưu...' })).toBeVisible();
  await page.keyboard.press('Escape');
  await clickBackdrop(page);
  await expect(dlg.getByRole('button', { name: 'Huỷ' })).toBeDisabled();
  await expect(dlg).toBeVisible();
  await expect(dlg).not.toContainText(DISCARD);
  await api.releaseWrites();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu nhân viên' })).toBeVisible();
});

test.describe('Sơ đồ ghế — thay đổi không qua ô nhập', () => {
  const seats = [1, 2, 3, 4].map((i) => ({ seat_code: `A0${i}`, floor: 1, sort_order: i, label: null, is_hidden: false }));
  async function openLayout(page: Page) {
    await mockApi(page, {
      '/auth/session': rootSession(),
      '/admin/seat-layouts': [
        {
          id: 1,
          name: 'Sơ đồ thử',
          description: null,
          is_double_deck: false,
          cols_per_row: 2,
          driver_seat_label: null,
          is_active: true,
          deleted_at: null,
          seats,
        },
      ],
      '/admin/vehicle-types': [],
      '/admin/vehicles': [],
    });
    await gotoReady(page, '/admin/thiet-lap-van-tai/so-do-ghe');
    await page.getByRole('button', { name: 'Sửa / Vẽ sơ đồ' }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    return dlg;
  }

  test('mở rồi Esc ngay → đóng (không hỏi nhầm)', async ({ page }) => {
    await openLayout(page);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('chỉ bấm ẩn 1 ghế rồi Esc → hỏi bỏ thay đổi', async ({ page }) => {
    const dlg = await openLayout(page);
    await dlg.locator('[title="A02"]').click();
    await page.keyboard.press('Escape');
    await expect(dlg).toContainText(DISCARD);
    await dlg.getByRole('button', { name: 'Bỏ thay đổi' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('modal lồng nhau (trang thử e2e/harness)', () => {
  const closed = (page: Page) => page.evaluate(() => (window as unknown as { __closed: string[] }).__closed);

  test('Esc lần 1 chỉ đóng modal trên; lần 2 mới đóng modal dưới', async ({ page }) => {
    await page.goto('/e2e/harness/nested-modals.html');
    await expect(page.getByRole('dialog')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveAttribute('aria-label', 'Modal ngoài');
    expect(await closed(page)).toEqual(['inner']);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await closed(page)).toEqual(['inner', 'outer']);
  });

  test('đóng modal trên không kéo modal dưới (đã sửa) đóng theo; Esc tiếp thì hỏi', async ({ page }) => {
    await page.goto('/e2e/harness/nested-modals.html?dirty=1');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toContainText(DISCARD);
    expect(await closed(page)).toEqual(['inner']);
  });
});
