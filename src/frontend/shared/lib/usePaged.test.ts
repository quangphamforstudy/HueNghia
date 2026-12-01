import { describe, expect, it } from 'vitest';
import { paginate } from './usePaged';

const items = Array.from({ length: 23 }, (_, i) => i + 1);

describe('paginate', () => {
  it('cắt đúng trang và vị trí bắt đầu (để STT liên tục)', () => {
    expect(paginate(items, 2, 10)).toEqual({ page: 2, pages: 3, start: 10, pageItems: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20] });
    expect(paginate(items, 3, 10).pageItems).toEqual([21, 22, 23]);
  });

  it('trang vượt quá (vd vừa xoá hết dòng trang cuối) → lùi về trang cuối còn dữ liệu; danh sách rỗng vẫn là trang 1', () => {
    expect(paginate(items, 9, 10).page).toBe(3);
    expect(paginate([], 4, 10)).toEqual({ page: 1, pages: 1, start: 0, pageItems: [] });
  });
});
