import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import { listDirections, listRegions, listRoutes, listStations, listStopStations } from './networkApi';

/** Mạng lưới tuyến — danh mục Admin: không đổi khi bán vé / trung chuyển / kết phơi / kế toán (keepOnWrite). */
export const networkQueries = {
  directions: () => defineQuery({ queryKey: ['network', 'directions'], queryFn: ({ signal }) => listDirections(signal), keepOnWrite: OPERATION_WRITES }),
  routes: () => defineQuery({ queryKey: ['network', 'routes'], queryFn: ({ signal }) => listRoutes(signal), keepOnWrite: OPERATION_WRITES }),
  stations: () => defineQuery({ queryKey: ['network', 'stations'], queryFn: ({ signal }) => listStations(signal), keepOnWrite: OPERATION_WRITES }),
  regions: () => defineQuery({ queryKey: ['network', 'regions'], queryFn: ({ signal }) => listRegions(signal), keepOnWrite: OPERATION_WRITES }),
  stopStations: () => defineQuery({ queryKey: ['network', 'stopStations'], queryFn: ({ signal }) => listStopStations(signal), keepOnWrite: OPERATION_WRITES }),
};
