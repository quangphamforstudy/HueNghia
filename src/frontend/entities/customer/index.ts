// Public API của entity "customer" (khách hàng suy từ SĐT trên vé: danh sách, khách thường xuyên, khu vực hay rước khách) — chỉ đọc.
export * from './model/types';
export { LOYAL_MIN_TRIPS } from './model/lib';
export * as customerApi from './api/customerApi';
export { customerQueries } from './api/customerQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadCustomerMock = () => import('./api/mock/customerMock');
