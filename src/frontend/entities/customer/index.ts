// Public API của entity "customer" (khách hàng suy từ SĐT trên vé: danh sách, khách thường xuyên, khu vực hay rước khách; tài khoản đăng nhập của khách: khóa / mở / buộc đặt lại / đổi SĐT).
export * from './model/types';
export { ACCOUNT_STATUS_LABEL, ACCOUNT_FILTER_OPTIONS, LOYAL_MIN_TRIPS, MAX_REASON_LENGTH, reasonError } from './model/lib';
export * as customerApi from './api/customerApi';
export { customerQueries } from './api/customerQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadCustomerMock = () => import('./api/mock/customerMock');
