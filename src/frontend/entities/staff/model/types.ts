/**
 * Nhân sự & phân quyền — model frontend ánh xạ ERD module M08/M09 (đọc/ghi qua api/staffApi.ts).
 */

/** employment_statuses { code PK, name, locks_account, is_system, sort_order } */
export interface EmploymentStatus {
  code: string;
  name: string;
  /** true = nhân viên ở trạng thái này không đăng nhập được. */
  locksAccount: boolean;
  isSystem: boolean;
  sortOrder: number;
}

/** Mã trạng thái hệ thống: working luôn mở tài khoản, left luôn khóa và bắt buộc left_date. */
export const STATUS_WORKING = 'working';
export const STATUS_LEFT = 'left';

/** employees (+ employee_stations, employee_scope_regions đang áp dụng, + username của users) — ERD v3.2. */
export interface Employee {
  id: number;
  /** NV00001...; hệ thống cấp, không sửa. */
  employeeCode: string;
  employeeTypeId: number;
  fullName: string;
  phoneNumber: string;
  email: string;
  address: string;
  /** Hạng bằng lái; bắt buộc (cùng hạn) khi loại hiện tại có requires_license. */
  license: string;
  /** YYYY-MM-DD, rỗng = không theo dõi. */
  licenseExpiry: string;
  hiredDate: string;
  /** Có giá trị khi và chỉ khi statusCode = 'left'. */
  leftDate: string;
  statusCode: string;
  note: string;
  createdAt: number | null;
  /** updated_at — mốc chống ghi đè khi sửa (C1, expected_updated_at). */
  updatedAt: number | null;
  /** users.user_id / users.username; null / '' = chưa có tài khoản. */
  userId: string | null;
  username: string;
  /** employee_stations đang áp dụng (valid_to IS NULL). */
  stationIds: number[];
  /** Trạm chính, thuộc stationIds; null khi chưa gán trạm. */
  primaryStationId: number | null;
  /** employee_scope_regions đang áp dụng — mã khu vực (region.code, cũng là Station.region). */
  regionKeys: string[];
}

/** Hồ sơ nhân viên gửi lên. Mã NV do hệ thống cấp; tài khoản gắn ở màn Tài khoản. `reason` bắt buộc theo điều kiện ở validateEmployee. */
export type EmployeeInput = Omit<Employee, 'id' | 'employeeCode' | 'createdAt' | 'updatedAt' | 'userId' | 'username' | 'employeeTypeId'> & {
  employeeTypeId: number | null;
  reason: string;
};

/**
 * Trạm đang active (GET /stations) — chỉ id + tên + khu vực để chọn trạm làm việc / phạm vi xem ở form nhân viên.
 * Cố ý KHÔNG dùng Station của entities/network: đây là hình chiếu khác (endpoint riêng, khu vực theo mã region.code) và FSD cấm
 * entity này import entity kia. Bản đầy đủ của trạm (địa chỉ, hotline, thứ tự...) thuộc entities/network.
 */
export interface Station {
  id: number;
  name: string;
  /** Mã khu vực (region.code) của trạm. */
  region: string;
  /** Tên khu vực để hiển thị. */
  regionName: string;
}
