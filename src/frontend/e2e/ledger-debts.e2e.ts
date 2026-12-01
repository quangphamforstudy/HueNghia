import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { rootSession } from './support/fixtures';

/** Kế toán > Sổ nghiệp vụ > Công nợ nhà cung cấp: một thanh duy nhất (lọc + nút Thêm cùng hàng), lọc theo hạn nộp gửi from / to. */

const debt = (id: number, due: string) => ({
  debt_id: id,
  debt_code: `CN${id}`,
  direction: 'PAYABLE',
  partner_name: `Nhà cung cấp ${id}`,
  category: 'Nhiên liệu',
  total_amount: '1000000',
  paid_amount: '0',
  remaining_amount: '1000000',
  due_date: due,
  status: 'OPEN',
  note: '',
});

test('công nợ NCC: lọc + nút Thêm cùng một hàng; lọc ngày gửi from/to', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page, { '/auth/session': rootSession(), '/accounting/partner-debts': [debt(1, '2026-11-05')] });
  const queries: URLSearchParams[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/accounting/partner-debts') queries.push(u.searchParams);
  });
  await gotoReady(page, '/admin/ke-toan/so-nghiep-vu');
  await page.getByRole('tab', { name: 'Công nợ nhà cung cấp' }).click();
  await expect(page.getByText('CN1')).toBeVisible();

  const add = page.getByRole('button', { name: '+ Thêm khoản công nợ' });
  const from = page.getByLabel('Hạn từ ngày');
  const to = page.getByLabel('Hạn đến ngày');
  await expect(add).toBeVisible();
  const [a, f, t] = [await add.boundingBox(), await from.boundingBox(), await to.boundingBox()];
  expect(Math.abs(a!.y + a!.height - (f!.y + f!.height))).toBeLessThan(2); // cùng đáy = cùng hàng
  expect(Math.abs(f!.y - t!.y)).toBeLessThan(2);

  await from.fill('01/11/2026');
  await to.fill('30/11/2026');
  await expect.poll(() => queries[queries.length - 1]?.get('to')).toBe('2026-11-30');
  expect(queries[queries.length - 1].get('from')).toBe('2026-11-01');
});
