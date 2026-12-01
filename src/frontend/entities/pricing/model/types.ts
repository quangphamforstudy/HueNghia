/**
 * Giá vé — model frontend ánh xạ Plan/ERD_Gia.mmd: station_price (giá theo cặp trạm đi → trạm đến + LOẠI XE, dùng chung mọi tuyến)
 * và khung giá route_price_frame (+ _vehicle / _from / _to) chỉ để gom hiển thị trong 1 tuyến. Khung KHÔNG lưu giá: các cặp suy ra
 * = tập đi × tập đến (bỏ cặp đi = đến), giá đọc từ station_price; backend tính sẵn giá từng loại xe của khung khi trả danh sách.
 */

/** Giá 1 loại xe trong khung (route_price_frame_vehicle + giá suy ra từ station_price). */
export interface FrameFare {
  /** Tên loại xe (vehicle_type.name, scope line); '' = khung cũ chưa gắn loại xe. */
  vehicleType: string;
  /** Giá ghế đơn; null = chưa có giá (chưa cặp nào có dòng giá, không có giá chờ). */
  price: number | null;
  /** Giá ghế đôi; 0 = không có giá riêng (bán ghế đôi tạm tính giá đơn × 2). */
  doubleSeatPrice: number;
  /** true = giá chờ (pending_*): khung chưa có cặp, giá sẽ áp khi có đủ điểm đi + điểm đến. */
  pending: boolean;
}

/** route_price_frame + tập điểm đi / điểm đến + các loại xe. Khoá = (routeId, frameId). */
export interface PriceFrame {
  routeId: number;
  frameId: string;
  fromStationIds: number[];
  toStationIds: number[];
  vehicles: FrameFare[];
  /** Lần sửa cuối của khung (MỚI, xem BACKEND_TODO): thêm / sửa trạm, loại xe, giá. null khi backend chưa trả. */
  updatedAt: number | null;
  /** employees.employee_code người sửa cuối; '' khi chưa có. */
  updatedByCode: string;
  updatedByName: string;
}

/** 1 loại xe gửi lên khi thêm/sửa khung; price null = loại xe chưa có giá (chỉ dùng khi thêm trạm, không ghi station_price). */
export interface FrameVehicleInput {
  vehicleType: string;
  price: number | null;
  doubleSeatPrice: number;
}

export interface PriceFrameInput {
  fromStationIds: number[];
  toStationIds: number[];
  vehicles: FrameVehicleInput[];
}

/** 1 cặp (trạm đi → trạm đến, loại xe) của khung. */
export interface FarePair {
  from: number;
  to: number;
  vehicleType: string;
}
