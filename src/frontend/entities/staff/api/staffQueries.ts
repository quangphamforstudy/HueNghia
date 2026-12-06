import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import { listEmployeeTypes } from './employeeTypeApi';
import { listEmployees, listEmployeesPage, listEmploymentStatuses, listStations } from './staffApi';
import type { Employee } from '../model/types';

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
  /**
   * Một trang nhân viên (backend phân trang theo `q`). `enabled` = false → trang rỗng, không gọi API (khoá riêng nên không đè dữ liệu thật).
   * Ghi vào /admin/employees đánh dấu cũ như danh sách đầy đủ.
   */
  employeesPage: (enabled: boolean, q: string, page: number, pageSize: number) =>
    defineQuery({
      queryKey: enabled ? ['staff', 'employees', 'page', q, page, pageSize] : ['staff', 'employees', 'page', 'disabled'],
      queryFn: ({ signal }) => (enabled ? listEmployeesPage({ q, page, pageSize }, signal) : Promise.resolve({ items: [], total: 0 })),
      keepOnWrite: OPERATION_WRITES,
    }),
  /**
   * Hồ sơ nhân viên của chính người đăng nhập (tra theo tài khoản, lọc đúng user_id) — để tính phạm vi trạm mà không tải cả danh sách.
   * Trả [hồ sơ] hoặc [] (không có hồ sơ gắn tài khoản); `enabled` = false → [] không gọi API.
   */
  myEmployee: (enabled: boolean, userId: string, username: string) =>
    defineQuery({
      queryKey: enabled ? ['staff', 'employees', 'mine', userId, username] : ['staff', 'employees', 'mine', 'disabled'],
      queryFn: async ({ signal }): Promise<Employee[]> => {
        if (!enabled) return [];
        const page = await listEmployeesPage({ q: username, page: 1, pageSize: 50 }, signal);
        return page.items.filter((e) => e.userId === userId);
      },
      keepOnWrite: OPERATION_WRITES,
    }),
  stations: () => defineQuery({ queryKey: ['staff', 'stations'], queryFn: ({ signal }) => listStations(signal), keepOnWrite: OPERATION_WRITES }),
  employmentStatuses: () =>
    defineQuery({ queryKey: ['staff', 'employmentStatuses'], queryFn: ({ signal }) => listEmploymentStatuses(signal), keepOnWrite: OPERATION_WRITES }),
  employeeTypes: () => defineQuery({ queryKey: ['staff', 'employeeTypes'], queryFn: ({ signal }) => listEmployeeTypes(signal), keepOnWrite: OPERATION_WRITES }),
};
