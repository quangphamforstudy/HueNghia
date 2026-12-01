/** Dữ liệu người dùng nhập. `username` ứng với users.username (CITEXT — không phân biệt hoa thường, so khớp ở backend). */
export interface LoginCredentials {
  username: string;
  password: string;
}

export type LoginField = keyof LoginCredentials;

export type LoginFieldErrors = Partial<Record<LoginField, string>>;

/**
 * Mã lỗi đăng nhập frontend phân biệt được. Backend trả trong body { error: { code } }.
 *  - INVALID_CREDENTIALS: sai tên đăng nhập HOẶC mật khẩu — cố ý không tách 2 trường hợp để
 *    không lộ tài khoản nào tồn tại.
 *  - ACCOUNT_INACTIVE: users.is_active = false.
 *  - SESSION_ACTIVE_OTHER_DEVICE: mật khẩu đúng nhưng tài khoản đang có phiên sống ở THIẾT BỊ KHÁC (ERD_NhatKyHoatDong v4.2,
 *    không có đường duyệt, admin gốc cũng bị chặn). HTTP 409; câu báo chung chung, backend không lộ tên thiết bị / IP / giờ của phiên kia.
 *  - TOO_MANY_ATTEMPTS: HTTP 429 (nếu backend giới hạn số lần thử).
 *  - NETWORK_ERROR: không nhận được phản hồi.
 *  - UNKNOWN: mọi lỗi còn lại.
 */
export type LoginErrorCode = 'INVALID_CREDENTIALS' | 'ACCOUNT_INACTIVE' | 'SESSION_ACTIVE_OTHER_DEVICE' | 'TOO_MANY_ATTEMPTS' | 'NETWORK_ERROR' | 'UNKNOWN';
