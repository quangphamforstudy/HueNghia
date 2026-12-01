import { inUseMessage, shortList } from '@/shared/lib';
import type { Direction, Region, Route, Station } from './types';

/**
 * Quy tắc XÓA = chặn cứng khi còn được tham chiếu. Mỗi hàm trả lý do không xóa được, hoặc null nếu xóa được.
 * Giao diện báo ngay không cần gọi mạng; backend vẫn quyết định thật và trả cùng câu qua `409 IN_USE`.
 * Muốn ngừng dùng thì TẮT (active = false).
 */

/** Tỉnh còn trạm hoặc hướng tham chiếu thì không xóa được. */
export function regionDeleteBlock(
  region: Pick<Region, 'id' | 'name'>,
  stations: Pick<Station, 'regionId' | 'name'>[],
  directions: Pick<Direction, 'fromRegionId' | 'toRegionId' | 'viaRegionIds' | 'label'>[],
): string | null {
  const st = stations.filter((s) => s.regionId === region.id).map((s) => s.name);
  if (st.length) return inUseMessage(`tỉnh "${region.name}"`, `đang có ${st.length} trạm`, st);
  const dirs = directions.filter((d) => [d.fromRegionId, d.toRegionId, ...d.viaRegionIds].includes(region.id)).map((d) => d.label);
  return dirs.length ? inUseMessage(`tỉnh "${region.name}"`, `đang nằm trong ${dirs.length} hướng`, dirs) : null;
}

/** ERD: tỉnh không tắt được khi còn trạm đang bật. */
export function regionDeactivateBlock(region: Pick<Region, 'id' | 'name'>, stations: Pick<Station, 'regionId' | 'name' | 'active'>[]): string | null {
  const names = stations.filter((s) => s.regionId === region.id && s.active).map((s) => s.name);
  return names.length ? `Không thể tắt tỉnh "${region.name}": còn ${names.length} trạm đang bật (${shortList(names)}).` : null;
}

type RouteRefs = Pick<Route, 'label' | 'fromStationIds' | 'toStationIds' | 'pickupStationIds'>;

/** Các tuyến đang dùng trạm: làm trạm đi, trạm đến hoặc trạm nhận thêm khách. */
export function routesUsingStation(station: Pick<Station, 'id'>, routes: RouteRefs[]) {
  return routes.filter((r) => [...r.fromStationIds, ...r.toStationIds, ...r.pickupStationIds].includes(station.id));
}

/** Trạm đang được tuyến dùng thì không xóa được. Điểm dừng không gắn với tuyến nên xóa tự do (xóa trạm kéo theo xóa điểm dừng). */
export function stationDeleteBlock(station: Pick<Station, 'id' | 'name'>, routes: RouteRefs[]): string | null {
  const names = routesUsingStation(station, routes).map((r) => r.label);
  return names.length ? inUseMessage(`trạm "${station.name}"`, `đang được ${names.length} tuyến dùng`, names) : null;
}

/** Hướng còn tuyến thì không xóa được. */
export function directionDeleteBlock(direction: Pick<Direction, 'id' | 'label'>, routes: Pick<Route, 'label' | 'directionId'>[]): string | null {
  const names = routes.filter((r) => r.directionId === direction.id).map((r) => r.label);
  return names.length ? inUseMessage(`hướng "${direction.label}"`, `đang có ${names.length} tuyến`, names) : null;
}
