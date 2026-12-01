// Public API của entity "pricing" (giá vé theo cặp trạm + loại xe, khung giá của tuyến) — các layer trên chỉ import từ đây.
export type { FarePair, FrameFare, FrameVehicleInput, PriceFrame, PriceFrameInput } from './model/types';
export { fareFor, frameKey, framePairs, pairClash, validateFare } from './model/lib';
export * as pricingApi from './api/pricingApi';
export { pricingQueries } from './api/pricingQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadPricingMock = () => import('./api/mock/pricingMock');
