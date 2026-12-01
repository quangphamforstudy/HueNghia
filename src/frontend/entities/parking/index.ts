// Public API của entity "parking" (Giữ xe: phiếu giữ xe, bảng giá theo số ngày, tính phí, mã vạch tem dán) — các layer trên chỉ import từ đây.
export type { BandInput, ParkingTicket, RateBand, RateConfig, ReceiveInput, TicketFilters, TicketPage, TicketStatus } from './model/types';
export { isParked, PLATE_REQUIRED_TYPES, VEHICLE_TYPES } from './model/types';
export { chargedDays, DAY_MS, normalizePlate, quote } from './model/pricing';
export type { Quote } from './model/pricing';
export { fromBands, fromDayOf, hasBandErrors, MAX_DAY, MAX_MONEY, toBands, validateBands, validateReceive } from './model/validation';
export type { BandErrors, BandsCheck, ReceiveField } from './model/validation';
export { parkingBarcodeSvg } from './model/barcode';
export * as parkingApi from './api/parkingApi';
export { parkingQueries } from './api/parkingQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadParkingMock = () => import('./api/mock/parkingMock');
