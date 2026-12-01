import { directionPath, normalizeAbbr } from './lib';
import type { DirectionInput, RegionInput, RouteInput, StationInput, StopStationInput } from './types';

/**
 * Kiểm tra form — chỉ các quy tắc có căn cứ ERD (NOT NULL, CHECK, thuộc tỉnh của hướng). Trùng tên/mã do backend (UNIQUE) trả lỗi;
 * riêng mã tuyến (abbr) báo trùng sớm ngay trên form, backend vẫn là nơi chặn cuối.
 */
export type Errors<F extends string> = Partial<Record<F, string>>;

export type RegionField = 'name';
export function validateRegion(f: RegionInput): Errors<RegionField> {
  return f.name.trim() ? {} : { name: 'Vui lòng nhập tên tỉnh.' };
}

export type StationField = 'name' | 'regionId';
export function validateStation(f: StationInput): Errors<StationField> {
  const e: Errors<StationField> = {};
  if (!f.name.trim()) e.name = 'Vui lòng nhập tên trạm.';
  if (f.regionId == null) e.regionId = 'Vui lòng chọn tỉnh.';
  return e;
}

export type StopStationField = 'stationId' | 'name';
export function validateStopStation(f: StopStationInput): Errors<StopStationField> {
  const e: Errors<StopStationField> = {};
  if (f.stationId == null) e.stationId = 'Vui lòng chọn trạm xe.';
  if (!f.name.trim()) e.name = 'Vui lòng nhập tên điểm dừng.';
  return e;
}

export type DirectionField = 'label' | 'fromRegionId' | 'toRegionId' | 'viaRegionIds';
export function validateDirection(f: DirectionInput): Errors<DirectionField> {
  const e: Errors<DirectionField> = {};
  if (!f.label.trim()) e.label = 'Nhập tên hướng.';
  if (f.fromRegionId == null) e.fromRegionId = 'Chọn tỉnh đi.';
  if (f.toRegionId == null) e.toRegionId = 'Chọn tỉnh đến.';
  else if (f.toRegionId === f.fromRegionId) e.toRegionId = 'Tỉnh đến phải khác tỉnh đi.';
  if (f.viaRegionIds.some((id) => id === f.fromRegionId || id === f.toRegionId) || new Set(f.viaRegionIds).size !== f.viaRegionIds.length)
    e.viaRegionIds = 'Tỉnh giữa không được trùng tỉnh đi, tỉnh đến hoặc nhau.';
  return e;
}

export type RouteField = 'label' | 'abbr' | 'directionId' | 'fromStationIds' | 'toStationIds' | 'pickupStationIds';

/** Dữ liệu tối thiểu để kiểm tra ràng buộc "thuộc tỉnh nào" của tuyến (khớp Station / Direction). */
export interface RouteContext {
  direction: { fromRegionId: number; viaRegionIds: number[]; toRegionId: number } | undefined;
  stations: { id: number; regionId: number }[];
  /** Các tuyến khác (đã bỏ tuyến đang sửa) — để báo trùng mã tuyến. */
  otherRoutes?: { abbr: string }[];
}

const outside = (ids: number[], allowed: number[], stations: RouteContext['stations']) =>
  ids.some((id) => !allowed.includes(stations.find((s) => s.id === id)?.regionId ?? -1));

export function validateRoute(f: RouteInput, ctx: RouteContext): Errors<RouteField> {
  const e: Errors<RouteField> = {};
  if (!f.label.trim()) e.label = 'Nhập tên tuyến.';
  const abbr = normalizeAbbr(f.abbr);
  if (abbr && ctx.otherRoutes?.some((r) => normalizeAbbr(r.abbr) === abbr)) e.abbr = 'Mã tuyến đã được dùng cho tuyến khác.';
  if (f.directionId == null || !ctx.direction) e.directionId = 'Chọn hướng.';
  // Trạm đi: chọn nhiều (ít nhất 1); trạm đến: đúng 1 trạm (API vẫn là mảng route_to_station); trạm nhận thêm chọn nhiều.
  if (!f.fromStationIds.length) e.fromStationIds = 'Chọn trạm đi.';
  if (!f.toStationIds.length) e.toStationIds = 'Chọn trạm đến.';
  else if (f.toStationIds.length > 1) e.toStationIds = 'Chỉ chọn 1 trạm đến.';
  const d = ctx.direction;
  if (!d) return e;
  // Trạm đi thuộc tỉnh đi; trạm đến thuộc tỉnh đến; trạm nhận thêm khách (chọn nhiều) thuộc tỉnh đi / tỉnh giữa / tỉnh đến.
  if (!e.fromStationIds && outside(f.fromStationIds, [d.fromRegionId], ctx.stations)) e.fromStationIds = 'Trạm đi phải thuộc tỉnh đi của hướng.';
  if (!e.toStationIds && outside(f.toStationIds, [d.toRegionId], ctx.stations)) e.toStationIds = 'Trạm đến phải thuộc tỉnh đến của hướng.';
  if (outside(f.pickupStationIds, directionPath(d), ctx.stations)) e.pickupStationIds = 'Trạm nhận thêm phải nằm trên lộ trình của hướng.';
  return e;
}
