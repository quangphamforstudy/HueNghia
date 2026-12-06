import { describe, expect, it } from 'vitest';
import { isValidPhone, normalizePhone } from './phone';

describe('normalizePhone / isValidPhone', () => {
  it('+84 và 84 đổi về 0', () => {
    expect(normalizePhone('+84 912 345 678')).toBe('0912345678');
    expect(normalizePhone('84912345678')).toBe('0912345678');
    expect(normalizePhone(' 0912-345-678 ')).toBe('0912345678');
  });
  it('hợp lệ khi 9–11 chữ số bắt đầu bằng 0', () => {
    expect(isValidPhone('0912345678')).toBe(true);
    expect(isValidPhone('091234')).toBe(false);
    expect(isValidPhone('912345678')).toBe(false);
  });
});
