import { describe, expect, it } from 'vitest';
import { cleanOtp, isValidOtp, passwordError, validateLogin, validateRegister, validateReset } from './validation';

const okForm = { fullName: 'Nguyễn Văn A', phone: '0912345678', password: 'matkhau123', confirm: 'matkhau123', consent: true };

describe('passwordError', () => {
  it('ngắn, thiếu chữ, thiếu số đều bị chặn', () => {
    expect(passwordError('abc123')).toMatch(/tối thiểu/);
    expect(passwordError('abcdefghij')).toMatch(/chữ và số/);
    expect(passwordError('1234567890')).toMatch(/chữ và số/);
    expect(passwordError('a1'.repeat(40))).toMatch(/tối đa/);
  });
  it('đủ 8 ký tự có chữ và số thì hợp lệ', () => {
    expect(passwordError('matkhau1')).toBe('');
  });
});

describe('OTP', () => {
  it('cleanOtp chỉ giữ chữ số, tối đa 6', () => {
    expect(cleanOtp('12 34-56')).toBe('123456');
    expect(cleanOtp('1234567890')).toBe('123456');
    expect(cleanOtp('abc')).toBe('');
  });
  it('isValidOtp cần đúng 6 chữ số', () => {
    expect(isValidOtp('123456')).toBe(true);
    expect(isValidOtp('12345')).toBe(false);
    expect(isValidOtp('12345a')).toBe(false);
  });
});

describe('validateLogin', () => {
  it('thiếu SĐT / mật khẩu, SĐT sai định dạng', () => {
    expect(validateLogin({ phone: '', password: '' })).toEqual({ phone: 'Vui lòng nhập số điện thoại.', password: 'Vui lòng nhập mật khẩu.' });
    expect(validateLogin({ phone: '123', password: 'x' }).phone).toMatch(/9–11 chữ số/);
    expect(validateLogin({ phone: '+84912345678', password: 'x' })).toEqual({});
  });
});

describe('validateRegister', () => {
  it('form đúng không có lỗi', () => {
    expect(validateRegister(okForm)).toEqual({});
  });
  it('báo từng lỗi: tên, SĐT, mật khẩu, nhập lại, đồng ý', () => {
    const e = validateRegister({ fullName: ' ', phone: '09', password: 'abc', confirm: 'x', consent: false });
    expect(Object.keys(e).sort()).toEqual(['consent', 'fullName', 'password', 'phone']);
  });
  it('mật khẩu hợp lệ nhưng nhập lại khác thì báo ở ô nhập lại', () => {
    expect(validateRegister({ ...okForm, confirm: 'khac12345' })).toEqual({ confirm: 'Mật khẩu nhập lại chưa khớp.' });
  });
});

describe('validateReset', () => {
  it('đủ và khớp thì hợp lệ', () => {
    expect(validateReset({ phone: '0912345678', password: 'matkhau123', confirm: 'matkhau123' })).toEqual({});
    expect(validateReset({ phone: '0912345678', password: 'matkhau123', confirm: 'x' }).confirm).toBeDefined();
  });
});
