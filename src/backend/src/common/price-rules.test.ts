import { describe, expect, it } from 'vitest';
import { fareError, framePairs, overlapError, overlapStations, pairKey, priceStations } from './price-rules';

describe('overlapStations', () => {
  it('trạm có ở cả điểm đi và điểm đến', () => {
    expect(overlapStations([1, 2, 3], [3, 4, 2])).toEqual([2, 3]);
    expect(overlapStations([1], [2])).toEqual([]);
    expect(overlapStations([], [2])).toEqual([]);
  });
  it('câu báo lỗi khớp frontend', () => {
    expect(overlapError(['A', 'B'])).toBe('Trạm A, B không thể vừa là điểm đi vừa là điểm đến — bỏ chọn ở một bên.');
  });
});

describe('framePairs', () => {
  it('đi × đến × loại xe, bỏ cặp đi = đến', () => {
    const p = framePairs([1, 2], [2, 3], [9]);
    expect(p.map(pairKey)).toEqual(['1>2>9', '1>3>9', '2>3>9']);
    expect(framePairs([], [3], [9])).toEqual([]);
  });
});
describe('fareError', () => {
  it('khớp CHECK station_price', () => {
    expect(fareError(250000, 0)).toBeNull();
    expect(fareError(0, 0)).toBe('Nhập giá ghế đơn.');
    expect(fareError(1.5, 0)).toBe('Giá ghế đơn phải là số nguyên.');
    expect(fareError(1, -1)).toBe('Giá ghế đôi phải là số nguyên không âm.');
    expect(fareError(3_000_000_000, 0)).toBe('Giá quá lớn.');
    expect(fareError(280, 0)).toBe('Giá vé phải là bội số của 1.000đ.');
    expect(fareError(280000, 560500)).toBe('Giá vé phải là bội số của 1.000đ.');
  });
});
describe('priceStations', () => {
  it('trạm đi/đến + nhận thêm, bỏ trùng', () => {
    const r = { from: [2], to: [5], pickup: [1, 4, 5] };
    expect(priceStations(r, 'from')).toEqual([2, 1, 4, 5]);
    expect(priceStations(r, 'to')).toEqual([5, 1, 4]);
  });
});
