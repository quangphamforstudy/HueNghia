import { sameSet } from '@/shared/lib';
import type { Employee, EmployeeInput } from './types';
import { STATUS_LEFT, STATUS_WORKING } from './types';

export type EmployeeField = 'fullName' | 'employeeTypeId' | 'email' | 'license' | 'licenseExpiry' | 'hiredDate' | 'leftDate' | 'statusCode' | 'reason';
export type EmployeeErrors = Partial<Record<EmployeeField, string>>;

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export interface EmployeeContext {
  /** Hồ sơ đang sửa; null = tạo mới. */
  original: Employee | null;
  /** employee_types.requires_license của loại đang chọn. */
  requiresLicense: boolean;
}

/** Hồ sơ đã có mà đổi loại, trạm (kể cả trạm chính), khu vực hoặc sang trạng thái khác working thì phải nhập Lý do. */
export function needsReason(f: EmployeeInput, o: Employee | null): boolean {
  if (!o) return false;
  return (
    f.employeeTypeId !== o.employeeTypeId ||
    !sameSet(f.stationIds, o.stationIds) ||
    f.primaryStationId !== o.primaryStationId ||
    !sameSet(f.regionKeys, o.regionKeys) ||
    (f.statusCode !== o.statusCode && f.statusCode !== STATUS_WORKING)
  );
}

/**
 * Kiểm tra form hồ sơ nhân viên theo ERD v3.2 (employees):
 *  - full_name, employee_type_id bắt buộc; email đúng dạng khi có.
 *  - license + license_expiry bắt buộc khi loại có requires_license (trigger T1).
 *  - left_date có giá trị khi và chỉ khi status_code = left; left_date >= hired_date (CHECK).
 *  - Lý do bắt buộc theo needsReason.
 * KHÔNG đặt luật định dạng SĐT/họ tên/hạng bằng lái — ERD để text tự do; SĐT trùng chỉ cảnh báo (backend).
 */
export function validateEmployee(f: EmployeeInput, ctx: EmployeeContext): EmployeeErrors {
  const e: EmployeeErrors = {};
  if (!f.fullName.trim()) e.fullName = 'Nhập họ tên nhân viên.';
  if (f.employeeTypeId == null) e.employeeTypeId = 'Chọn loại nhân viên.';
  if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Email không hợp lệ.';
  if (ctx.requiresLicense) {
    if (!f.license.trim()) e.license = 'Loại này bắt buộc nhập hạng bằng lái.';
    if (!f.licenseExpiry) e.licenseExpiry = 'Loại này bắt buộc nhập hạn bằng lái.';
  }
  if (f.licenseExpiry && !isDate(f.licenseExpiry)) e.licenseExpiry = 'Hạn bằng lái không hợp lệ.';
  if (f.hiredDate && !isDate(f.hiredDate)) e.hiredDate = 'Ngày vào làm không hợp lệ.';
  if (!f.statusCode) e.statusCode = 'Chọn trạng thái.';
  if (f.statusCode === STATUS_LEFT && !f.leftDate) e.leftDate = 'Trạng thái Nghỉ việc cần có ngày nghỉ việc.';
  else if (f.statusCode !== STATUS_LEFT && f.leftDate) e.leftDate = 'Chỉ nhập ngày nghỉ việc khi trạng thái là Nghỉ việc.';
  else if (f.leftDate && !isDate(f.leftDate)) e.leftDate = 'Ngày nghỉ việc không hợp lệ.';
  else if (f.leftDate && f.hiredDate && isDate(f.hiredDate) && f.leftDate < f.hiredDate) e.leftDate = 'Ngày nghỉ việc không được trước ngày vào làm.';
  if (needsReason(f, ctx.original) && !f.reason.trim()) e.reason = 'Nhập lý do khi đổi loại, trạm, khu vực hoặc trạng thái.';
  return e;
}
