// Public API của entity "customer-account": tài khoản khách đặt vé online (hồ sơ, đăng nhập / đăng ký / OTP, luật mật khẩu). KHÁC entity "customer"
// (khách suy từ vé, dành cho trang Admin).
export type { CustomerProfile, OtpPurpose, OtpSent, RegisterInput, ResetPasswordInput } from './model/types';
export {
  cleanOtp,
  isValidOtp,
  MAX_FULL_NAME_LENGTH,
  MIN_PASSWORD_LENGTH,
  OTP_LENGTH,
  passwordError,
  validateLogin,
  validateRegister,
  validateReset,
} from './model/validation';
export type { LoginErrors, RegisterErrors, RegisterField, RegisterForm, ResetErrors } from './model/validation';
export { useCustomerAccount } from './model/useCustomerAccount';
export type { CustomerAccountState } from './model/useCustomerAccount';
export * as customerAccountApi from './api/customerAccountApi';
export { customerAccountQueries, refreshCustomerAccount } from './api/customerAccountQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadCustomerAccountMock = () => import('./api/mock/customerAccountMock');
