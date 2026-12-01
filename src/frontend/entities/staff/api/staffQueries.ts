import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import { listEmployeeTypes } from './employeeTypeApi';
import { listEmployees, listEmploymentStatuses, listStations } from './staffApi';

/** Nhân sự — danh mục Admin: không đổi khi bán vé / trung chuyển / kết phơi / kế toán (keepOnWrite). */
export const staffQueries = {
  employees: () => defineQuery({ queryKey: ['staff', 'employees'], queryFn: ({ signal }) => listEmployees(signal), keepOnWrite: OPERATION_WRITES }),
  /** Admin gốc không cần danh sách nhân viên ở Cấu hình nhân sự (`enabled` = false → [], không gọi API); bật thì dùng chung khoá với employees(). */
  employeesIf: (enabled: boolean) =>
    defineQuery({
      queryKey: enabled ? ['staff', 'employees'] : ['staff', 'employees', 'disabled'],
      queryFn: ({ signal }) => (enabled ? listEmployees(signal) : Promise.resolve([])),
      keepOnWrite: OPERATION_WRITES,
    }),
  stations: () => defineQuery({ queryKey: ['staff', 'stations'], queryFn: ({ signal }) => listStations(signal), keepOnWrite: OPERATION_WRITES }),
  employmentStatuses: () =>
    defineQuery({ queryKey: ['staff', 'employmentStatuses'], queryFn: ({ signal }) => listEmploymentStatuses(signal), keepOnWrite: OPERATION_WRITES }),
  employeeTypes: () => defineQuery({ queryKey: ['staff', 'employeeTypes'], queryFn: ({ signal }) => listEmployeeTypes(signal), keepOnWrite: OPERATION_WRITES }),
};
