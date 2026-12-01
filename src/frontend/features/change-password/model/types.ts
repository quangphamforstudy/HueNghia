export interface ChangePasswordValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export type ChangePasswordField = keyof ChangePasswordValues;

export type ChangePasswordFieldErrors = Partial<Record<ChangePasswordField, string>>;

/**
 * Lỗi đổi mật khẩu frontend phân biệt được (backend trả trong body { error: { code, message } }):
 *  - INVALID_CURRENT_PASSWORD: mật khẩu hiện tại sai (so với users.password_hash).
 *  - WEAK_PASSWORD: mật khẩu mới không đạt chính sách — chính sách do BACKEND quy định (ERD không nêu),
 *    nên frontend hiển thị nguyên `message` backend gửi kèm.
 *  - SESSION_EXPIRED: HTTP 401 — phiên hết hạn/bị thu hồi giữa chừng → về trang đăng nhập.
 *  - TOO_MANY_ATTEMPTS / NETWORK_ERROR / UNKNOWN: như ở đăng nhập.
 */
export type ChangePasswordErrorCode = 'INVALID_CURRENT_PASSWORD' | 'WEAK_PASSWORD' | 'SESSION_EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'NETWORK_ERROR' | 'UNKNOWN';
