// Public API của entity "activity-log" (Nhật ký đăng nhập: phiên, sự kiện, sổ thiết bị) — các layer trên chỉ import từ đây.
export * from './model/types';
export { BLOCK_REASON_LABEL, EVENT_TYPE_LABEL, eventSummary, formatDuration, REVOKE_REASON_LABEL } from './model/lib';
export * as authLogApi from './api/authLogApi';
export { authLogQueries } from './api/authLogQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadAuthLogMock = () => import('./api/mock/authLogMock');
