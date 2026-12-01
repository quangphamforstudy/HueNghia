import { describe, expect, it } from 'vitest';
import type { Employee, EmployeeInput } from './types';
import { needsReason, validateEmployee } from './validation';

const base: EmployeeInput = {
  employeeTypeId: 2,
  fullName: 'Trần Thị Lan',
  phoneNumber: '',
  email: '',
  address: '',
  license: '',
  licenseExpiry: '',
  hiredDate: '2026-10-01',
  leftDate: '',
  statusCode: 'working',
  note: '',
  stationIds: [1],
  primaryStationId: 1,
  regionKeys: [],
  reason: '',
};
const original = { ...base, id: 1, employeeCode: 'NV00001', createdAt: null, updatedAt: null, userId: null, username: '' } as Employee;
const ctx = { original: null, requiresLicense: false };

describe('validateEmployee', () => {
  it('hồ sơ hợp lệ → không lỗi', () => {
    expect(validateEmployee(base, ctx)).toEqual({});
  });

  it('thiếu họ tên / loại; email sai', () => {
    expect(validateEmployee({ ...base, fullName: '  ', employeeTypeId: null, email: 'abc' }, ctx)).toEqual({
      fullName: expect.any(String),
      employeeTypeId: expect.any(String),
      email: expect.any(String),
    });
  });

  it('loại requires_license → bắt buộc hạng và hạn', () => {
    const e = validateEmployee(base, { ...ctx, requiresLicense: true });
    expect(Object.keys(e).sort()).toEqual(['license', 'licenseExpiry']);
  });

  it('left_date có khi và chỉ khi trạng thái left; không trước ngày vào làm', () => {
    expect(validateEmployee({ ...base, statusCode: 'left' }, ctx).leftDate).toBeTruthy();
    expect(validateEmployee({ ...base, leftDate: '2026-11-01' }, ctx).leftDate).toBeTruthy();
    expect(validateEmployee({ ...base, statusCode: 'left', leftDate: '2026-09-01' }, ctx).leftDate).toBeTruthy();
    expect(validateEmployee({ ...base, statusCode: 'left', leftDate: '2026-11-01' }, ctx)).toEqual({});
  });

  it('lý do bắt buộc khi sửa hồ sơ mà đổi loại, trạm, khu vực hoặc sang trạng thái khác working', () => {
    const c = { original, requiresLicense: false };
    expect(validateEmployee({ ...base, fullName: 'Tên mới' }, c)).toEqual({});
    for (const change of [{ employeeTypeId: 3 }, { stationIds: [1, 2] }, { primaryStationId: 2 }, { regionKeys: ['hcm'] }, { statusCode: 'suspended' }]) {
      expect(validateEmployee({ ...base, ...change }, c).reason).toBeTruthy();
      expect(validateEmployee({ ...base, ...change, reason: 'Điều chuyển' }, c).reason).toBeUndefined();
    }
    expect(needsReason({ ...base, employeeTypeId: 3 }, null)).toBe(false);
  });
});
