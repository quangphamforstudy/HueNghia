// Public API của entity "network" (mạng lưới tuyến: tỉnh, trạm xe, điểm dừng, hướng, tuyến) — các layer trên chỉ import từ đây.
export type {
  Audit,
  Direction,
  DirectionInput,
  Region,
  RegionInput,
  Route,
  RouteInput,
  Station,
  StationInput,
  StopStation,
  StopStationInput,
} from './model/types';
export type { RegionGroup } from './model/lib';
export { byOrder, copyLabel, directionPath, groupByRegion, nameOf, normalizeAbbr, suggestAbbr } from './model/lib';
export { directionDeleteBlock, regionDeactivateBlock, regionDeleteBlock, routesUsingStation, stationDeleteBlock } from './model/usage';
export { validateDirection, validateRegion, validateRoute, validateStation, validateStopStation } from './model/validation';
export type { DirectionField, Errors, RegionField, RouteContext, RouteField, StationField, StopStationField } from './model/validation';
export * as networkApi from './api/networkApi';
export { networkQueries } from './api/networkQueries';
/** Dữ liệu giả cho dev (VITE_DEV_MOCK_DATA) — nạp động để KHÔNG vào bản build production; tầng app gọi và đăng ký. */
export const loadNetworkMock = () => import('./api/mock/networkMock');
