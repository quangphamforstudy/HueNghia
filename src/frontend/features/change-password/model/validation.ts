import type { ChangePasswordFieldErrors, ChangePasswordValues } from './types';

/**
 * Chỉ kiểm tra những gì chắc chắn đúng ở mọi chính sách: đã nhập đủ, mật khẩu mới khác mật khẩu cũ,
 * 2 lần nhập khớp nhau. Độ dài/độ mạnh mật khẩu do backend quy định (ERD không nêu) — frontend không
 * tự đặt luật để không lệch với backend. Không trim mật khẩu.
 */
export function validateChangePassword(v: ChangePasswordValues): ChangePasswordFieldErrors {
  const errors: ChangePasswordFieldErrors = {};
  if (!v.currentPassword) errors.currentPassword = 'Vui lòng nhập mật khẩu hiện tại.';
  if (!v.newPassword) errors.newPassword = 'Vui lòng nhập mật khẩu mới.';
  else if (v.newPassword === v.currentPassword) errors.newPassword = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
  if (!v.confirmPassword) errors.confirmPassword = 'Vui lòng nhập lại mật khẩu mới.';
  else if (v.newPassword && v.confirmPassword !== v.newPassword) errors.confirmPassword = 'Mật khẩu nhập lại không khớp.';
  return errors;
}
