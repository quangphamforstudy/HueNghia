import { describe, expect, it } from 'vitest';
import { addedPermissions, exceedsCeiling, isProtectedEmployee, protectedKeysOf } from './delegation';

const ceiling = new Set(['sell_ticket', 'book_ticket', 'manage_stations']);

describe('trần ủy quyền', () => {
  it('chỉ phần quyền được thêm mới bị xét', () => {
    expect(addedPermissions(['sell_ticket', 'print_trip'], ['sell_ticket', 'book_ticket'])).toEqual(['book_ticket']);
  });

  it('quyền đã có từ loại cũ không xét lại dù nằm ngoài trần', () => {
    // print_trip ngoài trần nhưng đã có từ trước → vẫn giữ được
    expect(exceedsCeiling(['print_trip'], ['print_trip', 'sell_ticket'], ceiling)).toEqual([]);
  });

  it('thêm quyền ngoài trần → báo đúng quyền vượt', () => {
    expect(exceedsCeiling(['sell_ticket'], ['sell_ticket', 'manage_hr', 'print_trip'], ceiling)).toEqual(['manage_hr', 'print_trip']);
  });

  it('chuyển sang loại ít quyền hơn / loại 0 quyền luôn được; gán lần đầu xét toàn bộ quyền', () => {
    expect(exceedsCeiling(['sell_ticket', 'print_trip'], ['sell_ticket'], ceiling)).toEqual([]);
    expect(exceedsCeiling(['print_trip'], [], ceiling)).toEqual([]);
    expect(exceedsCeiling([], ['sell_ticket', 'print_trip'], ceiling)).toEqual(['print_trip']);
  });
});

describe('nhóm được bảo vệ', () => {
  const catalog = {
    groups: [
      { items: [{ key: 'sell_ticket', protectsHolder: false }] },
      {
        items: [
          { key: 'manage_hr', protectsHolder: true },
          { key: 'manage_accounts', protectsHolder: true },
          { key: 'view_staff_stats', protectsHolder: false },
        ],
      },
    ],
  };
  const keys = protectedKeysOf(catalog);
  const types = [
    { id: 1, permissions: ['sell_ticket'] },
    { id: 2, permissions: ['manage_accounts', 'view_staff_stats'] },
  ];

  it('quyền protects_holder lấy theo danh mục', () => {
    expect([...keys].sort()).toEqual(['manage_accounts', 'manage_hr']);
  });

  it('nhân viên thuộc loại có quyền protects_holder là nhóm được bảo vệ; loại thường / không rõ loại thì không', () => {
    expect(isProtectedEmployee({ employeeTypeId: 2 }, types, keys)).toBe(true);
    expect(isProtectedEmployee({ employeeTypeId: 1 }, types, keys)).toBe(false);
    expect(isProtectedEmployee(undefined, types, keys)).toBe(false);
  });
});
