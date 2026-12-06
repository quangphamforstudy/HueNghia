import { bulkCall, asRow, asRows, nullIfEmpty, optNum, optStr, optTime, reqBool, reqEnum, reqNum, reqStr, reqStrList, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { normalizePlate } from '../model/lib';
import type { LayoutSeat, SeatLayout, SeatLayoutInput, Vehicle, VehicleInput, VehicleScope, VehicleStaff, VehicleType, VehicleTypeInput } from '../model/types';

/**
 * API module Thiết lập vận tải. Đây là HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON bám đúng tên cột ERD
 * (snake_case); mọi ánh xạ sang model nằm ở file này. Quy ước chung:
 *   GET    /admin/<tài-nguyên>             → danh sách (gồm cả bản ghi xoá mềm — frontend lọc theo deleted_at)
 *   POST   /admin/<tài-nguyên>             → tạo
 *   PATCH  /admin/<tài-nguyên>/:key        → sửa (đủ trường của form, hoặc riêng { is_active } khi bật/tắt).
 *                                            vehicle_types còn nhận `is_deleted` (true = xoá mềm, false = khôi phục) để form
 *                                            "Sửa loại xe" lưu mọi thay đổi trong MỘT yêu cầu / một giao dịch.
 *   DELETE /admin/<tài-nguyên>/:key        → seat_layouts / vehicle_types: xoá mềm (set deleted_at); vehicles: xoá thật.
 *                                            CHẶN CỨNG: còn được tham chiếu thì trả 409 { error: { code: 'IN_USE', message } }, message
 *                                            nêu ai đang dùng (xem entities/transport/model/usage.ts):
 *                                            sơ đồ là mặc định của loại xe chưa xóa, loại xe còn xe, xe đã có chuyến/phơi. Muốn ngừng
 *                                            dùng thì PATCH { is_active: false } (luôn được phép).
 *   POST   /admin/<tài-nguyên>/:id/restore → khôi phục bản ghi xoá mềm (seat_layouts, vehicle_types); 409 NAME_EXISTS nếu tên đã bị mục chưa xóa khác dùng
 *   Màn "Ghế xe" (seat_codes) đã BỎ: mã ghế + tầng do form Sơ đồ ghế sinh và lưu thẳng vào layout_seats (BACKEND_TODO C12).
 */

const SCOPES = ['line', 'shuttle'] as const;

/* ---------- mapping ---------- */

const toLayoutSeat = (r: Row): LayoutSeat => ({
  seatCode: reqStr(r, 'seat_code'),
  floor: reqNum(r, 'floor') === 2 ? 2 : 1,
  sortOrder: reqNum(r, 'sort_order'),
  label: optStr(r, 'label'),
  isHidden: reqBool(r, 'is_hidden'),
});

const toSeatLayout = (r: Row): SeatLayout => ({
  id: reqNum(r, 'id'),
  name: reqStr(r, 'name'),
  description: optStr(r, 'description'),
  isDoubleDeck: reqBool(r, 'is_double_deck'),
  colsPerRow: reqNum(r, 'cols_per_row') === 3 ? 3 : 2,
  driverSeatLabel: optStr(r, 'driver_seat_label'),
  isActive: reqBool(r, 'is_active'),
  deletedAt: optTime(r, 'deleted_at'),
  seats: (Array.isArray(r.seats) ? asRows(r.seats) : []).map(toLayoutSeat).sort((a, b) => a.sortOrder - b.sortOrder),
});

const toVehicleType = (r: Row): VehicleType => ({
  id: reqNum(r, 'id'),
  name: reqStr(r, 'name'),
  description: optStr(r, 'description'),
  scope: reqEnum<VehicleScope>(r, 'scope', SCOPES),
  isPassenger: reqBool(r, 'is_passenger'),
  isCargo: reqBool(r, 'is_cargo'),
  seatCount: optNum(r, 'seat_count') ?? 0, // null khi loại xe dùng sơ đồ
  defaultLayoutId: optNum(r, 'default_layout_id'),
  amenities: r.amenities == null ? [] : reqStrList(r, 'amenities'),
  isActive: reqBool(r, 'is_active'),
  deletedAt: optTime(r, 'deleted_at'),
});

const toVehicle = (r: Row): Vehicle => ({
  id: reqNum(r, 'id'),
  plate: reqStr(r, 'plate'),
  vehicleTypeId: reqNum(r, 'vehicle_type_id'),
  isActive: reqBool(r, 'is_active'),
  note: optStr(r, 'note'),
  defaultDriverId: optNum(r, 'default_driver_id'),
  defaultHelperId: optNum(r, 'default_helper_id'),
});

/* ---------- seat_layouts + layout_seats ---------- */

function layoutBody(i: SeatLayoutInput) {
  return {
    name: i.name.trim(),
    description: nullIfEmpty(i.description),
    is_double_deck: i.isDoubleDeck,
    cols_per_row: i.colsPerRow,
    driver_seat_label: nullIfEmpty(i.driverSeatLabel),
    is_active: i.isActive,
    seats: i.seats.map((s, idx) => ({
      seat_code: s.seatCode,
      // Tầng của ô ghế lưu ở layout_seats.floor (thuộc về sơ đồ, không còn danh mục seat_codes).
      floor: s.floor,
      sort_order: idx,
      label: nullIfEmpty(s.label),
      is_hidden: s.isHidden,
    })),
  };
}

/** GET /admin/seat-layouts → [{ ...seat_layouts, seats: [layout_seats] }] */
export async function listSeatLayouts(signal?: AbortSignal): Promise<SeatLayout[]> {
  return asRows(await request('/admin/seat-layouts', { signal })).map(toSeatLayout);
}
/** POST /admin/seat-layouts { ...seat_layouts, seats: [...] } — ghi cả sơ đồ lẫn danh sách ghế trong 1 giao dịch. */
export async function createSeatLayout(input: SeatLayoutInput): Promise<void> {
  await request('/admin/seat-layouts', { method: 'POST', body: layoutBody(input) });
}
/** PATCH /admin/seat-layouts/:id — `seats` thay thế toàn bộ layout_seats của sơ đồ. */
export async function updateSeatLayout(id: number, input: SeatLayoutInput): Promise<void> {
  await request(`/admin/seat-layouts/${id}`, { method: 'PATCH', body: layoutBody(input) });
}
export async function restoreSeatLayout(id: number): Promise<void> {
  await request(`/admin/seat-layouts/${id}/restore`, { method: 'POST' });
}
export async function setSeatLayoutActive(id: number, isActive: boolean): Promise<void> {
  await request(`/admin/seat-layouts/${id}`, { method: 'PATCH', body: { is_active: isActive } });
}
export async function deleteSeatLayout(id: number): Promise<void> {
  await request(`/admin/seat-layouts/${id}`, { method: 'DELETE' });
}
/** A3: xoá nhiều trong MỘT request → kết quả từng id (`settleBulk` ở shared/api đọc theo thứ tự đã chọn). */
export const deleteSeatLayouts = (ids: number[]) => bulkCall('/admin/seat-layouts/delete-many', { ids });

/* ---------- vehicle_types ---------- */

function typeBody(i: VehicleTypeInput) {
  return {
    name: i.name.trim(),
    description: nullIfEmpty(i.description),
    scope: i.scope,
    is_passenger: i.isPassenger,
    is_cargo: i.isCargo,
    // Số chỗ chỉ lưu khi không có sơ đồ (xe trung chuyển); có sơ đồ thì suy ra từ sơ đồ nên gửi null. Không chở khách = 0 (CHECK).
    seat_count: !i.isPassenger ? 0 : i.defaultLayoutId != null ? null : i.seatCount,
    // ERD CHECK: không chở khách thì không có sơ đồ mặc định.
    default_layout_id: i.isPassenger ? i.defaultLayoutId : null,
    amenities: i.amenities,
    is_active: i.isActive,
  };
}

/** GET /admin/vehicle-types → [vehicle_types row] */
export async function listVehicleTypes(signal?: AbortSignal): Promise<VehicleType[]> {
  return asRows(await request('/admin/vehicle-types', { signal })).map(toVehicleType);
}
export async function createVehicleType(input: VehicleTypeInput): Promise<void> {
  await request('/admin/vehicle-types', { method: 'POST', body: typeBody(input) });
}
/** `deleted` (tuỳ chọn): đặt/bỏ xoá mềm cùng lúc với các trường khác — backend ghi nguyên tử, không để dữ liệu đổi một nửa. */
export async function updateVehicleType(id: number, input: VehicleTypeInput, deleted?: boolean): Promise<void> {
  await request(`/admin/vehicle-types/${id}`, { method: 'PATCH', body: { ...typeBody(input), ...(deleted === undefined ? {} : { is_deleted: deleted }) } });
}
export async function setVehicleTypeActive(id: number, isActive: boolean): Promise<void> {
  await request(`/admin/vehicle-types/${id}`, { method: 'PATCH', body: { is_active: isActive } });
}
export async function deleteVehicleType(id: number): Promise<void> {
  await request(`/admin/vehicle-types/${id}`, { method: 'DELETE' });
}
/** A3: xoá nhiều trong MỘT request → kết quả từng id (`settleBulk` ở shared/api đọc theo thứ tự đã chọn). */
export const deleteVehicleTypes = (ids: number[]) => bulkCall('/admin/vehicle-types/delete-many', { ids });
export async function restoreVehicleType(id: number): Promise<void> {
  await request(`/admin/vehicle-types/${id}/restore`, { method: 'POST' });
}

/* ---------- vehicles ---------- */

function vehicleBody(i: VehicleInput) {
  return {
    plate: normalizePlate(i.plate),
    vehicle_type_id: i.vehicleTypeId,
    is_active: i.isActive,
    note: nullIfEmpty(i.note),
    default_driver_id: i.defaultDriverId,
    default_helper_id: i.defaultHelperId,
  };
}

/** GET /admin/vehicle-staff → [{ id, employee_code, full_name, kind: 'driver' | 'helper', is_active }] — nguồn của ô Tài xế / Phụ xe mặc định. */
export async function listVehicleStaff(signal?: AbortSignal): Promise<VehicleStaff[]> {
  return asRows(await request('/admin/vehicle-staff', { signal })).map((r) => ({
    id: reqNum(r, 'id'),
    employeeCode: reqStr(r, 'employee_code'),
    fullName: reqStr(r, 'full_name'),
    kind: reqEnum<'driver' | 'helper'>(r, 'kind', ['driver', 'helper'] as const),
    isActive: reqBool(r, 'is_active'),
  }));
}

/** GET /admin/vehicles → [vehicles row] */
export async function listVehicles(signal?: AbortSignal): Promise<Vehicle[]> {
  return asRows(await request('/admin/vehicles', { signal })).map(toVehicle);
}
export async function createVehicle(input: VehicleInput): Promise<Vehicle> {
  return toVehicle(asRow(await request('/admin/vehicles', { method: 'POST', body: vehicleBody(input) })));
}
export async function updateVehicle(id: number, input: VehicleInput): Promise<void> {
  await request(`/admin/vehicles/${id}`, { method: 'PATCH', body: vehicleBody(input) });
}
/** DELETE /admin/vehicles/:id — 409 khi xe đang gắn với chuyến/phơi; lý do lấy từ thông báo của backend. */
/** PATCH /admin/vehicles/:id { is_active } — Tắt = ngừng hoạt động (khác Xoá: không mất lịch sử). */
export async function setVehicleActive(id: number, isActive: boolean): Promise<void> {
  await request(`/admin/vehicles/${id}`, { method: 'PATCH', body: { is_active: isActive } });
}
export async function deleteVehicle(id: number): Promise<void> {
  await request(`/admin/vehicles/${id}`, { method: 'DELETE' });
}
/** A3: xoá nhiều trong MỘT request → kết quả từng id (`settleBulk` ở shared/api đọc theo thứ tự đã chọn). */
export const deleteVehicles = (ids: number[]) => bulkCall('/admin/vehicles/delete-many', { ids });
