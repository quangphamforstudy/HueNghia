import { describe, expect, it } from 'vitest';
import { typeCodeFromName } from './employeeTypeStore';

describe('typeCodeFromName (mã loại hệ thống sinh, như backend)', () => {
  const none = () => false;

  it('bỏ dấu, chữ thường, ký tự khác thành "_", đúng CHECK ^[a-z][a-z0-9_]{1,31}$', () => {
    expect(typeCodeFromName('Tài xế tuyến', none)).toBe('tai_xe_tuyen');
    expect(typeCodeFromName('Điều hành  (trung chuyển)', none)).toBe('dieu_hanh_trung_chuyen');
    expect(typeCodeFromName('2 ca', none)).toBe('loai_2_ca');
    expect(typeCodeFromName('Nhân viên '.repeat(10), none)).toMatch(/^[a-z][a-z0-9_]{1,31}$/);
  });

  it('trùng mã đã có thì thêm _2, _3 và vẫn tối đa 32 ký tự', () => {
    const taken = new Set(['ke_toan', 'ke_toan_2']);
    expect(typeCodeFromName('Kế toán', (c) => taken.has(c))).toBe('ke_toan_3');
    const long = typeCodeFromName('a'.repeat(40), (c) => c === 'a'.repeat(32));
    expect(long).toBe(`${'a'.repeat(30)}_2`);
  });
});
