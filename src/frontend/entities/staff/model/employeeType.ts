import { defineQuery, OPERATION_WRITES, useQuery } from '@/shared/api';
import { listCatalogGroups, listCatalogPermissions } from '../api/employeeTypeApi';

/**
 * Loại nhân viên theo ERD v3.2 (bảng `employee_types`, `employee_type_permissions`) và danh mục quyền (`permission_groups`, `permissions`).
 * Quyền của nhân viên và tài khoản lấy từ LOẠI (không còn bảng roles).
 * v3.0 bỏ nhóm công việc, chức năng làm việc, ca: việc duy nhất còn cần của nhóm là bằng lái, chuyển thành cờ requires_license trên loại.
 */

/** permission_groups { key PK, label, sort_order } */
export interface CatalogGroup {
  key: string;
  label: string;
  sortOrder: number;
}

/** permissions { key PK, group_key, label, description, protects_holder, sort_order } */
export interface CatalogPermission {
  key: string;
  groupKey: string;
  label: string;
  description: string;
  /** true = người có quyền này thuộc nhóm được bảo vệ (manage_hr, manage_accounts), chỉ admin gốc sửa. */
  protectsHolder: boolean;
  sortOrder: number;
}

export interface CatalogGroupWithItems extends CatalogGroup {
  items: CatalogPermission[];
}

export interface EmployeeType {
  id: number;
  /** Mã hiển thị (UK, không sửa sau khi tạo); KHÔNG dùng để rẽ logic. */
  code: string;
  name: string;
  /** true = bắt buộc hạng và hạn bằng lái (trigger T1). */
  requiresLicense: boolean;
  /** false = ngừng dùng cho nhân viên mới, vẫn giữ lịch sử (thay nút Xóa). */
  isActive: boolean;
  note: string;
  /** employee_type_permissions.permission_key — rỗng = loại 0 quyền, hợp lệ. */
  permissions: string[];
  /** employee_type_grantable_permissions — quyền người thuộc loại được phép cấp cho người khác; chỉ loại nhóm HR có, không chứa quyền protects_holder. */
  grantablePermissions: string[];
  /** Số nhân viên thuộc loại (kể cả đã nghỉ) — dùng để báo số người bị ảnh hưởng khi đổi requires_license. */
  employeeCount: number;
  createdAt: number | null;
  /** updated_at — mốc chống ghi đè khi sửa (C1, expected_updated_at). */
  updatedAt: number | null;
}

/** Mã loại (code) KHÔNG có ở đây: hệ thống sinh từ tên lúc tạo, không nhập, không sửa. */
export interface EmployeeTypeInput {
  name: string;
  requiresLicense: boolean;
  isActive: boolean;
  note: string;
  permissions: string[];
  grantablePermissions: string[];
}

export type EmployeeTypeField = 'name';
export type EmployeeTypeErrors = Partial<Record<EmployeeTypeField, string>>;

/**
 * Kiểm tra form loại nhân viên: tên bắt buộc. Không có ràng buộc giữa các cờ; loại 0 quyền hợp lệ; quyền protects_holder
 * không có trong form loại thường (giao diện ẩn).
 */
export function validateEmployeeType(f: EmployeeTypeInput): EmployeeTypeErrors {
  const e: EmployeeTypeErrors = {};
  if (!f.name.trim()) e.name = 'Nhập tên loại nhân viên.';
  return e;
}

/* ---------- danh mục quyền ---------- */

export interface PermissionCatalog {
  groups: CatalogGroupWithItems[];
}

/** Nhóm theo permission_groups.sort_order, quyền trong nhóm theo sort_order; nhóm rỗng bị bỏ; quyền có nhóm lạ vẫn hiện (nhãn là mã nhóm). */
export function buildCatalogGroups(groups: CatalogGroup[], permissions: CatalogPermission[]): CatalogGroupWithItems[] {
  const known = new Set(groups.map((g) => g.key));
  const extra = [...new Set(permissions.map((p) => p.groupKey))].filter((k) => !known.has(k)).map((k, i) => ({ key: k, label: k, sortOrder: 1000 + i }));
  return [...groups, ...extra]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((g) => ({ ...g, items: permissions.filter((p) => p.groupKey === g.key).sort((a, b) => a.sortOrder - b.sortOrder) }))
    .filter((g) => g.items.length);
}

/** Nhóm quyền + quyền — dùng chung giữa các màn (danh mục gần như không đổi nên giữ ngưỡng đệm mặc định 30 giây). */
const permissionCatalogQuery = defineQuery({
  queryKey: ['staff', 'permissionCatalog'],
  queryFn: async ({ signal }): Promise<PermissionCatalog> => {
    const [groups, permissions] = await Promise.all([listCatalogGroups(signal), listCatalogPermissions(signal)]);
    return { groups: buildCatalogGroups(groups, permissions) };
  },
  keepOnWrite: OPERATION_WRITES,
});

export function usePermissionCatalog() {
  return useQuery(permissionCatalogQuery);
}
