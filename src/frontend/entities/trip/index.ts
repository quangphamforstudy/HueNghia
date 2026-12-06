// Public API của entity "trip" (phơi xe, phơi mẫu, lý do hủy phơi) — các layer trên chỉ import từ đây.
export type {
  CancelReason,
  CrewInput,
  TemplateInput,
  Trip,
  TripAudit,
  TripFilters,
  TripInput,
  TripPage,
  TripPlanInput,
  TripStatus,
  TripTemplate,
} from './model/types';
export type { DirectionRegions, TripDisplayKey } from './model/lib';
export {
  canCancelTrip,
  canChangeCrew,
  canEditTrip,
  dateRange,
  pickRoute,
  suggestTripName,
  TRIP_DISPLAY_KEYS,
  TRIP_DISPLAY_LABEL,
  tripDisplayKey,
  sortTripsByDay,
  canSwitchDirection,
  directionPath,
  tripHasTickets,
  TRIP_OVERDUE_MS,
  tripSinks,
  tripNotDeparted,
} from './model/lib';
export { MAX_DURATION_MIN, MIN_DURATION_MIN, validateTemplate, validateTrip } from './model/validation';
export type { Errors, TripField, TripPlanField } from './model/validation';
export * as tripApi from './api/tripApi';
export { tripQueries } from './api/tripQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadTripMock = () => import('./api/mock/tripMock');
