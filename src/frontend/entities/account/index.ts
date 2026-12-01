// Public API của entity "account" (tài khoản truy cập hệ thống — bảng users).
export type { Account } from './model/types';
export * as accountApi from './api/accountApi';
export { accountQueries } from './api/accountQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký bộ chặn request. */
export const loadAccountMock = () => import('./api/accountStore').then((m) => m.handleAccountRequest);
export type { AccountInput } from './api/accountApi';
export { validateAccount } from './model/validation';
export type { AccountErrors, AccountField } from './model/validation';
