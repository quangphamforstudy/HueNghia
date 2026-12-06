import {
  asRow,
  asRows,
  expectedUpdatedAt,
  nullIfEmpty,
  optNum,
  optStr,
  optStrOrNull,
  optTime,
  reqBool,
  reqNum,
  reqNumList,
  reqStr,
  reqStrList,
  request,
  requestWithHeaders,
} from '@/shared/api';
import type { Row } from '@/shared/api';
import type { Employee, EmployeeInput, EmploymentStatus, Station } from '../model/types';

/**
 * API module Nhân sự & phân quyền (M08/M09). Đây là HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON
 * bám đúng tên cột ERD (snake_case); mọi ánh xạ sang model nằm ở file này, UI không biết tới DTO.
 * Bắt buộc (req*) = khoá, mã, tên, cờ; tuỳ chọn (opt*) = cột ERD được phép null.
 */

const toStatus = (r: Row): EmploymentStatus => ({
  code: reqStr(r, 'code'),
  name: reqStr(r, 'name'),
  locksAccount: reqBool(r, 'locks_account'),
  isSystem: reqBool(r, 'is_system'),
  sortOrder: optNum(r, 'sort_order') ?? 0,
});
const toEmployee = (r: Row): Employee => ({
  id: reqNum(r, 'id'),
  employeeCode: reqStr(r, 'employee_code'),
  employeeTypeId: reqNum(r, 'employee_type_id'),
  fullName: reqStr(r, 'full_name'),
  phoneNumber: optStr(r, 'phone_number'),
  email: optStr(r, 'email'),
  address: optStr(r, 'address'),
  license: optStr(r, 'license'),
  licenseExpiry: optStr(r, 'license_expiry'),
  hiredDate: optStr(r, 'hired_date'),
  leftDate: optStr(r, 'left_date'),
  statusCode: reqStr(r, 'status_code'),
  note: optStr(r, 'note'),
  createdAt: optTime(r, 'created_at'),
  updatedAt: optTime(r, 'updated_at'),
  userId: optStrOrNull(r, 'user_id'),
  username: optStr(r, 'username'),
  stationIds: reqNumList(r, 'station_ids'),
  primaryStationId: optNum(r, 'primary_station_id'),
  regionKeys: reqStrList(r, 'region_keys'),
});
/* ---------- employees ---------- */

// Nhân viên / trạng thái gọi backend. Dev chạy không có backend (VITE_DEV_MOCK_DATA): kho cục bộ employeeStore.ts trả lời qua bộ chặn request
// do tầng app đăng ký (app/index.tsx) — module này không biết tới dữ liệu giả.

/** GET /admin/employment-statuses → [{ code, name, locks_account, is_system, sort_order }] */
export async function listEmploymentStatuses(signal?: AbortSignal): Promise<EmploymentStatus[]> {
  return asRows(await request('/admin/employment-statuses', { signal })).map(toStatus);
}

/**
 * GET /admin/employees → [{ id, employee_code, employee_type_id, full_name, phone_number, email, address, license, license_expiry,
 *   hired_date, left_date, status_code, note, created_at, user_id, username,
 *   station_ids: [id], primary_station_id, region_keys: [key] }]
 */
export async function listEmployees(signal?: AbortSignal): Promise<Employee[]> {
  return asRows(await request('/admin/employees', { signal })).map(toEmployee);
}

/** Một trang nhân viên + tổng số dòng khớp bộ lọc `q`. */
export interface EmployeePage {
  items: Employee[];
  total: number;
}

/** Đúng 500 = trần `limit` của backend. */
const MAX_PAGE_SIZE = 500;

/**
 * GET /admin/employees?limit&offset&q → [nhân viên của trang], header `X-Total-Count` = tổng số dòng khớp `q` (backend trả header khi có `limit` hoặc `q`).
 * `q` lọc theo mã / tên / SĐT / tài khoản (không phân biệt hoa thường, tối đa 100 ký tự). Phản hồi KHÔNG có header (dữ liệu giả, máy chủ cũ trả hết danh sách)
 * thì coi là danh sách đầy đủ và cắt trang ở đây — màn không phải phân biệt hai trường hợp.
 */
export async function listEmployeesPage(p: { q: string; page: number; pageSize: number }, signal?: AbortSignal): Promise<EmployeePage> {
  const limit = Math.min(Math.max(1, Math.floor(p.pageSize)), MAX_PAGE_SIZE);
  const offset = Math.max(0, (Math.floor(p.page) - 1) * limit);
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  const q = p.q.trim().slice(0, 100);
  if (q) params.set('q', q);
  const { data, headers } = await requestWithHeaders(`/admin/employees?${params}`, { signal });
  const rows = asRows(data).map(toEmployee);
  const header = headers.get('X-Total-Count');
  const total = header == null ? NaN : Number(header);
  if (Number.isInteger(total) && total >= 0) return { items: rows, total };
  return { items: rows.slice(offset, offset + limit), total: rows.length };
}

function employeeBody(e: EmployeeInput) {
  return {
    employee_type_id: e.employeeTypeId,
    full_name: e.fullName.trim(),
    phone_number: nullIfEmpty(e.phoneNumber),
    email: nullIfEmpty(e.email),
    address: nullIfEmpty(e.address),
    license: nullIfEmpty(e.license),
    license_expiry: nullIfEmpty(e.licenseExpiry),
    hired_date: nullIfEmpty(e.hiredDate),
    left_date: nullIfEmpty(e.leftDate),
    status_code: e.statusCode,
    note: nullIfEmpty(e.note),
    station_ids: e.stationIds,
    primary_station_id: e.primaryStationId,
    region_keys: e.regionKeys,
    reason: nullIfEmpty(e.reason),
  };
}

/** POST /admin/employees { ...hồ sơ } → backend cấp employee_code (employee_code_seq), không nhận mã từ client. */
export async function createEmployee(input: EmployeeInput): Promise<void> {
  await request('/admin/employees', { method: 'POST', body: employeeBody(input) });
}

/** GET /admin/employees/:id → một nhân viên (cùng dạng phần tử danh sách); không có → 404. */
export async function getEmployee(id: number, signal?: AbortSignal): Promise<Employee> {
  return toEmployee(asRow(await request(`/admin/employees/${id}`, { signal })));
}

/**
 * PATCH /admin/employees/:id { ...hồ sơ, expected_updated_at? } — đổi loại/trạng thái/trạm/khu vực thì backend ghi 4 bảng lịch sử, kèm reason.
 * `expected` = updated_at của bản đang sửa: người khác đã lưu sau mốc này → 409 STALE (C1). Không gửi = không kiểm.
 */
export async function updateEmployee(id: number, input: EmployeeInput, expected?: number | null): Promise<void> {
  await request(`/admin/employees/${id}`, { method: 'PATCH', body: { ...employeeBody(input), expected_updated_at: expectedUpdatedAt(expected) } });
}

/* ---------- stations (module Trạm xe) ---------- */

/**
 * GET /stations → [{ id, name, region, region_name }] — trạm đang active của module Trạm xe, sắp theo thứ tự tỉnh rồi thứ tự trạm.
 * region = region.code (employee_scope_regions lưu theo mã này). Khi chạy dev có VITE_DEV_MOCK_DATA thì dữ liệu giả của
 * entities/network trả lời, nên thêm/sửa/tắt trạm ở trang Trạm xe là form nhân viên thấy ngay.
 */
export async function listStations(signal?: AbortSignal): Promise<Station[]> {
  return asRows(await request('/stations', { signal })).map((r) => ({
    id: reqNum(r, 'id'),
    name: reqStr(r, 'name'),
    region: reqStr(r, 'region'),
    regionName: reqStr(r, 'region_name'),
  }));
}
