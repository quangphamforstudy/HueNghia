import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/** R4 — ▲▼ đổi thứ tự chạy lần lượt: đang gửi thì khoá mọi nút ▲▼, bấm đúp chỉ gửi một request. */

const audit = { created_at: null, updated_at: null, created_by_name: null, updated_by_name: null };
const station = (id: number, name: string, sort: number) => ({
  id,
  code: `T${id}`,
  name,
  address: null,
  region_id: 1,
  hotline_cargo: null,
  hotline_ticket: null,
  active: true,
  sort_order: sort,
  ...audit,
});

test('Trạm xe: bấm đúp ▼ khi đang gửi → chỉ 1 request, mọi ▲▼ khoá tới khi xong', async ({ page }) => {
  const api = await mockApi(
    page,
    {
      '/auth/session': rootSession(),
      '/admin/regions': [{ id: 1, code: 'HN', name: 'Hà Nội', active: true, sort_order: 1, ...audit }],
      '/admin/stations': [station(1, 'Trạm A', 1), station(2, 'Trạm B', 2), station(3, 'Trạm C', 3)],
      '/admin/stop-stations': [],
      '/admin/directions': [],
      '/admin/routes': [],
      '/admin/employees': [],
    },
    { holdWrites: true },
  );
  await gotoReady(page, '/admin/quan-ly-van-tai/tram-xe');
  const rowA = page.locator('tr', { hasText: 'Trạm A' });
  const down = rowA.getByRole('button', { name: 'Xuống' });
  await expect(down).toBeEnabled();

  await down.dblclick();
  await expect(page.getByRole('button', { name: 'Xuống' }).first()).toBeDisabled();
  for (const b of await page
    .locator('tbody')
    .getByRole('button', { name: /^(Lên|Xuống)$/ })
    .all())
    await expect(b).toBeDisabled();
  await page.waitForTimeout(300);
  expect(api.writes.map((w) => `${w.method} ${w.path}`)).toEqual(['POST /admin/stations/1/move']);
  expect(api.writes[0].body).toEqual({ delta: 1 });

  await api.releaseWrites();
  await expect(page.locator('tr', { hasText: 'Trạm B' }).getByRole('button', { name: 'Xuống' })).toBeEnabled();
});
