/**
 * Giữ xe (Plan/ERD_GiuXe). Tiền là số nguyên ĐỒNG; thời điểm là epoch ms. Giá và mức giảm được CHỤP vào phiếu lúc nhận xe
 * (TICKET_BAND_SNAPSHOT) nên đổi bảng giá không làm đổi phiếu cũ.
 */

/** Loại xe chọn khi nhận xe (cột vehicle_type là chuỗi tự do — backend không giới hạn danh sách này). */
export const VEHICLE_TYPES = ['Xe máy', 'Ô tô', 'Xe đạp', 'Khác'] as const;
/** Loại xe bắt buộc nhập biển số (ERD: license_plate bắt buộc với xe máy / ô tô). */
export const PLATE_REQUIRED_TYPES: readonly string[] = ['Xe máy', 'Ô tô'];

/** Một khoảng giá theo số ngày gửi (PARKING_CONFIG_BAND / TICKET_BAND_SNAPSHOT). Thứ tự mảng = band_order. */
export interface RateBand {
  /** Ngày bắt đầu (khoảng đầu = 1, khoảng sau = mốc kết thúc của khoảng trước). */
  fromDay: number;
  /** Ngày kết thúc, tính cả ngày này; trùng mốc thì khoảng đứng trước thắng. */
  throughDay: number;
  /** Giá mỗi ngày — áp cho TOÀN BỘ số ngày đã gửi. */
  dailyRate: number;
  /** Mức giảm cố định, trừ MỘT lần vào tổng phí của lượt gửi (không phải %). */
  discount: number;
}

export interface RateConfig {
  bands: RateBand[];
  updatedAt: number | null;
  updatedByName: string;
  /** Giá trị `updated_at` gốc của backend — gửi lại làm expected_updated_at để biết bảng giá có bị người khác sửa không. */
  version: string;
}

export interface ParkingTicket {
  code: string;
  vehicleType: string;
  licensePlate: string;
  customerName: string;
  phone: string;
  note: string;
  receivedAt: number;
  receivedByName: string;
  /** null = xe đang được giữ. */
  checkoutAt: number | null;
  returnedByName: string;
  /** Các trường dưới chỉ có sau khi trả xe. */
  chargedDays: number | null;
  subtotal: number | null;
  discount: number | null;
  total: number | null;
  /** Bảng giá đã chụp lúc nhận xe. */
  bands: RateBand[];
}

export type TicketStatus = 'parked' | 'returned';
export const isParked = (t: Pick<ParkingTicket, 'checkoutAt'>): boolean => t.checkoutAt === null;

export interface TicketFilters {
  q: string;
  status: '' | TicketStatus;
}

export interface TicketPage {
  items: ParkingTicket[];
  total: number;
  /** Số phiếu theo trạng thái trong phạm vi tìm kiếm hiện tại. */
  parkedCount: number;
  returnedCount: number;
}

export interface ReceiveInput {
  vehicleType: string;
  licensePlate: string;
  customerName: string;
  phone: string;
  note: string;
}

/** Một dòng của bảng giá đang soạn: số ngày kết thúc và tiền đều là CHUỖI như form giữ (tiền bằng đồng, ô nhập theo nghìn). */
export interface BandInput {
  throughDay: string;
  dailyRate: string;
  discount: string;
}
