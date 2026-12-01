import { mockApiError } from '@/shared/api';
import { deepClone } from '@/shared/lib';

/**
 * Dữ liệu giả CHỈ ĐỌC của Thiết lập vận tải khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true) — đủ để các màn khác (Phơi xe,
 * Tuyến xe, Quản lý giá) có loại xe / xe / tài xế để chọn. Ghi (thêm / sửa / xoá) trả lỗi rõ ràng: sửa danh mục này cần backend thật.
 * Tên loại xe trùng dữ liệu giả của Quản lý giá ("Giường nằm 34", "Giường nằm 36") để tra được giá.
 */

type Row = Record<string, unknown>;

const vehicleType = (id: number, name: string, scope: 'line' | 'shuttle', seat_count: number): Row => ({
  id,
  name,
  description: null,
  scope,
  is_passenger: true,
  is_cargo: false,
  seat_count,
  default_layout_id: null,
  is_active: true,
  deleted_at: null,
});

const db: Record<string, Row[]> = {
  '/admin/vehicle-types': [
    vehicleType(1, 'Giường nằm 34', 'line', 34),
    vehicleType(2, 'Giường nằm 36', 'line', 36),
    vehicleType(3, 'Limousine 9 chỗ', 'shuttle', 9),
  ],
  '/admin/vehicles': [
    [1, '67B-012.34', 1, null, null],
    [2, '67B-045.67', 1, null, null],
    [3, '67B-089.10', 1, null, null],
    [4, '67B-111.22', 2, null, null],
    [5, '67B-333.44', 2, null, null],
    [6, '67A-555.66', 3, 104, null], // xe trung chuyển: chỉ có tài xế mặc định
  ].map(([id, plate, vehicle_type_id, default_driver_id, default_helper_id]) => ({
    id,
    plate,
    vehicle_type_id,
    is_active: true,
    note: null,
    default_driver_id,
    default_helper_id,
  })),
  '/admin/vehicle-staff': [
    [101, 'NV00004', 'Lê Văn Cường', 'driver'],
    [102, 'NV00005', 'Võ Minh Dũng', 'driver'],
    [103, 'NV00008', 'Phan Thanh Hải', 'driver'],
    [104, 'NV00009', 'Đỗ Quang Huy', 'driver'],
    [201, 'NV00006', 'Đặng Quốc Em', 'helper'],
    [202, 'NV00010', 'Bùi Văn Khoa', 'helper'],
    [203, 'NV00011', 'Ngô Minh Lâm', 'helper'],
  ].map(([id, employee_code, full_name, kind]) => ({ id, employee_code, full_name, kind, is_active: true })),
  '/admin/seat-layouts': [],
};

/** Trả undefined nếu đường dẫn không thuộc module này (để request đi tiếp tới backend thật). */
export function handleTransportMock(path: string, method: string): unknown {
  const base = /^\/admin\/(vehicle-types|vehicles|vehicle-staff|seat-layouts)(?:\/|$)/.exec(path);
  if (!base) return undefined;
  if (method === 'GET' && path in db) return deepClone(db[path]);
  throw mockApiError(501, 'MOCK_READ_ONLY', 'Dữ liệu giả của Thiết lập vận tải chỉ để xem — chạy với backend thật để thêm / sửa / xoá.');
}
