import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/** F3, P1, P3 — xoá/tắt hàng loạt thất bại một phần (trang Loại xe). */

const PAGE = '/admin/thiet-lap-van-tai/loai-xe';

const vehicleType = (id: number, name: string) => ({
  id,
  name,
  description: null,
  scope: 'line',
  is_passenger: true,
  is_cargo: false,
  seat_count: 16,
  default_layout_id: null,
  is_active: true,
  deleted_at: null,
});
const vehicle = (id: number, typeId: number) => ({
  id,
  plate: `29A-${String(id).padStart(5, '0')}`,
  vehicle_type_id: typeId,
  is_active: true,
  note: null,
  default_driver_id: null,
  default_helper_id: null,
});

/** Backend từ chối xoá "Xe Hai" (mục lỗi trong results của delete-many, A3); mọi PATCH (tắt) lỗi 500. */
async function open(page: Page, vehicles: unknown[]) {
  const api = await mockApi(
    page,
    {
      '/auth/session': rootSession(),
      '/admin/vehicle-types': [vehicleType(1, 'Xe Một'), vehicleType(2, 'Xe Hai')],
      '/admin/seat-layouts': [],
      '/admin/vehicles': vehicles,
    },
    {
      onWrite: (w) => {
        if (w.method === 'POST' && w.path === '/admin/vehicle-types/delete-many') {
          const ids = (w.body as { ids: number[] }).ids;
          const results = ids.map((id) =>
            id === 2 ? { id, ok: false, error: { code: 'IN_USE', message: 'Loại xe đang có xe tham chiếu.' } } : { id, ok: true },
          );
          return { status: 200, body: { results } };
        }
        if (w.method === 'PATCH') return { status: 500, body: { error: { code: 'INTERNAL', message: 'Máy chủ bận, thử lại sau.' } } };
        return undefined;
      },
    },
  );
  await gotoReady(page, PAGE);
  return api;
}

async function bulkDelete(page: Page, names: string[]) {
  for (const n of names) await page.getByLabel(`Chọn ${n}`).check();
  await page.getByRole('button', { name: 'Xoá các loại xe đã chọn' }).click();
  return page.getByRole('dialog');
}

test('xoá lô thất bại một phần → báo đúng mục + lý do, chỉ còn nút Đóng (không gửi lại), không có dấu chấm đôi', async ({ page }) => {
  const api = await open(page, []);
  const dlg = await bulkDelete(page, ['Xe Một', 'Xe Hai']);
  await dlg.getByRole('button', { name: 'Xoá', exact: true }).click();
  await expect(dlg).toContainText('Không xoá được: Xe Hai (Loại xe đang có xe tham chiếu). Có thể bấm');
  await expect(dlg).not.toContainText('lỗi không xác định');
  await expect(page.getByRole('status').filter({ hasText: 'Đã xóa 1 loại xe' })).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Xoá', exact: true })).toHaveCount(0);
  await expect(dlg).not.toContainText('Xoá 2 loại xe đã chọn?');
  await dlg.getByRole('button', { name: 'Đóng' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(api.writes).toEqual([{ method: 'POST', path: '/admin/vehicle-types/delete-many', body: { ids: [1, 2] } }]);
});

test('xoá lô lỗi toàn bộ → vẫn cho bấm Xoá thử lại', async ({ page }) => {
  const api = await open(page, []);
  const dlg = await bulkDelete(page, ['Xe Hai']);
  await dlg.getByRole('button', { name: 'Xoá', exact: true }).click();
  await expect(dlg).toContainText('Không xoá được: Xe Hai');
  await dlg.getByRole('button', { name: 'Xoá', exact: true }).click();
  await expect.poll(() => api.writes.length).toBe(2);
  expect(api.writes.map((w) => [w.path, w.body])).toEqual([
    ['/admin/vehicle-types/delete-many', { ids: [2] }],
    ['/admin/vehicle-types/delete-many', { ids: [2] }],
  ]);
});

test('"Tắt thay vì xóa" lỗi → báo từng mục kèm lý do của backend', async ({ page }) => {
  await open(page, [vehicle(1, 1), vehicle(2, 2)]);
  const dlg = await bulkDelete(page, ['Xe Một', 'Xe Hai']);
  await dlg.getByRole('button', { name: 'Tắt thay vì xóa' }).click();
  await expect(dlg).toContainText('Không tắt được: Xe Một (Máy chủ bận, thử lại sau)');
  await expect(dlg).toContainText('Xe Hai (Máy chủ bận, thử lại sau)');
  await expect(dlg).not.toContainText('lỗi không xác định');
});
