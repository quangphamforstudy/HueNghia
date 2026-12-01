import { describe, expect, it } from 'vitest';
import { parseDateInput } from './DateInput';

describe('parseDateInput', () => {
  it('dd/mm/yyyy → YYYY-MM-DD, nhận cả ngày / tháng một chữ số và dạng ISO', () => {
    expect(parseDateInput('02/11/2026')).toBe('2026-11-02');
    expect(parseDateInput('2/1/2026')).toBe('2026-01-02');
    expect(parseDateInput('2026-11-02')).toBe('2026-11-02');
  });
  it('ngày không có thật hoặc sai định dạng → null', () => {
    expect(parseDateInput('31/02/2026')).toBeNull();
    expect(parseDateInput('11/02')).toBeNull();
    expect(parseDateInput('abc')).toBeNull();
  });
});
