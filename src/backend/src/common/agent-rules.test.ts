import { expect, it } from 'vitest';
import { adjustmentError, cleanRate, debtStatusOf, dueNowOf, periodRangeError, vnToday } from './agent-rules';

it('tỷ lệ hoa hồng 0..100, làm tròn 2 số lẻ', () => {
  expect(cleanRate('')).toBe(0);
  expect(cleanRate(null)).toBe(0);
  expect(cleanRate(10.456)).toBe(10.46);
  expect(cleanRate(101)).toBeNull();
  expect(cleanRate(-1)).toBeNull();
  expect(cleanRate('abc')).toBeNull();
});

it('chốt kỳ chỉ kỳ đã qua (giờ VN)', () => {
  const today = vnToday(new Date('2026-10-31T18:00:00Z')); // 01:00 ngày 01/11 giờ VN
  expect(today).toBe('2026-11-01');
  expect(periodRangeError('2026-10-01', '2026-10-31', today)).toBeNull();
  expect(periodRangeError('2026-10-01', '2026-11-01', today)).toMatch(/đã qua/);
  expect(periodRangeError('2026-10-05', '2026-10-01', today)).toMatch(/sau hoặc bằng/);
  expect(periodRangeError('x', '2026-10-01', today)).toMatch(/không hợp lệ/);
});

it('điều chỉnh công nợ: không âm, không thấp hơn số đã nộp', () => {
  expect(dueNowOf(1000, [-200, 50])).toBe(850);
  expect(adjustmentError(1000, 0, 0, 0)).not.toBeNull();
  expect(adjustmentError(1000, 0, 0, -1001)).toMatch(/âm/);
  expect(adjustmentError(1000, 0, 600, -500)).toMatch(/đã nộp/);
  expect(adjustmentError(1000, 0, 600, -400)).toBeNull();
  expect(adjustmentError(1000, -200, 0, 300)).toBeNull();
});

it('trạng thái nợ theo số còn lại', () => {
  expect(debtStatusOf(0)).toBe('settled');
  expect(debtStatusOf(1)).toBe('open');
});
