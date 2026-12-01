import type { LoginCredentials, LoginFieldErrors } from './types';

/**
 * Chỉ kiểm tra "đã nhập chưa". ERD không quy định độ dài/định dạng tên đăng nhập hay mật khẩu,
 * nên frontend không tự đặt luật — tránh chặn nhầm tài khoản hợp lệ. Mật khẩu KHÔNG trim
 * (khoảng trắng có thể là một phần mật khẩu).
 */
export function validateCredentials(values: LoginCredentials): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  if (!values.username.trim()) errors.username = 'Vui lòng nhập tên đăng nhập.';
  if (!values.password) errors.password = 'Vui lòng nhập mật khẩu.';
  return errors;
}
