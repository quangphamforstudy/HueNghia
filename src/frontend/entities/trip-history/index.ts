// Public API của entity "trip-history" (lịch sử phơi xe cho trang Phòng vé: khởi hành, Re-open, phơi đã hủy, diễn biến trong ngày) — chỉ đọc.
export * from './model/types';
export { DAILY_EVENT_LABEL, dailyEventTone, MANIFEST_STATUS_LABEL } from './model/lib';
export * as tripHistoryApi from './api/tripHistoryApi';
export { tripHistoryQueries } from './api/tripHistoryQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadTripHistoryMock = () => import('./api/mock/tripHistoryMock');
