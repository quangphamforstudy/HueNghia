import { expect, it } from 'vitest';
import { actualPer100, complianceStatus, depreciation, periodRange } from './accounting-rules';

it('kỳ báo cáo: ngày / tuần (T2–CN) / tháng / quý / năm', () => {
  expect(periodRange('day', '2026-11-01')).toEqual({ from: '2026-11-01', to: '2026-11-01' });
  expect(periodRange('week', '2026-11-01')).toEqual({ from: '2026-10-26', to: '2026-11-01' }); // 01/11/2026 là Chủ nhật
  expect(periodRange('month', '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  expect(periodRange('quarter', '2026-11-15')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
  expect(periodRange('year', '2026-06-30')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
});

it('khấu hao đường thẳng theo tháng tròn, dừng ở nguyên giá', () => {
  expect(depreciation(120_000_000, 120, '2026-01-15', '2026-04-14')).toMatchObject({ monthly_dep: 1_000_000, months_used: 2, accumulated_dep: 2_000_000, remaining_value: 118_000_000 });
  expect(depreciation(120_000_000, 12, '2020-01-01', '2026-11-01')).toMatchObject({ months_used: 12, accumulated_dep: 120_000_000, remaining_value: 0 });
  expect(depreciation(1_000_000, 12, '2027-01-01', '2026-11-01')).toMatchObject({ months_used: 0, remaining_value: 1_000_000 });
});

it('trạng thái hạn xe: Expired / Warning / Safe', () => {
  expect(complianceStatus(['2026-10-31', null], '2026-11-01', 30)).toBe('Expired');
  expect(complianceStatus(['2026-11-01'], '2026-11-01', 30)).toBe('Warning');
  expect(complianceStatus(['2026-12-01', '2027-05-01'], '2026-11-01', 30)).toBe('Warning');
  expect(complianceStatus(['2027-05-01'], '2026-11-01', 30)).toBe('Safe');
  expect(complianceStatus([null, null], '2026-11-01', 30)).toBe('Safe');
});

it('tiêu hao thực tế lít / 100 km', () => {
  expect(actualPer100(31, 100)).toBe(31);
  expect(actualPer100(95.5, 300)).toBe(31.83);
});
