// Public API của feature "đổi mật khẩu" (bắt buộc khi users.must_change_password = true, hoặc tự đổi).
export { ChangePasswordForm } from './ui/ChangePasswordForm';
export type { ChangePasswordFormProps } from './ui/ChangePasswordForm';
export { useChangePassword } from './model/useChangePassword';
export type { ChangePasswordValues, ChangePasswordErrorCode } from './model/types';
