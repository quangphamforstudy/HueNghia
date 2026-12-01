import { describe, expect, it } from 'vitest';
import { normalizeAbbr, suggestAbbr } from './lib';

describe('normalizeAbbr', () => {
  it('bỏ dấu, chữ hoa, bỏ khoảng trắng và ký tự lạ, giữ "-"', () => {
    expect(normalizeAbbr(' sg - lx ')).toBe('SG-LX');
    expect(normalizeAbbr('Đà Lạt 2')).toBe('DALAT2');
  });
});

describe('suggestAbbr', () => {
  it('chữ đầu mỗi từ, mỗi đoạn tách bởi gạch ngang', () => {
    expect(suggestAbbr('Sài Gòn - Long Xuyên')).toBe('SG-LX');
    expect(suggestAbbr('Bình Dương – Tân Châu')).toBe('BD-TC');
    expect(suggestAbbr('Đồng Tháp')).toBe('DT');
    expect(suggestAbbr('Sài Gòn - ')).toBe('SG');
    expect(suggestAbbr('')).toBe('');
  });
});
