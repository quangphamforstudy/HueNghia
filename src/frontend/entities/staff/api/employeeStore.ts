import { mockApiError, mockCheckFresh } from '@/shared/api';
import { deepClone, sameSet } from '@/shared/lib';
import { employeeTypeInfo } from './employeeTypeStore';

/**
 * Kho dữ liệu CỤC BỘ của màn Quản lý nhân viên (employees + trạng thái làm việc theo ERD v3.2; danh sách trạm lấy từ module Trạm xe) khi dev chạy không có backend: đọc/ghi ở đây,
 * trong bộ nhớ trang (F5 là về dữ liệu ban đầu). Trả đúng hình dạng JSON của hợp đồng ở staffApi.ts và mô phỏng các quy tắc chính của employees.
 * Chưa mô phỏng: quyền sửa người khác (quy tắc a–d), ghi lịch sử, tài khoản (users).
 */

type Row = Record<string, unknown>;

const err = mockApiError;
const clone = deepClone;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const DAY = 86_400_000;

const STATUSES = [
  { code: 'working', name: 'Đang làm việc', locks_account: false, is_system: true, sort_order: 1 },
  { code: 'suspended', name: 'Tạm ngưng', locks_account: true, is_system: true, sort_order: 2 },
  { code: 'left', name: 'Nghỉ việc', locks_account: true, is_system: true, sort_order: 3 },
];

const emp = (id: number, type: number, name: string, over: Row = {}): Row => ({
  id,
  employee_code: `NV${String(id).padStart(5, '0')}`,
  employee_type_id: type,
  full_name: name,
  phone_number: null,
  email: null,
  address: null,
  license: null,
  license_expiry: null,
  hired_date: '2025-03-01',
  left_date: null,
  status_code: 'working',
  note: null,
  created_at: new Date(Date.now() - 200 * DAY).toISOString(),
  updated_at: new Date(Date.now() - 200 * DAY).toISOString(),
  user_id: null,
  username: null,
  station_ids: [],
  primary_station_id: null,
  region_keys: [],
  ...over,
});

// station_ids / region_keys khớp dữ liệu giả của module Trạm xe (entities/network/api/mock): trạm 1–6, khu vực SG, BD, CT, AG.
// Lưu theo ERD: station_ids chỉ là trạm gán lẻ + trạm chính; trạm thuộc khu vực đang gán không có dòng riêng.
const employees: Row[] = [
  emp(1, 1, 'Phạm Thu Hà', {
    phone_number: '0901000001',
    email: 'ha.pham@huenghia.vn',
    user_id: 'u-hr',
    username: 'ha.hr',
    station_ids: [2],
    primary_station_id: 2,
    region_keys: ['SG', 'BD', 'CT', 'AG'],
  }),
  emp(2, 6, 'Nguyễn Văn An', { phone_number: '0901000002', user_id: 'u-an', username: 'an.tongdai', station_ids: [2], primary_station_id: 2 }),
  emp(3, 7, 'Trần Thị Bích', {
    phone_number: '0901000003',
    email: 'bich.tran@huenghia.vn',
    user_id: 'u-bich',
    username: 'bich.phongve',
    station_ids: [2],
    primary_station_id: 2,
    region_keys: ['SG'],
  }),
  emp(4, 3, 'Lê Văn Cường', { phone_number: '0901000004', license: 'FC', license_expiry: '2027-05-20', station_ids: [3], primary_station_id: 3 }),
  emp(5, 3, 'Võ Minh Dũng', { phone_number: '0901000005', license: 'E', license_expiry: '2026-11-02', station_ids: [5], primary_station_id: 5 }),
  emp(6, 4, 'Đặng Quốc Em', {
    phone_number: '0901000006',
    user_id: 'u-em',
    username: 'em.phuxe',
    station_ids: [5],
    primary_station_id: 5,
    status_code: 'suspended',
    note: 'Nghỉ ốm dài ngày',
  }),
  emp(7, 2, 'Hoàng Thị Phương', { phone_number: '0901000007', status_code: 'left', left_date: '2026-08-31' }),
];

function apply(row: Row, b: Row, isNew: boolean) {
  const full_name = str(b.full_name);
  if (!full_name) throw err(400, 'NAME_REQUIRED', 'Nhập họ tên nhân viên.');
  const typeId = Number(b.employee_type_id);
  const type = employeeTypeInfo(typeId);
  if (!type) throw err(400, 'TYPE_REQUIRED', 'Chọn loại nhân viên.');
  if (type.is_active === false && (isNew || typeId !== row.employee_type_id)) throw err(409, 'TYPE_INACTIVE', 'Loại nhân viên này đã ngừng dùng.');
  const license = str(b.license) || null;
  const license_expiry = str(b.license_expiry) || null;
  if (type.requires_license && (!license || !license_expiry)) throw err(400, 'LICENSE_REQUIRED', 'Loại này bắt buộc nhập hạng và hạn bằng lái.');
  const status = STATUSES.find((s) => s.code === b.status_code);
  if (!status) throw err(400, 'STATUS_INVALID', 'Trạng thái không hợp lệ.');
  const left_date = str(b.left_date) || null;
  if ((status.code === 'left') !== !!left_date) throw err(400, 'LEFT_DATE', 'Ngày nghỉ việc chỉ có khi trạng thái là Nghỉ việc.');
  const hired_date = str(b.hired_date) || null;
  if (left_date && hired_date && left_date < hired_date) throw err(400, 'LEFT_BEFORE_HIRED', 'Ngày nghỉ việc không được trước ngày vào làm.');
  // Trạm có tồn tại không là việc của backend (FK employee_stations → station); kho này không đọc được danh mục trạm của module khác.
  const station_ids = list<number>(b.station_ids).map(Number);
  const primary = b.primary_station_id == null ? null : Number(b.primary_station_id);
  if (station_ids.length ? primary == null || !station_ids.includes(primary) : primary != null) {
    throw err(400, 'PRIMARY_STATION', 'Có trạm thì phải có đúng một trạm chính trong các trạm đã chọn.');
  }
  const region_keys = list<string>(b.region_keys);

  const next: Row = {
    employee_type_id: typeId,
    full_name,
    phone_number: str(b.phone_number) || null,
    email: str(b.email) || null,
    address: str(b.address) || null,
    license,
    license_expiry,
    hired_date,
    left_date,
    status_code: status.code,
    note: str(b.note) || null,
    station_ids,
    primary_station_id: primary,
    region_keys,
  };
  // Lý do bắt buộc khi sửa hồ sơ đã có mà đổi loại, trạm (kể cả trạm chính), khu vực hoặc sang trạng thái khác working.
  const changed =
    !isNew &&
    (next.employee_type_id !== row.employee_type_id ||
      !sameSet(station_ids, row.station_ids as number[]) ||
      primary !== row.primary_station_id ||
      !sameSet(region_keys, row.region_keys as string[]) ||
      (status.code !== row.status_code && status.code !== 'working'));
  if (changed && !str(b.reason)) throw err(400, 'REASON_REQUIRED', 'Nhập lý do khi đổi loại, trạm, khu vực hoặc trạng thái.');
  Object.assign(row, next);
}

/** Xử lý một "request" của màn này; trả undefined nếu đường dẫn không thuộc màn này. */
export function handleEmployeeRequest(path: string, method: string, body: unknown): unknown {
  const b = (body ?? {}) as Row;
  if (method === 'GET') {
    if (path === '/admin/employment-statuses') return clone(STATUSES);
    if (path === '/admin/employees' || path.startsWith('/admin/employees?')) {
      // Giống backend: `q` lọc theo mã / tên / SĐT / tài khoản; limit / offset do staffApi.listEmployeesPage cắt khi không có header tổng số.
      const q = (new URLSearchParams(path.split('?')[1] ?? '').get('q') ?? '').trim().toLowerCase();
      const hit = (e: Row) => [e.employee_code, e.full_name, e.phone_number, e.username].some((v) => typeof v === 'string' && v.toLowerCase().includes(q));
      return clone(q ? employees.filter(hit) : employees);
    }
    const one = /^\/admin\/employees\/(\d+)$/.exec(path); // A4: GET theo id
    if (one) {
      const row = employees.find((e) => e.id === Number(one[1]));
      if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy nhân viên.');
      return clone(row);
    }
    return undefined;
  }
  if (method === 'POST' && path === '/admin/employees') {
    const row = emp(Math.max(0, ...employees.map((e) => Number(e.id))) + 1, 0, '', { created_at: new Date().toISOString() });
    apply(row, b, true);
    employees.push(row);
    return null;
  }
  const m = /^\/admin\/employees\/(\d+)$/.exec(path);
  if (method === 'PATCH' && m) {
    const row = employees.find((e) => e.id === Number(m[1]));
    if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy nhân viên.');
    mockCheckFresh(row.updated_at, b); // C1
    apply(row, b, false);
    row.updated_at = new Date().toISOString();
    return null;
  }
  return undefined;
}
