import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/**
 * Kế toán > Doanh thu (THU): ở màn 1280px với số tiền lớn, thẻ thống kê và bảng phải nằm gọn trong khung — không cuộn ngang trang, không cuộn ngang bảng,
 * cột tick duyệt (cuối bảng) vẫn thấy.
 */
const trip = (i: number) => ({
  trip_id: i,
  trip_code: `PX0000${i}`,
  trip_date: '2026-11-15',
  departure_time: '07:30:00',
  route_name: 'SG - LX',
  direction_name: 'Bến xe Miền Đông - Bến xe Châu Đốc (qua Cần Thơ)',
  plate: '67B-045.67',
  crew: 'Võ Minh Dũng, Nguyễn Văn Thành Đạt',
  ticket_count: 128,
  total_amount: 1_234_567_000,
  cash_amount: 1_000_000_000,
  transfer_amount: 234_567_000,
  unpaid_amount: 56_000_000,
  agent_ticket_count: 0,
  agent_amount: 0,
  approved_at: null,
  approved_by_name: null,
});

for (const tab of ['Theo phơi', 'Theo hướng']) {
  test(`Doanh thu (${tab}) ở 1280px: không có phần tử nào phải cuộn ngang`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await mockApi(page, {
      '/auth/session': rootSession(),
      '/accounting/options': { stations: [{ id: 1, name: 'Bến xe Miền Đông' }], vehicles: [], drivers: [], default_station_id: 1 },
      '/accounting/revenue': { trips: [trip(1), trip(2)], unfrozen: [] },
    });
    await gotoReady(page, '/admin/ke-toan/doanh-thu');
    await page.getByText(tab, { exact: true }).click();
    await expect(page.getByText('TỔNG TIỀN VÉ', { exact: false }).first()).toBeVisible();
    const overflowing = await page.evaluate(() =>
      [...document.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map((e) => e.className.toString()),
    );
    expect(overflowing).toEqual([]);
    if (tab === 'Theo phơi') await expect(page.getByRole('checkbox', { name: 'Chọn PX00001' })).toBeInViewport();
  });
}

test('Doanh thu (Theo phơi) ở 1000px với tên hướng / đoàn xe rất dài: bảng không cuộn ngang, chữ tự xuống dòng ở cột Phơi và Hướng đi', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  const long = {
    ...trip(1),
    direction_name: 'Bến xe Miền Đông - Bến xe Châu Đốc (qua Cần Thơ, Long Xuyên, Tân Châu, Châu Phú) rất dài rất dài',
    crew: 'Võ Minh Dũng, Nguyễn Văn Thành Đạt, Lê Hoàng Phúc Nguyên Bảo',
    total_amount: 84_500_000, // số tiền thực tế một phơi: các cột tiền không xuống dòng nên màn hẹp phải đủ chỗ cho chúng
    cash_amount: 62_000_000,
    transfer_amount: 22_500_000,
    unpaid_amount: 560_000,
  };
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/accounting/options': { stations: [{ id: 1, name: 'Bến xe Miền Đông' }], vehicles: [], drivers: [], default_station_id: 1 },
    '/accounting/revenue': { trips: [long], unfrozen: [] },
  });
  await gotoReady(page, '/admin/ke-toan/doanh-thu');
  await page.getByText('Theo phơi', { exact: true }).click();
  await expect(page.getByText('PX00001')).toBeVisible();
  const table = await page.locator('table').evaluate((t) => ({ table: t.scrollWidth, wrap: t.parentElement!.clientWidth }));
  expect(table.table).toBeLessThanOrEqual(table.wrap + 1);
  await expect(page.getByRole('checkbox', { name: 'Chọn PX00001' })).toBeInViewport();
});

test('Doanh thu (Theo phơi) ở 1280px: tên cột, số tiền và nhãn không xuống dòng; chỉ cột Phơi / Hướng đi xuống dòng', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await mockApi(page, {
    '/auth/session': rootSession(),
    '/accounting/options': { stations: [{ id: 1, name: 'Bến xe Miền Đông' }], vehicles: [], drivers: [], default_station_id: 1 },
    '/accounting/revenue': { trips: [{ ...trip(1), direction_name: 'Bến xe Miền Đông - Bến xe Châu Đốc (qua Cần Thơ, Long Xuyên, Tân Châu) rất dài rất dài' }], unfrozen: [] },
  });
  await gotoReady(page, '/admin/ke-toan/doanh-thu');
  await page.getByText('Theo phơi', { exact: true }).click();
  await expect(page.getByText('PX00001')).toBeVisible();
  const heights = await page.locator('thead th').evaluateAll((ths) => ths.map((t) => Math.round(t.getBoundingClientRect().height)));
  expect(new Set(heights).size).toBe(1);
  expect(heights[0]).toBeLessThan(48); // một dòng chữ, không bị bẻ thành 2 dòng
  const wrap = await page.locator('table').evaluate((t) => ({ table: t.scrollWidth, wrap: t.parentElement!.clientWidth }));
  expect(wrap.table).toBeLessThanOrEqual(wrap.wrap + 1);
  // Mọi ô từ "Số vé" tới "Đối soát" (trừ cột Phơi / Hướng đi) có đúng một dòng chữ; ô Hướng đi thì nhiều dòng.
  // Số dòng chữ của mỗi ô: đếm các mép trên khác nhau của CHỈ các nút chữ (bỏ khung badge / ô) — chữ xuống dòng thì mép trên cách nhau cả một dòng.
  const lines = await page.locator('tbody tr').first().locator('td').evaluateAll((tds) =>
    tds.map((td) => {
      const tops = new Set<number>();
      const walker = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        for (const rect of r.getClientRects()) tops.add(Math.round(rect.top / 6));
      }
      return tops.size;
    }),
  );
  expect(lines.slice(3, 9)).toEqual([1, 1, 1, 1, 1, 1]); // Số vé, Tổng tiền, Tiền mặt, Chuyển khoản, Chưa thu, Đối soát
  expect(lines[2]).toBeGreaterThan(2); // Hướng đi: tên hướng, biển số, tài và lơ
});
