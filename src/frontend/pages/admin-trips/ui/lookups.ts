import type { Direction, Route, Station } from '@/entities/network';
import { fareFor } from '@/entities/pricing';
import type { PriceFrame } from '@/entities/pricing';
import type { Vehicle, VehicleStaff, VehicleType } from '@/entities/transport';

/** Danh mục trang Phơi xe cần để hiển thị / chọn (tải 1 lần ở TripsPage, truyền xuống thẻ và modal). */
export interface TripLookups {
  directions: Direction[];
  routes: Route[];
  stations: Station[];
  /** Loại xe tuyến (scope line), cả loại đang tắt để còn hiện tên ở phơi cũ. */
  vehicleTypes: VehicleType[];
  vehicles: Vehicle[];
  staff: VehicleStaff[];
  frames: PriceFrame[];
}

export const stationName = (l: TripLookups, id: number | null) => (id == null ? '' : (l.stations.find((s) => s.id === id)?.name ?? `#${id}`));
export const typeName = (l: TripLookups, id: number | null) => (id == null ? '' : (l.vehicleTypes.find((t) => t.id === id)?.name ?? `#${id}`));
export const plateOf = (l: TripLookups, id: number | null) => (id == null ? '' : (l.vehicles.find((v) => v.id === id)?.plate ?? `#${id}`));
export const staffName = (l: TripLookups, id: number | null) => {
  if (id == null) return '';
  const s = l.staff.find((x) => x.id === id);
  return s ? `${s.fullName} (${s.employeeCode})` : `#${id}`;
};

/** Giá ghế đơn của (trạm đi, trạm đến, loại xe) từ Quản lý giá; null = cặp chưa có giá. */
export function farePrice(l: TripLookups, from: number | null, to: number | null, vehicleTypeId: number | null): number | null {
  if (from == null || to == null || vehicleTypeId == null) return null;
  return fareFor(l.frames, from, to, typeName(l, vehicleTypeId))?.price ?? null;
}
