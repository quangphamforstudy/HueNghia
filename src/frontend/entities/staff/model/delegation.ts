/**
 * Trần ủy quyền (ERD quy tắc e, n): người thuộc loại nhóm nhân sự chỉ trao được các quyền nằm trong
 * employee_type_grantable_permissions của loại mình. Chỉ phần quyền ĐƯỢC THÊM mới bị xét: quyền đã có từ trước không xét lại,
 * bỏ bớt quyền / chuyển sang loại ít quyền hơn luôn được. Người trao KHÔNG cần tự có quyền đó.
 * Frontend chỉ giới hạn lựa chọn trên giao diện — backend bắt buộc kiểm lại khi lưu.
 */

/** Quyền có trong `next` mà chưa có trong `prev`. */
export function addedPermissions(prev: readonly string[], next: readonly string[]): string[] {
  const had = new Set(prev);
  return next.filter((k) => !had.has(k));
}

/** Các quyền được thêm (prev → next) nằm ngoài trần; rỗng = trao được. */
export function exceedsCeiling(prev: readonly string[], next: readonly string[], ceiling: ReadonlySet<string>): string[] {
  return addedPermissions(prev, next).filter((k) => !ceiling.has(k));
}

/** Các quyền mang protects_holder (ERD: manage_hr, manage_accounts) theo danh mục quyền của backend. */
export function protectedKeysOf(catalog: { groups: { items: { key: string; protectsHolder: boolean }[] }[] }): Set<string> {
  return new Set(
    catalog.groups
      .flatMap((g) => g.items)
      .filter((p) => p.protectsHolder)
      .map((p) => p.key),
  );
}

/**
 * Nhóm được bảo vệ (ERD quy tắc c): nhân viên thuộc LOẠI chứa quyền protects_holder — bất kể trạng thái, khoá hay chưa có tài khoản.
 * Chỉ admin gốc sửa hồ sơ, tài khoản, tạo tài khoản cho nhóm này. Tài khoản admin gốc (không có hồ sơ) xét ở nơi gọi.
 */
export function isProtectedEmployee(
  emp: { employeeTypeId: number } | undefined,
  types: readonly { id: number; permissions: readonly string[] }[],
  protectedKeys: ReadonlySet<string>,
): boolean {
  const type = emp && types.find((t) => t.id === emp.employeeTypeId);
  return !!type && type.permissions.some((k) => protectedKeys.has(k));
}
