import type { Route } from '@/entities/network';
import type { FrameFare } from '@/entities/pricing';

export type StationKind = 'from' | 'to';

/**
 * Trạm được đặt giá của tuyến (priceStations của source cũ): điểm đi = trạm đi + trạm có thể nhận thêm; điểm đến = trạm đến + trạm có thể nhận thêm.
 * Giữ thứ tự, bỏ trùng.
 */
export function priceStations(route: Route, kind: StationKind): number[] {
  return [...new Set([...(kind === 'from' ? route.fromStationIds : route.toStationIds), ...route.pickupStationIds])];
}

/** Nhãn loại xe trong bảng / modal ('' = khung cũ chưa gắn loại xe). */
export const vehicleLabel = (f: Pick<FrameFare, 'vehicleType'>) => f.vehicleType || 'Chưa chọn loại xe';
