// Public API của entity "staff" (nhân sự & phân quyền) — các layer trên chỉ import từ đây.
export type { Employee, EmploymentStatus, Station } from './model/types';
export { STATUS_LEFT, STATUS_WORKING } from './model/types';
export {
  canAssignRegion,
  regionKeysOf,
  regionLabel,
  stationLockReason,
  storedStationIds,
  toEmployeeInput,
  visibleStationIds,
  worksAtStation,
  canHaveAccount,
} from './model/lib';
export * as staffApi from './api/staffApi';
export { staffQueries } from './api/staffQueries';
export type { EmployeeInput } from './model/types';
export { needsReason, validateEmployee } from './model/validation';
export type { EmployeeErrors, EmployeeField } from './model/validation';

// Loại nhân viên theo ERD v3.2 (employee_types) và danh mục quyền — dùng ở màn Cấu hình nhân sự.
export type {
  CatalogGroup,
  CatalogGroupWithItems,
  CatalogPermission,
  EmployeeType,
  EmployeeTypeErrors,
  EmployeeTypeField,
  EmployeeTypeInput,
  PermissionCatalog,
} from './model/employeeType';
export { buildCatalogGroups, usePermissionCatalog, validateEmployeeType } from './model/employeeType';
export * as employeeTypeApi from './api/employeeTypeApi';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký bộ chặn request. */
export const loadStaffMocks = () =>
  Promise.all([import('./api/employeeStore'), import('./api/employeeTypeStore')]).then(([e, t]) => [e.handleEmployeeRequest, t.handleEmployeeTypeRequest]);
export { addedPermissions, exceedsCeiling, isProtectedEmployee, protectedKeysOf } from './model/delegation';
export { PermissionPicker } from './ui/PermissionPicker';
export { CheckGroupPicker } from './ui/CheckGroupPicker';
export type { CheckGroup } from './ui/CheckGroupPicker';
