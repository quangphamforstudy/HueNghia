/**
 * Thiết lập vận tải — model frontend ánh xạ ERD (Plan/erd): seat_layouts, layout_seats,
 * vehicle_types, vehicles. Cột `permission_key` do backend gán (DEFAULT + CHECK) nên frontend không có/không gửi.
 */

export type SeatFloor = 1 | 2;

/**
 * layout_seats — 1 ô ghế trong sơ đồ. Mã ghế do form Sơ đồ ghế sinh (chữ cái + số theo tầng, vd A1 / B1); màn "Ghế xe" (danh mục
 * seat_codes) đã bỏ — mã ghế và tầng thuộc về từng sơ đồ (BACKEND_TODO C12).
 */
export interface LayoutSeat {
  seatCode: string;
  /** layout_seats.floor: 1 = tầng dưới, 2 = tầng trên. */
  floor: SeatFloor;
  /** Thứ tự vẽ; vị trí hàng/cột suy ra từ sortOrder + colsPerRow. */
  sortOrder: number;
  /** Tên hiển thị tuỳ chỉnh; rỗng = dùng mã ghế. */
  label: string;
  /** Ô ẩn = KHÔNG CÓ GHẾ (lối đi, cầu thang…): không tính vào số ghế, không bán. */
  isHidden: boolean;
}

export type ColsPerRow = 2 | 3;

/** seat_layouts + layout_seats (backend trả kèm `seats`). */
export interface SeatLayout {
  id: number;
  name: string;
  description: string;
  isDoubleDeck: boolean;
  colsPerRow: ColsPerRow;
  /** Tên ô tài xế (rỗng = "Tài xế"). Ghế tài xế luôn hiện, không ẩn được. */
  driverSeatLabel: string;
  isActive: boolean;
  deletedAt: number | null;
  seats: LayoutSeat[];
}

export type VehicleScope = 'line' | 'shuttle';

/** vehicle_types */
export interface VehicleType {
  id: number;
  name: string;
  description: string;
  scope: VehicleScope;
  isPassenger: boolean;
  isCargo: boolean;
  /** Số chỗ nhập tay — chỉ có ý nghĩa khi loại xe KHÔNG dùng sơ đồ (xe trung chuyển). Có sơ đồ thì số chỗ tính từ sơ đồ (số ô không ẩn) và API lưu null. */
  seatCount: number;
  /** null nếu loại xe không chở khách. */
  defaultLayoutId: number | null;
  /** Tiện nghi hiện trên trang khách (Wifi, sạc USB…): tối đa 20 mục × 50 ký tự; rỗng = trang khách ẩn dòng tiện nghi. */
  amenities: string[];
  isActive: boolean;
  deletedAt: number | null;
}

/** vehicles — không xoá mềm; xoá thật và backend chặn khi xe còn được dùng. */
export interface Vehicle {
  id: number;
  /** Viết hoa, bỏ khoảng trắng. */
  plate: string;
  vehicleTypeId: number;
  isActive: boolean;
  note: string;
  /** employees.id (kind = driver); null = chưa gán. */
  defaultDriverId: number | null;
  /** employees.id (kind = helper); chỉ xe tuyến mới có phụ xe. */
  defaultHelperId: number | null;
}

/** Nhân viên chọn được làm tài xế / phụ xe (lơ xe) mặc định — theo loại nhân viên `kind` trong DB (GET /admin/vehicle-staff). */
export interface VehicleStaff {
  id: number;
  employeeCode: string;
  fullName: string;
  kind: 'driver' | 'helper';
  isActive: boolean;
}

/* ---------- Dữ liệu form gửi lên (đầu vào của API và của validation) ---------- */

export type SeatLayoutInput = Omit<SeatLayout, 'id' | 'deletedAt'>;
export type VehicleTypeInput = Omit<VehicleType, 'id' | 'deletedAt'>;
export type VehicleInput = Omit<Vehicle, 'id' | 'vehicleTypeId'> & { vehicleTypeId: number | null };
