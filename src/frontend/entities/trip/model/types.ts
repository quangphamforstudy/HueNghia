/**
 * Phơi xe — model frontend ánh xạ Plan/ERD_Phoi: trips (+ trip_pickup_stations), trip_templates (+ template_pickup_stations),
 * cancel_reasons. Mã (`code`) do backend sinh. Bảng con trip_reopens / trip_manifests / trip_events thuộc luồng Khởi hành / Re-open
 * (màn bán vé), màn Phơi xe Admin chỉ đọc trạng thái.
 */

/** trips.status (CHECK). */
export type TripStatus = 'open' | 'departed' | 'reopened' | 'cancelled';

/** Cột audit chung — tên người do backend join sẵn. */
export interface TripAudit {
  createdAt: number | null;
  createdByName: string;
  updatedAt: number | null;
  updatedByName: string;
}

/** trips + trip_pickup_stations (pickupStationIds đã sắp theo sort_order). */
export interface Trip extends TripAudit {
  id: number;
  code: string;
  /** null = tạo đơn, không từ phơi mẫu. */
  templateId: number | null;
  directionId: number;
  routeId: number;
  fromStationId: number;
  toStationId: number;
  /** YYYY-MM-DD */
  departDate: string;
  /** HH:MM */
  departTime: string;
  vehicleTypeId: number;
  /** seat_layouts.id — backend gán theo sơ đồ mặc định của loại xe khi tạo / đổi loại xe. */
  layoutId: number | null;
  name: string;
  note: string;
  /** Thời lượng chạy dự kiến (phút, 1–7200); null = chưa nhập — trang khách ẩn giờ đến. */
  durationMin: number | null;
  status: TripStatus;
  vehicleId: number | null;
  driverId: number | null;
  helperId: number | null;
  pickupStationIds: number[];
  departedAt: number | null;
  cancelledAt: number | null;
  cancelReasonId: number | null;
  cancelNote: string;
  /** Số ghế bán được của sơ đồ / số ghế còn trống — backend tính (từ vé); null = chưa có số liệu. */
  seatTotal: number | null;
  seatEmpty: number | null;
}

/** Bộ lọc trang Phơi xe — gửi lên GET /admin/trips (lọc + phân trang phía server). '' = không lọc. */
export interface TripFilters {
  /** Tên, mã PX…, giờ HH:MM, biển số, tên loại xe. */
  q: string;
  /** YYYY-MM-DD */
  date: string;
  directionId: string;
  routeId: string;
  /** Trạng thái hiển thị (TripDisplayKey). */
  status: string;
}

/** Một trang phơi + tổng số phơi khớp bộ lọc. */
export interface TripPage {
  items: Trip[];
  total: number;
}

/** trip_templates + template_pickup_stations. */
export interface TripTemplate extends TripAudit {
  id: number;
  code: string;
  directionId: number;
  routeId: number;
  fromStationId: number;
  toStationId: number;
  departTime: string;
  vehicleTypeId: number;
  name: string;
  note: string;
  durationMin: number | null;
  isActive: boolean;
  pickupStationIds: number[];
}

/** cancel_reasons. */
export interface CancelReason {
  id: number;
  code: string;
  label: string;
  appliesTo: 'ticket' | 'trip' | 'no_pickup';
  sortOrder: number;
  isActive: boolean;
}

/* ---------- Dữ liệu form; khoá ngoại chưa chọn = null ---------- */

/** Phần chung của phơi và phơi mẫu. */
export interface TripPlanInput {
  directionId: number | null;
  routeId: number | null;
  fromStationId: number | null;
  toStationId: number | null;
  departTime: string;
  vehicleTypeId: number | null;
  name: string;
  note: string;
  /** Thời lượng chạy dự kiến (phút); null = không nhập. */
  durationMin: number | null;
  pickupStationIds: number[];
}

export interface TripInput extends TripPlanInput {
  departDate: string;
  vehicleId: number | null;
  driverId: number | null;
  helperId: number | null;
}

export interface TemplateInput extends TripPlanInput {
  isActive: boolean;
}

/** Đổi xe / tài xế / phụ xe (trip.change_crew) — dùng được cả khi phơi đang Re-open. */
export type CrewInput = Pick<TripInput, 'vehicleId' | 'driverId' | 'helperId'>;
