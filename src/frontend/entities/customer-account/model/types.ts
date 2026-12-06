/** Tài khoản khách hàng của trang đặt vé online (đăng ký bằng SĐT + OTP qua Zalo, đăng nhập bằng SĐT + mật khẩu) — BACKEND_TODO C35. */

/** Hồ sơ khách đang đăng nhập (GET /customer/me). SĐT là khoá, đã xác minh bằng OTP nên không tự sửa được. */
export interface CustomerProfile {
  id: string;
  /** KH0001... — cùng mã với khách ở trang Admin > Khách hàng. */
  code: string;
  /** SĐT chuẩn hoá 0xxxxxxxxx; là số nhận vé qua Zalo. */
  phone: string;
  fullName: string;
  email: string;
  phoneVerifiedAt: number | null;
}

/** Mục đích gửi OTP: đăng ký tài khoản mới, hoặc đặt lại mật khẩu (quên mật khẩu). */
export type OtpPurpose = 'register' | 'reset';

/** Kết quả yêu cầu gửi OTP: bao lâu nữa được gửi lại và mã còn hiệu lực bao lâu. */
export interface OtpSent {
  resendAfterSec: number;
  expiresInSec: number;
}

export interface RegisterInput {
  phone: string;
  otp: string;
  fullName: string;
  password: string;
}

export interface ResetPasswordInput {
  phone: string;
  otp: string;
  password: string;
}
