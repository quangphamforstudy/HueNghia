import { ApiError, bulkCall, asRow, asRows, expectedUpdatedAt, nullIfEmpty, optStr, optTime, reqBool, reqNum, reqNumList, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type {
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
} from '../model/types';

/**
 * API module Mạng lưới tuyến (Trạm xe + Tuyến xe). Đây là HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON bám đúng tên cột
 * ERD (snake_case); mọi ánh xạ sang model nằm ở file này. Quy ước chung:
 *   GET    /admin/<tài-nguyên>            → danh sách (đã sắp theo sort_order)
 *   POST   /admin/<tài-nguyên>            → tạo (`code` backend tự sinh, không gửi)
 *   PATCH  /admin/<tài-nguyên>/:id        → sửa (đủ trường của form, hoặc riêng { active } khi bật/tắt)
 *   DELETE /admin/<tài-nguyên>/:id        → xoá thật. CHẶN CỨNG: còn được tham chiếu thì 409 { error: { code: 'IN_USE', message } }
 *                                           (xem model/usage.ts). Xoá trạm kéo theo xoá các điểm dừng của trạm.
 *   POST   /admin/<tài-nguyên>/:id/move   { delta: -1 | 1 } → đổi chỗ sort_order với mục liền kề cùng nhóm
 *                                           (regions, directions: toàn bảng; stations: cùng tỉnh; stop-stations: cùng trạm; routes: cùng hướng)
 *   POST   /admin/routes/:id/duplicate    → nhân bản tuyến (tên "<tên> (Copy)" duy nhất)
 *   routes.pickup_station_ids: trạm tuyến được phép nhận khách, THEO THỨ TỰ xe đi qua (route_pickup_station.seq — BACKEND_TODO C37).
 *   Phơi / phơi mẫu chọn tuyến được điền sẵn theo thứ tự này, vẫn sửa được (trip_pickup_station.seq, xem entities/trip/api/tripApi.ts).
 * Tài nguyên: regions · stations · stop-stations · directions · routes. Tắt tỉnh khi còn trạm đang bật → 409 IN_USE.
 * Audit (created_at/by_name, updated_at/by_name/by_code) chỉ đọc; updated_by_code = employees.employee_code (MỚI). Cặp giá theo tuyến (route_price) thuộc màn Quản lý giá.
 */

/* ---------- mapping ---------- */

const toAudit = (r: Row): Audit => ({
  createdAt: optTime(r, 'created_at'),
  updatedAt: optTime(r, 'updated_at'),
  createdByName: optStr(r, 'created_by_name'),
  updatedByName: optStr(r, 'updated_by_name'),
  updatedByCode: optStr(r, 'updated_by_code'),
});

const toRegion = (r: Row): Region => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  name: reqStr(r, 'name'),
  active: reqBool(r, 'active'),
  sortOrder: reqNum(r, 'sort_order'),
  ...toAudit(r),
});

const toStation = (r: Row): Station => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  name: reqStr(r, 'name'),
  address: optStr(r, 'address'),
  regionId: reqNum(r, 'region_id'),
  hotlineCargo: optStr(r, 'hotline_cargo'),
  hotlineTicket: optStr(r, 'hotline_ticket'),
  active: reqBool(r, 'active'),
  sortOrder: reqNum(r, 'sort_order'),
  ...toAudit(r),
});

const toStop = (r: Row): StopStation => ({
  id: reqNum(r, 'id'),
  stationId: reqNum(r, 'station_id'),
  code: reqStr(r, 'code'),
  name: reqStr(r, 'name'),
  address: optStr(r, 'address'),
  hotline: optStr(r, 'hotline'),
  active: reqBool(r, 'active'),
  sortOrder: reqNum(r, 'sort_order'),
  ...toAudit(r),
});

const toDirection = (r: Row): Direction => ({
  id: reqNum(r, 'id'),
  code: reqStr(r, 'code'),
  label: reqStr(r, 'label'),
  fromRegionId: reqNum(r, 'from_region_id'),
  toRegionId: reqNum(r, 'to_region_id'),
  viaRegionIds: reqNumList(r, 'via_region_ids'),
  active: reqBool(r, 'active'),
  sortOrder: reqNum(r, 'sort_order'),
  ...toAudit(r),
});

const toRoute = (r: Row): Route => ({
  id: reqNum(r, 'id'),
  directionId: reqNum(r, 'direction_id'),
  label: reqStr(r, 'label'),
  abbr: optStr(r, 'abbr'),
  vehicleType: optStr(r, 'vehicle_type'),
  fromStationIds: reqNumList(r, 'from_station_ids'),
  toStationIds: reqNumList(r, 'to_station_ids'),
  pickupStationIds: reqNumList(r, 'pickup_station_ids'),
  active: reqBool(r, 'active'),
  sortOrder: reqNum(r, 'sort_order'),
  ...toAudit(r),
});

/* ---------- gọi chung ---------- */

type Resource = 'regions' | 'stations' | 'stop-stations' | 'directions' | 'routes';

const list = async <T>(res: Resource, map: (r: Row) => T, signal?: AbortSignal): Promise<T[]> => asRows(await request(`/admin/${res}`, { signal })).map(map);
const create = async (res: Resource, body: object): Promise<void> => void (await request(`/admin/${res}`, { method: 'POST', body }));
const patch = async (res: Resource, id: number, body: object): Promise<void> => void (await request(`/admin/${res}/${id}`, { method: 'PATCH', body }));
/** Đọc lại MỘT bản ghi mới nhất (để lấy `updated_at` khi gặp 409 STALE): backend chỉ có GET theo id cho tuyến nên các loại khác đọc danh sách rồi tìm. */
const getOne = async <T extends { id: number }>(res: Resource, id: number, map: (r: Row) => T): Promise<T> => {
  const found = (await list(res, map)).find((x) => x.id === id);
  if (!found) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy.', 'Không tìm thấy.');
  return found;
};
const remove = async (res: Resource, id: number): Promise<void> => void (await request(`/admin/${res}/${id}`, { method: 'DELETE' }));
const move = async (res: Resource, id: number, delta: -1 | 1): Promise<void> =>
  void (await request(`/admin/${res}/${id}/move`, { method: 'POST', body: { delta } }));

/* ---------- regions ---------- */

export const listRegions = (signal?: AbortSignal) => list('regions', toRegion, signal);
export const createRegion = (i: RegionInput) => create('regions', { name: i.name.trim(), active: i.active });
export const getRegion = (id: number) => getOne('regions', id, toRegion);
/** `expected` = updated_at của tỉnh đang sửa: người khác đã lưu sau mốc này → 409 STALE (C1). Không gửi = không kiểm. */
export const updateRegion = (id: number, i: RegionInput, expected?: number | null) =>
  patch('regions', id, { name: i.name.trim(), active: i.active, expected_updated_at: expectedUpdatedAt(expected) });
export const setRegionActive = (id: number, active: boolean) => patch('regions', id, { active });
export const deleteRegion = (id: number) => remove('regions', id);
export const moveRegion = (id: number, delta: -1 | 1) => move('regions', id, delta);

/* ---------- stations ---------- */

const stationBody = (i: StationInput) => ({
  name: i.name.trim(),
  region_id: i.regionId,
  address: nullIfEmpty(i.address),
  hotline_cargo: nullIfEmpty(i.hotlineCargo),
  hotline_ticket: nullIfEmpty(i.hotlineTicket),
  active: i.active,
});

export const listStations = (signal?: AbortSignal) => list('stations', toStation, signal);
export const createStation = (i: StationInput) => create('stations', stationBody(i));
export const getStation = (id: number) => getOne('stations', id, toStation);
/** `expected` = updated_at của trạm đang sửa (C1, 409 STALE). */
export const updateStation = (id: number, i: StationInput, expected?: number | null) =>
  patch('stations', id, { ...stationBody(i), expected_updated_at: expectedUpdatedAt(expected) });
export const setStationActive = (id: number, active: boolean) => patch('stations', id, { active });
export const deleteStation = (id: number) => remove('stations', id);
/** A3: xoá nhiều trong MỘT request → kết quả từng id (`settleBulk` ở shared/api đọc theo thứ tự đã chọn). */
export const deleteStations = (ids: number[]) => bulkCall('/admin/stations/delete-many', { ids });
export const moveStation = (id: number, delta: -1 | 1) => move('stations', id, delta);

/* ---------- stop_station ---------- */

const stopBody = (i: StopStationInput) => ({
  station_id: i.stationId,
  name: i.name.trim(),
  address: nullIfEmpty(i.address),
  hotline: nullIfEmpty(i.hotline),
  active: i.active,
});

export const listStopStations = (signal?: AbortSignal) => list('stop-stations', toStop, signal);
export const createStopStation = (i: StopStationInput) => create('stop-stations', stopBody(i));
export const getStopStation = (id: number) => getOne('stop-stations', id, toStop);
/** `expected` = updated_at của điểm dừng đang sửa (C1, 409 STALE). */
export const updateStopStation = (id: number, i: StopStationInput, expected?: number | null) =>
  patch('stop-stations', id, { ...stopBody(i), expected_updated_at: expectedUpdatedAt(expected) });
export const setStopStationActive = (id: number, active: boolean) => patch('stop-stations', id, { active });
export const deleteStopStation = (id: number) => remove('stop-stations', id);
/** A3: xoá nhiều trong MỘT request → kết quả từng id (`settleBulk` ở shared/api đọc theo thứ tự đã chọn). */
export const deleteStopStations = (ids: number[]) => bulkCall('/admin/stop-stations/delete-many', { ids });
export const moveStopStation = (id: number, delta: -1 | 1) => move('stop-stations', id, delta);

/* ---------- directions (+ direction_via_region) ---------- */

const directionBody = (i: DirectionInput) => ({
  label: i.label.trim(),
  from_region_id: i.fromRegionId,
  to_region_id: i.toRegionId,
  via_region_ids: i.viaRegionIds,
  active: i.active,
});

export const listDirections = (signal?: AbortSignal) => list('directions', toDirection, signal);
export const createDirection = (i: DirectionInput) => create('directions', directionBody(i));
export const getDirection = (id: number) => getOne('directions', id, toDirection);
/** `expected` = updated_at của hướng đang sửa (C1, 409 STALE). */
export const updateDirection = (id: number, i: DirectionInput, expected?: number | null) =>
  patch('directions', id, { ...directionBody(i), expected_updated_at: expectedUpdatedAt(expected) });
export const setDirectionActive = (id: number, active: boolean) => patch('directions', id, { active });
export const deleteDirection = (id: number) => remove('directions', id);
export const moveDirection = (id: number, delta: -1 | 1) => move('directions', id, delta);

/* ---------- routes (+ route_from/to/pickup_station) ---------- */

const routeBody = (i: RouteInput) => ({
  direction_id: i.directionId,
  label: i.label.trim(),
  abbr: nullIfEmpty(i.abbr),
  vehicle_type: nullIfEmpty(i.vehicleType),
  from_station_ids: i.fromStationIds,
  to_station_ids: i.toStationIds,
  pickup_station_ids: i.pickupStationIds,
  active: i.active,
});

export const listRoutes = (signal?: AbortSignal) => list('routes', toRoute, signal);
export const createRoute = (i: RouteInput) => create('routes', routeBody(i));
/** GET /admin/routes/:id → một tuyến (A4); không có → 404. */
export const getRoute = async (id: number, signal?: AbortSignal): Promise<Route> => toRoute(asRow(await request(`/admin/routes/${id}`, { signal })));
/** `expected` = updated_at của tuyến đang sửa: người khác đã lưu sau mốc này → 409 STALE (C1). Không gửi = không kiểm. */
export const updateRoute = (id: number, i: RouteInput, expected?: number | null) =>
  patch('routes', id, { ...routeBody(i), expected_updated_at: expectedUpdatedAt(expected) });
export const deleteRoute = (id: number) => remove('routes', id);
/** A3: xoá nhiều trong MỘT request → kết quả từng id (`settleBulk` ở shared/api đọc theo thứ tự đã chọn). */
export const deleteRoutes = (ids: number[]) => bulkCall('/admin/routes/delete-many', { ids });
export const moveRoute = (id: number, delta: -1 | 1) => move('routes', id, delta);
export const duplicateRoute = async (id: number): Promise<void> => void (await request(`/admin/routes/${id}/duplicate`, { method: 'POST' }));
