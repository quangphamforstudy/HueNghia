import { describe, expect, it } from 'vitest';
import { bandFor, bandsError, chargedDays, plateKey, quote } from './parking-rules';

const b = (from_day: number, through_day: number, daily_rate_vnd = 10_000, discount_vnd = 0) => ({ from_day, through_day, daily_rate_vnd, discount_vnd });
const H = 3_600_000;

describe('parking-rules', () => {
  it('chargedDays: tối thiểu 1, làm tròn lên theo mốc 24 giờ', () => {
    expect(chargedDays(0, 0)).toBe(1);
    expect(chargedDays(0, 24 * H)).toBe(1);
    expect(chargedDays(0, 24 * H + 1)).toBe(2);
    expect(chargedDays(1000, 0)).toBe(1);
  });
  it('bandFor: mốc dùng chung thì khoảng trước thắng; không phủ → null', () => {
    const bands = [b(1, 15, 100), b(15, 30, 50)];
    expect(bandFor(bands, 15)?.daily_rate_vnd).toBe(100);
    expect(bandFor(bands, 16)?.daily_rate_vnd).toBe(50);
    expect(bandFor(bands, 31)).toBeNull();
  });
  it('quote: giảm = min(tạm tính, mức giảm) trừ một lần', () => {
    expect(quote(b(1, 5, 10_000, 5_000), 3)).toEqual({ subtotal: 30_000, discount: 5_000, total: 25_000 });
    expect(quote(b(1, 5, 1_000, 99_000), 2)).toEqual({ subtotal: 2_000, discount: 2_000, total: 0 });
  });
  it('bandsError: khoảng đầu từ ngày 1, khoảng sau nối đúng mốc và muộn hơn', () => {
    expect(bandsError([b(1, 15), b(15, 30)])).toBeNull();
    expect(bandsError([])).not.toBeNull();
    expect(bandsError([b(2, 15)])).toMatch(/ngày 1/);
    expect(bandsError([b(1, 15), b(16, 30)])).toMatch(/đúng ngày kết thúc/);
    expect(bandsError([b(1, 15), b(15, 15)])).toMatch(/muộn hơn/);
    expect(bandsError([b(1, 1)])).toBeNull();
    expect(bandsError([{ ...b(1, 5), daily_rate_vnd: -1 }])).toMatch(/tiền/);
  });
  it('plateKey bỏ dấu phân cách, không phân biệt hoa thường', () => {
    expect(plateKey('51f-123.45')).toBe(plateKey('51F12345'));
  });
});
