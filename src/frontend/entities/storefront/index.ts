// Public API của entity "storefront" (trang KHÁCH HÀNG: tìm chuyến, chọn ghế, đặt vé, tra cứu vé — không cần đăng nhập) — các layer trên chỉ import từ đây.
export type {
  BookedTicket,
  BookingInput,
  PassengerInput,
  PopularRoute,
  RegionOption,
  RouteStations,
  SeatCell,
  SeatFloor,
  SiteInfo,
  StationChoice,
  TicketStatus,
  TripOffer,
  TripSearch,
} from './model/types';
export type { Band, FloorGroup, PassengerErrors, PassengerField, TripFilter } from './model/lib';
export {
  arriveAt,
  filterTrips,
  formatDuration,
  groupByFloor,
  HOUR_BANDS,
  isBookableDate,
  isValidPhone,
  MAX_SEATS_PER_BOOKING,
  normalizePhone,
  normalizeTicketNo,
  paramsToSearch,
  NO_TRIP_FILTER,
  PRICE_BANDS,
  searchToParams,
  seatColumns,
  toggleSeat,
  validatePassenger,
  vehicleTypesOf,
} from './model/lib';
export * as storefrontApi from './api/storefrontApi';
export { storefrontQueries } from './api/storefrontQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadStorefrontMock = () => import('./api/mock/storefrontMock');
