import { isValidPhone, PHONE_FORMAT_MESSAGE } from '@/shared/lib';

/** OTP gồm đúng 6 chữ số. */
export const OTP_LENGTH = 6;
export const MIN_PASSWORD_LENGTH = 8;
/** bcrypt chỉ đọc 72 byte đầu; chặn từ phía form cho khớp. */
export const MAX_PASSWORD_LENGTH = 72;
export const MAX_FULL_NAME_LENGTH = 80;

/** Ô OTP chỉ nhận chữ số, tối đa 6 ký tự (dán "123 456" vẫn ra 123456). */
export const cleanOtp = (v: string): string => v.replace(/\D/g, '').slice(0, OTP_LENGTH);
export const isValidOtp = (v: string): boolean => new RegExp(`^\\d{${OTP_LENGTH}}$`).test(v);

/** Mật khẩu: 8–72 ký tự, có cả chữ và số (khớp luật backend C35). Trả câu báo lỗi, '' = hợp lệ. */
export function passwordError(pw: string): string {
  if (pw.length < MIN_PASSWORD_LENGTH) return `Mật khẩu tối thiểu ${MIN_PASSWORD_LENGTH} ký tự.`;
  if (pw.length > MAX_PASSWORD_LENGTH) return `Mật khẩu tối đa ${MAX_PASSWORD_LENGTH} ký tự.`;
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Mật khẩu phải có cả chữ và số.';
  return '';
}

export interface LoginErrors {
  phone?: string;
  password?: string;
}
export function validateLogin(v: { phone: string; password: string }): LoginErrors {
  const e: LoginErrors = {};
  if (!v.phone.trim()) e.phone = 'Vui lòng nhập số điện thoại.';
  else if (!isValidPhone(v.phone)) e.phone = PHONE_FORMAT_MESSAGE;
  if (!v.password) e.password = 'Vui lòng nhập mật khẩu.';
  return e;
}

export interface RegisterForm {
  fullName: string;
  phone: string;
  password: string;
  confirm: string;
  /** Đồng ý để nhà xe lưu SĐT và gửi vé / mã xác thực qua Zalo (NĐ 13/2023). */
  consent: boolean;
}
export type RegisterField = keyof RegisterForm;
export type RegisterErrors = Partial<Record<RegisterField, string>>;

export function validateRegister(v: RegisterForm): RegisterErrors {
  const e: RegisterErrors = {};
  if (!v.fullName.trim()) e.fullName = 'Vui lòng nhập họ và tên.';
  else if (v.fullName.trim().length > MAX_FULL_NAME_LENGTH) e.fullName = `Họ tên tối đa ${MAX_FULL_NAME_LENGTH} ký tự.`;
  if (!v.phone.trim()) e.phone = 'Vui lòng nhập số điện thoại.';
  else if (!isValidPhone(v.phone)) e.phone = PHONE_FORMAT_MESSAGE;
  const pw = passwordError(v.password);
  if (pw) e.password = pw;
  if (!e.password && v.confirm !== v.password) e.confirm = 'Mật khẩu nhập lại chưa khớp.';
  if (!v.consent) e.consent = 'Bạn cần đồng ý để nhà xe gửi vé và mã xác thực qua Zalo.';
  return e;
}

export interface ResetErrors {
  phone?: string;
  password?: string;
  confirm?: string;
}
/** Bước đặt lại mật khẩu (sau khi đã nhận OTP). */
export function validateReset(v: { phone: string; password: string; confirm: string }): ResetErrors {
  const e: ResetErrors = {};
  if (!v.phone.trim()) e.phone = 'Vui lòng nhập số điện thoại.';
  else if (!isValidPhone(v.phone)) e.phone = PHONE_FORMAT_MESSAGE;
  const pw = passwordError(v.password);
  if (pw) e.password = pw;
  else if (v.confirm !== v.password) e.confirm = 'Mật khẩu nhập lại chưa khớp.';
  return e;
}
