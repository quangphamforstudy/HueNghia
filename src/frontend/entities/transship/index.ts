// Public API của entity "transship" (Trung chuyển / Rước liền: khách chờ, chặng đón - trả, đợt In rước) — các layer trên chỉ import từ đây.
export type {
  AssignedTickets,
  AssignInput,
  DriverOption,
  DriverVehiclePref,
  Leg,
  LegState,
  LegStatus,
  LegTarget,
  LegUpdateInput,
  NoteEdit,
  PickupInput,
  PrintBatch,
  RowTicketStatus,
  ShuttleNotice,
  ShuttleVehicleOption,
  StationOption,
  TransshipFilters,
  TicketSheet,
  TransshipOptions,
  TransshipRow,
  TransshipTab,
} from './model/types';
export { LEG_STATUSES, TRANSSHIP_TABS } from './model/types';
export type { ListItem } from './model/lib';
export {
  bannerLabel,
  dayOfTab,
  EMPTY_FILTERS,
  filterRows,
  mergeGroupRows,
  membersOf,
  guestsOfSeats,
  hasDropoffLeg,
  hasLiveTicket,
  hasPickupLeg,
  inTimeRange,
  isWaitingGuest,
  latestBatch,
  LEG_STATUS_LABEL,
  legOf,
  legOfRow,
  legTime,
  normalizePhone,
  pickupInputOf,
  printTargets,
  printedAtOf,
  rowInTab,
  showsDropoffLeg,
  showsPickupLeg,
  suggestVehicle,
  tabCounts,
  withInserts,
  ticketSheetOf,
  TAB_LABEL,
  todayStr,
  vehicleTag,
} from './model/lib';
export { padTime, validateAssign, validateLabelTime, validateLegUpdate, validatePickup } from './model/validation';
export type { AssignCheck, AssignField, Errors, LegUpdateField, PickupField } from './model/validation';
export * as transshipApi from './api/transshipApi';
export { transshipQueries } from './api/transshipQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadTransshipMock = () => import('./api/mock/transshipMock');
