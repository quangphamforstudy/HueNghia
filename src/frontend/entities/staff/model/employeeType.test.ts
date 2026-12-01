import { describe, expect, it } from 'vitest';
import { buildCatalogGroups, validateEmployeeType } from './employeeType';
import type { CatalogPermission, EmployeeTypeInput } from './employeeType';

const form: EmployeeTypeInput = {
  name: 'Tổng đài',
  requiresLicense: false,
  isActive: true,
  note: '',
  permissions: [],
  grantablePermissions: [],
};

describe('validateEmployeeType', () => {
  it('hợp lệ → không lỗi', () => {
    expect(validateEmployeeType(form)).toEqual({});
  });

  it('tên bắt buộc (mã do hệ thống sinh, không kiểm ở form)', () => {
    expect(validateEmployeeType({ ...form, name: ' ' }).name).toBeDefined();
  });
});

const perm = (key: string, groupKey: string, sortOrder: number): CatalogPermission => ({
  key,
  groupKey,
  label: key,
  description: '',
  protectsHolder: false,
  sortOrder,
});

describe('buildCatalogGroups', () => {
  it('xếp nhóm và quyền theo sort_order, bỏ nhóm rỗng, giữ quyền có nhóm lạ', () => {
    const groups = buildCatalogGroups(
      [
        { key: 'b', label: 'B', sortOrder: 2 },
        { key: 'a', label: 'A', sortOrder: 1 },
        { key: 'empty', label: 'Rỗng', sortOrder: 3 },
      ],
      [perm('b1', 'b', 1), perm('a2', 'a', 2), perm('a1', 'a', 1), perm('z1', 'lạ', 1)],
    );
    expect(groups.map((g) => g.key)).toEqual(['a', 'b', 'lạ']);
    expect(groups[0].items.map((p) => p.key)).toEqual(['a1', 'a2']);
  });
});
