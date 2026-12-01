import { asRow, asRows, expectedUpdatedAt, nullIfEmpty, optNum, optStr, optTime, reqBool, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type { CatalogGroup, CatalogPermission, EmployeeType, EmployeeTypeInput } from '../model/employeeType';

/**
 * API Loại nhân viên và danh mục quyền (ERD v3.2). HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON bám đúng tên cột ERD (snake_case).
 * Admin gốc ghi mọi loại; HR (manage_hr) ghi loại THƯỜNG trong trần ủy quyền (ERD quy tắc n — giao diện giới hạn, backend phải kiểm lại khi lưu).
 * Lỗi quy tắc trả 4xx kèm error.message tiếng Việt để hiện nguyên văn.
 * Dev chạy không có backend (VITE_DEV_MOCK_DATA): kho cục bộ employeeTypeStore.ts trả lời qua bộ chặn request do tầng app đăng ký (app/index.tsx).
 */

const toGroup = (r: Row): CatalogGroup => ({ key: reqStr(r, 'key'), label: reqStr(r, 'label'), sortOrder: optNum(r, 'sort_order') ?? 0 });
const toPermission = (r: Row): CatalogPermission => ({
  key: reqStr(r, 'key'),
  groupKey: reqStr(r, 'group_key'),
  label: reqStr(r, 'label'),
  description: optStr(r, 'description'),
  protectsHolder: reqBool(r, 'protects_holder'),
  sortOrder: optNum(r, 'sort_order') ?? 0,
});
const toType = (r: Row): EmployeeType => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  name: reqStr(r, 'name'),
  requiresLicense: reqBool(r, 'requires_license'),
  isActive: reqBool(r, 'is_active'),
  note: optStr(r, 'note'),
  permissions: reqStrList(r, 'permissions'),
  grantablePermissions: reqStrList(r, 'grantable_permissions'),
  employeeCount: reqNum(r, 'employee_count'),
  createdAt: optTime(r, 'created_at'),
  updatedAt: optTime(r, 'updated_at'),
});

/** GET /admin/permission-groups → [{ key, label, sort_order }] */
export async function listCatalogGroups(signal?: AbortSignal): Promise<CatalogGroup[]> {
  return asRows(await request('/admin/permission-groups', { signal })).map(toGroup);
}

/** GET /admin/permission-catalog → [{ key, group_key, label, description, protects_holder, sort_order }] */
export async function listCatalogPermissions(signal?: AbortSignal): Promise<CatalogPermission[]> {
  return asRows(await request('/admin/permission-catalog', { signal })).map(toPermission);
}

/**
 * GET /admin/employee-types → [{ id, code, name, requires_license, is_active, note, created_at,
 *   permissions: [key], grantable_permissions: [key], employee_count }]
 *   employee_count = số nhân viên thuộc loại (kể cả đã nghỉ)
 *   Loại nhóm HR = loại có quyền protects_holder (không có cột riêng); chỉ loại này có grantable_permissions.
 */
export async function listEmployeeTypes(signal?: AbortSignal): Promise<EmployeeType[]> {
  return asRows(await request('/admin/employee-types', { signal })).map(toType);
}

function body(input: EmployeeTypeInput) {
  return {
    name: input.name.trim(),
    requires_license: input.requiresLicense,
    is_active: input.isActive,
    note: nullIfEmpty(input.note),
    permissions: input.permissions,
    grantable_permissions: input.grantablePermissions,
  };
}

/**
 * POST /admin/employee-types { name, requires_license, is_active, note, permissions, grantable_permissions } — KHÔNG gửi code:
 * backend sinh code từ tên (bỏ dấu, chữ thường, _; trùng thì thêm _2, _3...), không đổi về sau (trigger T6).
 */
export async function createEmployeeType(input: EmployeeTypeInput): Promise<void> {
  await request('/admin/employee-types', { method: 'POST', body: body(input) });
}

/** GET /admin/employee-types/:id → một loại (cùng dạng phần tử danh sách); không có → 404. */
export async function getEmployeeType(id: number, signal?: AbortSignal): Promise<EmployeeType> {
  return toType(asRow(await request(`/admin/employee-types/${id}`, { signal })));
}

/**
 * PATCH /admin/employee-types/:id { ..., expected_updated_at? } — `code` không đổi sau khi tạo (trigger T6).
 * `expected` = updated_at của bản đang sửa: người khác đã lưu sau mốc này → 409 STALE (C1). Không gửi = không kiểm.
 */
export async function updateEmployeeType(id: number, input: EmployeeTypeInput, expected?: number | null): Promise<void> {
  await request(`/admin/employee-types/${id}`, { method: 'PATCH', body: { ...body(input), expected_updated_at: expectedUpdatedAt(expected) } });
}
