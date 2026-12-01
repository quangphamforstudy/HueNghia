import { describe, expect, it } from 'vitest';
import { isSameStation } from './stations';

describe('isSameStation', () => {
  it('cùng mã trạm → trùng; khác mã → không, kể cả khi tên giống', () => {
    expect(isSameStation({ id: 1, name: 'A' }, { id: 1, name: 'B' })).toBe(true);
    expect(isSameStation({ id: 1, name: 'A' }, { id: 2, name: 'A' })).toBe(false);
  });
  it('chưa có mã thì so tên (không phân biệt hoa thường, bỏ khoảng trắng); ô trống không bao giờ trùng', () => {
    expect(isSameStation({ name: ' An Sương ' }, { name: 'an sương' })).toBe(true);
    expect(isSameStation({ name: '' }, { name: '' })).toBe(false);
    expect(isSameStation({ id: null, name: 'A' }, { id: null, name: 'B' })).toBe(false);
  });
});
