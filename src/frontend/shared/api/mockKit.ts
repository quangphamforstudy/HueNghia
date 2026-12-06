import { ApiError } from './apiError';

/**
 * Lỗi API giả cho kho dữ liệu giả của dev (VITE_DEV_MOCK_DATA): cùng hình dạng lỗi backend trả (status, code, message tiếng Việt)
 * để giao diện xử lý y như thật. Chỉ các kho nạp động dùng — không vào bản build production.
 */
export const mockApiError = (status: number, code: string, message: string) => new ApiError(status, code, message, message);

/** Kho giả làm như backend C1: body có `expected_updated_at` khác updated_at hiện tại → 409 STALE. */
export function mockCheckFresh(current: unknown, body: unknown): void {
  const expected = (body as { expected_updated_at?: unknown } | null)?.expected_updated_at;
  if (typeof expected !== 'string' || !expected) return;
  if (typeof current !== 'string' || Date.parse(current) !== Date.parse(expected))
    throw mockApiError(409, 'STALE', 'Bản ghi vừa được người khác thay đổi, vui lòng tải lại.');
}

/**
 * Trạng thái phơi mà kho giả Kết phơi (entities/closing) đã đổi sau Khởi hành / Re-open / Đóng Re-open — kho giả Đặt vé đọc để
 * thẻ phơi và khóa bán vé đổi theo (hai entity không import chéo nhau). Chỉ dev; backend thật tự có trạng thái ở trips.status.
 */
export const mockTripStatus = new Map<number, 'departed' | 'reopened'>();

/** Xe / tài xế / phụ xe của một phơi trong kho giả. */
export interface MockTripCrew {
  vehicle_id: number | null;
  driver_id: number | null;
  helper_id: number | null;
}
/**
 * Xe / tài xế / phụ xe mà kho giả Phơi xe (entities/trip) đang giữ — ghi lúc nạp và mỗi lần lưu (Chỉ định xe, sửa / tạo phơi). Kho giả
 * Đặt vé đọc để thẻ phơi, form "Chỉ định xe" và khóa "Phơi chưa có xe" đổi theo (hai entity không import chéo nhau). Chỉ dev; backend thật
 * đọc thẳng trips.vehicle_id / driver_id / helper_id.
 */
export const mockTripCrew = new Map<number, MockTripCrew>();

/**
 * Khách đang đăng nhập trong kho giả (entity customer-account ghi lúc đăng nhập / đăng xuất; kho giả Đặt vé đọc để biết ai đặt vé và liệt kê
 * đơn của người đó — hai entity không import chéo nhau). Chỉ dev; backend thật dùng cookie phiên khách.
 */
export const mockCustomerSession: { phone: string | null; name: string } = { phone: null, name: '' };
