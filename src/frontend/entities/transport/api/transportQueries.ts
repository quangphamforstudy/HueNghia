import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import { listSeatLayouts, listVehicles, listVehicleStaff, listVehicleTypes } from './transportApi';

/** Thiết lập vận tải — danh mục Admin: không đổi khi bán vé / trung chuyển / kết phơi / kế toán (keepOnWrite). */
export const transportQueries = {
  vehicleTypes: () =>
    defineQuery({ queryKey: ['transport', 'vehicleTypes'], queryFn: ({ signal }) => listVehicleTypes(signal), keepOnWrite: OPERATION_WRITES }),
  vehicles: () => defineQuery({ queryKey: ['transport', 'vehicles'], queryFn: ({ signal }) => listVehicles(signal), keepOnWrite: OPERATION_WRITES }),
  seatLayouts: () => defineQuery({ queryKey: ['transport', 'seatLayouts'], queryFn: ({ signal }) => listSeatLayouts(signal), keepOnWrite: OPERATION_WRITES }),
  /** Tài xế / phụ xe (từ hồ sơ nhân viên). */
  vehicleStaff: () =>
    defineQuery({ queryKey: ['transport', 'vehicleStaff'], queryFn: ({ signal }) => listVehicleStaff(signal), keepOnWrite: OPERATION_WRITES }),
};
