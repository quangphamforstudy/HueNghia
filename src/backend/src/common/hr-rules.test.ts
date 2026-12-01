import { describe, expect, it } from 'vitest';
import { accountPasswordError, employeeCode, emailError, minus, normalizeUsername, sameSet, typeCodeFromName, usernameFormatError } from './hr-rules';

describe('mã và chuẩn hoá', () => {
  it('mã loại nhân viên sinh từ tên', () => {
    expect(typeCodeFromName('Tài xế tuyến', [])).toBe('tai_xe_tuyen');
    expect(typeCodeFromName('Tài xế tuyến', ['tai_xe_tuyen'])).toBe('tai_xe_tuyen_2');
    expect(typeCodeFromName('Đội trưởng', [])).toBe('doi_truong');
    expect(typeCodeFromName('123 abc', [])).toBe('loai_123_abc');
    expect(typeCodeFromName('!!!', [])).toBe('loai');
    expect(typeCodeFromName('x'.repeat(50), []).length).toBe(32);
    expect(/^[a-z][a-z0-9_]{1,31}$/.test(typeCodeFromName('A b', ['a_b', 'a_b_2']))).toBe(true);
  });
  it('mã nhân viên NV + tối thiểu 5 chữ số', () => {
    expect(employeeCode(1)).toBe('NV00001');
    expect(employeeCode(99999)).toBe('NV99999');
    expect(employeeCode(100000)).toBe('NV100000');
  });
  it('tên đăng nhập và mật khẩu', () => {
    expect(normalizeUsername('  An.Tongdai ')).toBe('an.tongdai');
    expect(usernameFormatError('an.tongdai')).toBeNull();
    expect(usernameFormatError('ab')).not.toBeNull();
    expect(usernameFormatError('a b c')).not.toBeNull();
    expect(accountPasswordError('12345678', 'x')).toBeNull();
    expect(accountPasswordError('1234567', 'x')).not.toBeNull();
    expect(accountPasswordError('Admin.Hr1', 'admin.hr1')).not.toBeNull();
    expect(emailError('a@b.vn')).toBeNull();
    expect(emailError('a@b')).not.toBeNull();
  });
  it('tập hợp', () => {
    expect(sameSet([1, 2], [2, 1])).toBe(true);
    expect(sameSet([1], [1, 2])).toBe(false);
    expect(minus([1, 2, 3], [2])).toEqual([1, 3]);
  });
});
