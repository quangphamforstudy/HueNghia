import { expect, test } from '@playwright/test';
import { gotoReady, mockApi } from './support/api';
import { staffData } from './support/fixtures';

/**
 * F5 — bộ lọc Trạm khớp trạm làm việc = trạm gán lẻ HỢP trạm của khu vực đang gán.
 * NV001 gán khu vực Hà Nội (Trạm A, B), trạm chính A → employee_stations chỉ có A. NV004 gán lẻ Trạm C.
 */
function data() {
  const d = staffData();
  (d['/stations'] as unknown[]).push({ id: 3, name: 'Trạm C', region: 'HP', region_name: 'Hải Phòng' });
  const e4 = (d['/admin/employees'] as Record<string, unknown>[])[3];
  Object.assign(e4, { station_ids: [3], primary_station_id: 3 });
  return d;
}

const CASES: [station: string, staff: string[], accounts: string[]][] = [
  ['Trạm A', ['NV001'], ['taixe1']],
  ['Trạm B', ['NV001'], ['taixe1']], // chỉ suy ra từ khu vực
  ['Trạm C', ['NV004'], ['dakhoa4']],
];

for (const [label, path, idx, everyone] of [
  ['Quản lý nhân viên', '/admin/nhan-su/nhan-vien', 1, ['NV001', 'NV002', 'NV003', 'NV004']],
  ['Tài khoản', '/admin/nhan-su/tai-khoan', 2, ['taixe1', 'phongve2', 'tamngung3', 'dakhoa4']],
] as const) {
  test(`trang ${label}: lọc trạm suy từ khu vực vẫn ra nhân viên`, async ({ page }) => {
    await mockApi(page, data());
    await gotoReady(page, path);
    const rows = page.locator('tbody tr');
    await expect(rows.filter({ hasText: everyone[0] })).toHaveCount(1);
    for (const c of CASES) {
      await page.getByLabel('Trạm xe').selectOption({ label: c[0] });
      for (const key of everyone) await expect(rows.filter({ hasText: key })).toHaveCount(c[idx].includes(key) ? 1 : 0);
    }
  });
}
