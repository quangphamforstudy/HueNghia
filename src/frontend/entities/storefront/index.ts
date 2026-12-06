// Public API của entity "storefront" (trang KHÁCH HÀNG: tìm chuyến, chọn ghế, đặt vé, tra cứu vé — không cần đăng nhập) — các layer trên chỉ import từ đây.
export type {
  BookedTicket,
  BookingInput,
  MyOrder,
  PaymentOrder,
  PaymentStart,
  PaymentStatus,
  PassengerInput,
  PopularRoute,
  RegionOption,
  RouteStations,
  SeatCell,
  SeatFloor,
  ShuttleOption,
  TripShuttles,
  SiteInfo,
  SiteSettings,
  StationChoice,
  TicketStatus,
  ZaloStatus,
  TripOffer,
  TripSearch,
} from './model/types';
export type { Band, FloorGroup, PassengerErrors, PassengerField, TripFilter } from './model/lib';
export {
  arriveAt,
  bookingTotal,
  filterTrips,
  formatCutoff,
  formatDuration,
  groupByFloor,
  HOUR_BANDS,
  isBookableDate,
  isOrderCode,
  isOnlineBookable,
  isValidPhone,
  DEFAULT_BOOKING_CUTOFF_MINUTES,
  DEFAULT_HOLD_MINUTES,
  DEFAULT_MAX_SEATS_PER_BOOKING,
  MIN_HOLD_MINUTES,
  normalizePhone,
  normalizeTicketNo,
  paramsToSearch,
  PAYMENT_POLL_MS,
  PAYMENT_STATUS_INFO,
  PAYMENT_STATUS_LABEL,
  orderCodeFromParams,
  formatCountdown,
  holdRemainingMs,
  isSafeCheckoutUrl,
  NO_TRIP_FILTER,
  PRICE_BANDS,
  searchToParams,
  seatColumns,
  shuttleDelta,
  shuttleDeltaTotal,
  toggleSeat,
  validatePassenger,
  vehicleTypesOf,
} from './model/lib';
export { PAYMENT_STATUSES, ZALO_STATUSES } from './model/types';
export type { SiteSettingsErrors, SiteSettingsField, SiteSettingsForm } from './model/siteSettings';
export { SITE_LIMITS, toSiteSettingsForm, validateSiteSettings } from './model/siteSettings';
export * as storefrontApi from './api/storefrontApi';
export { storefrontQueries } from './api/storefrontQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadStorefrontMock = () => import('./api/mock/storefrontMock');
