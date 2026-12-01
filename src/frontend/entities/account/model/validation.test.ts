import { describe, expect, it } from 'vitest';
import type { AccountFormValues } from './validation';
import { validateAccount } from './validation';

const create: AccountFormValues = {
  isNew: true,
  employeeId: 9,
  username: 'lan.td',
  password: 'Tmp#1234',
};

describe('validateAccount', () => {
  it('hợp lệ → không lỗi', () => {
    expect(validateAccount(create)).toEqual({});
  });

  it('tạo mới: bắt buộc nhân viên, username (không chỉ khoảng trắng), mật khẩu tạm', () => {
    const e = validateAccount({ ...create, employeeId: '', username: '  ', password: '' });
    expect(Object.keys(e).sort()).toEqual(['employee', 'password', 'username']);
  });

  it('username: chữ thường, số, . _ -; 3–32 ký tự; chữ hoa tự đổi về chữ thường', () => {
    expect(validateAccount({ ...create, username: 'Lan.TD' }).username).toBeUndefined();
    for (const bad of ['ab', 'lan td', 'lân', 'a'.repeat(33)]) expect(validateAccount({ ...create, username: bad }).username).toBeDefined();
  });

  it('mật khẩu: tối thiểu 8 ký tự, KHÔNG trim, không trùng username', () => {
    expect(validateAccount({ ...create, password: '1234567' }).password).toBeDefined();
    expect(validateAccount({ ...create, password: '        ' }).password).toBeUndefined();
    expect(validateAccount({ ...create, username: 'lan.td.xx', password: 'LAN.TD.XX' }).password).toBeDefined();
  });

  it('sửa: không yêu cầu nhân viên, mật khẩu (trống = giữ cũ); vẫn bắt buộc username; có nhập mật khẩu thì kiểm như tạo', () => {
    const edit = { ...create, isNew: false, employeeId: '' as const, password: '' };
    expect(validateAccount(edit)).toEqual({});
    expect(Object.keys(validateAccount({ ...edit, username: ' ' }))).toEqual(['username']);
    expect(Object.keys(validateAccount({ ...edit, password: 'ngan' }))).toEqual(['password']);
  });
});
