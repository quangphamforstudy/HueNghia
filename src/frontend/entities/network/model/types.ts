/**
 * Mạng lưới tuyến — model frontend ánh xạ Plan/station-erd.mmd + Plan/route-erd.mmd: region, station, stop_station,
 * direction (+ direction_via_region), route (+ route_from/to/pickup_station). Mã (`code`) luôn do backend tự sinh.
 */

/** Cột audit chung (created_at/by, updated_at/by) — tên người do backend join sẵn. */
export interface Audit {
  createdAt: number | null;
  updatedAt: number | null;
  createdByName: string;
  updatedByName: string;
  /** employees.employee_code của người sửa cuối (MỚI, xem BACKEND_TODO); '' khi backend chưa trả. */
  updatedByCode: string;
}

/** region — tỉnh/thành. `sortOrder` = thứ tự trên quãng đường A → B. */
export interface Region extends Audit {
  id: number;
  code: string;
  name: string;
  active: boolean;
  sortOrder: number;
}

/** station — trạm xe. `sortOrder` = thứ tự trong tỉnh. */
export interface Station extends Audit {
  id: number;
  code: string;
  name: string;
  address: string;
  regionId: number;
  hotlineCargo: string;
  hotlineTicket: string;
  active: boolean;
  sortOrder: number;
}

/** stop_station — điểm dừng thuộc 1 trạm. `sortOrder` = thứ tự trong trạm. */
export interface StopStation extends Audit {
  id: number;
  stationId: number;
  code: string;
  name: string;
  address: string;
  hotline: string;
  active: boolean;
  sortOrder: number;
}

/** direction + direction_via_region (viaRegionIds đã sắp theo seq). `sortOrder` = thứ tự hướng (▲▼ ở modal Cập nhật hướng). */
export interface Direction extends Audit {
  id: number;
  code: string;
  label: string;
  fromRegionId: number;
  toRegionId: number;
  viaRegionIds: number[];
  active: boolean;
  sortOrder: number;
}

/** route + route_from_station / route_to_station / route_pickup_station. `sortOrder` = thứ tự trong hướng (▲▼ ở bảng Tuyến xe). */
export interface Route extends Audit {
  id: number;
  directionId: number;
  label: string;
  abbr: string;
  /** Tên loại xe (danh mục Loại xe, nhóm xe tuyến); rỗng = không ràng buộc. */
  vehicleType: string;
  fromStationIds: number[];
  toStationIds: number[];
  pickupStationIds: number[];
  active: boolean;
  sortOrder: number;
}

/* ---------- Dữ liệu form (đầu vào của API và validation); khoá ngoại chưa chọn = null ---------- */

export type RegionInput = { name: string; active: boolean };
export type StationInput = { name: string; regionId: number | null; address: string; hotlineCargo: string; hotlineTicket: string; active: boolean };
export type StopStationInput = { stationId: number | null; name: string; address: string; hotline: string; active: boolean };
export type DirectionInput = { label: string; fromRegionId: number | null; toRegionId: number | null; viaRegionIds: number[]; active: boolean };
export type RouteInput = Omit<Route, 'id' | 'sortOrder' | 'directionId' | keyof Audit> & { directionId: number | null };
