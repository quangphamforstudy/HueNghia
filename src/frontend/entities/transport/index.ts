// Public API của entity "transport" (thiết lập vận tải: sơ đồ ghế, loại xe, xe) — các layer trên chỉ import từ đây.
export type {
  ColsPerRow,
  LayoutSeat,
  SeatFloor,
  SeatLayout,
  Vehicle,
  VehicleScope,
  VehicleStaff,
  VehicleType,
  SeatLayoutInput,
  VehicleInput,
  VehicleTypeInput,
} from './model/types';
export type { SeatNaming } from './model/lib';
export {
  bookableSeatCount,
  buildLayoutSeats,
  cleanSeatPrefix,
  amenitiesToText,
  colsFor,
  displayLabel,
  DEFAULT_DRIVER_SEAT_LABEL,
  DEFAULT_SEAT_PREFIX,
  MAX_SEATS_PER_FLOOR,
  naturalCompare,
  NEW_SEAT_NAMING,
  MAX_AMENITIES,
  MAX_AMENITY_LENGTH,
  normalizePlate,
  parseAmenities,
  readSeatNaming,
  seatPrefix,
  typeSeatCount,
  usableLayout,
  SCOPE_LABEL,
} from './model/lib';
export { layoutDeleteBlock, vehicleTypeDeleteBlock } from './model/usage';
export { layoutRequired, validateSeatLayout, validateSeatNaming, validateVehicle, validateVehicleType } from './model/validation';
export type { Errors, SeatLayoutField, VehicleField, VehicleTypeField } from './model/validation';
export * as transportApi from './api/transportApi';
export { transportQueries } from './api/transportQueries';
/** Dữ liệu giả CHỈ ĐỌC cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadTransportMock = () => import('./api/mock/transportMock');
export { ActiveBadge, DeletedBadge, YesNoBadge } from './ui/StatusBadges';
export { SeatMiniPreview } from './ui/SeatMiniPreview';
