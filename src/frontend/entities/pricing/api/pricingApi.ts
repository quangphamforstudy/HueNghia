import { expectedUpdatedAt, ApiError, bulkCall, asRows, optNum, optRows, optStr, optTime, reqBool, reqNum, reqNumList, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type { FrameFare, FrameVehicleInput, PriceFrame, PriceFrameInput } from '../model/types';

/**
 * API module Quản lý giá (Plan/ERD_Gia.mmd). Đây là HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD (snake_case).
 * Quyền: manage_prices cho mọi request ghi (đọc danh sách dùng chung với các màn bán vé).
 *   GET    /admin/price-frames                     → mọi khung của mọi tuyến (kể cả tuyến đang tắt), mỗi loại xe kèm giá suy ra:
 *            [{ route_id, frame_id, from_station_ids, to_station_ids,
 *               vehicles: [{ vehicle_type, price, double_seat_price, pending }],
 *               updated_at, updated_by_code, updated_by_name }]   ← 3 trường audit MỚI: lần POST / PATCH cuối của khung
 *            price = giá cặp có giá đầu tiên của loại xe đó (mọi cặp cùng mức), không có thì pending_price (pending = true), không có nữa → null.
 *   POST   /admin/price-frames                     { route_id, vehicles: [{ vehicle_type, price, double_seat_price }] }
 *            → khung rỗng (chưa có trạm), giá ghi vào pending_price / pending_double_seat_price; frame_id backend tự sinh.
 *   PATCH  /admin/price-frames/:route_id/:frame_id { from_station_ids, to_station_ids, vehicles: [...], expected_updated_at? }
 *            expected_updated_at = updated_at của khung lúc mở form (C1): lệch → 409 STALE; không gửi = không kiểm.
 *            → thay tập đi / đến / loại xe. Khung có cặp: ghi price cho MỌI cặp của từng loại xe vào station_price rồi xoá giá chờ;
 *              chưa có cặp: giữ ở giá chờ. price null = loại xe chưa có giá, không ghi. Cặp rời khung (bỏ trạm / bỏ loại xe) → xoá station_price.
 *   DELETE /admin/price-frames/:route_id/:frame_id → xoá vĩnh viễn khung + station_price các cặp của khung.
 * Lỗi: 409 PAIR_CLASH (cặp + loại xe đã thuộc khung khác, ở mọi tuyến); 422 VALIDATION_ERROR (giá, trạm không thuộc tuyến, loại xe không tồn tại).
 */

const toFare = (r: Row): FrameFare => ({
  vehicleType: reqStr(r, 'vehicle_type'),
  price: optNum(r, 'price'),
  doubleSeatPrice: optNum(r, 'double_seat_price') ?? 0,
  pending: reqBool(r, 'pending'),
});

const toFrame = (r: Row): PriceFrame => ({
  routeId: reqNum(r, 'route_id'),
  frameId: reqStr(r, 'frame_id'),
  fromStationIds: reqNumList(r, 'from_station_ids'),
  toStationIds: reqNumList(r, 'to_station_ids'),
  vehicles: optRows(r, 'vehicles').map(toFare),
  updatedAt: optTime(r, 'updated_at'),
  updatedByCode: optStr(r, 'updated_by_code'),
  updatedByName: optStr(r, 'updated_by_name'),
});

const vehicleBody = (v: FrameVehicleInput) => ({ vehicle_type: v.vehicleType, price: v.price, double_seat_price: v.doubleSeatPrice });
const framePath = (routeId: number, frameId: string) => `/admin/price-frames/${routeId}/${encodeURIComponent(frameId)}`;

export const listPriceFrames = async (signal?: AbortSignal): Promise<PriceFrame[]> => asRows(await request('/admin/price-frames', { signal })).map(toFrame);

export const createPriceFrame = async (routeId: number, vehicles: FrameVehicleInput[]): Promise<void> =>
  void (await request('/admin/price-frames', { method: 'POST', body: { route_id: routeId, vehicles: vehicles.map(vehicleBody) } }));

/** Đọc lại MỘT khung giá mới nhất (lấy `updated_at` khi gặp 409 STALE): backend không có GET theo id nên đọc danh sách rồi tìm. */
export const getPriceFrame = async (routeId: number, frameId: string): Promise<PriceFrame> => {
  const found = (await listPriceFrames()).find((f) => f.routeId === routeId && f.frameId === frameId);
  if (!found) throw new ApiError(404, 'NOT_FOUND', 'Không tìm thấy khung giá.', 'Không tìm thấy khung giá.');
  return found;
};

/** `expected` = updated_at của khung đang sửa: người khác đã lưu sau mốc này → 409 STALE (C1). Không gửi = không kiểm. */
export const updatePriceFrame = async (routeId: number, frameId: string, i: PriceFrameInput, expected?: number | null): Promise<void> =>
  void (await request(framePath(routeId, frameId), {
    method: 'PATCH',
    body: {
      from_station_ids: i.fromStationIds,
      to_station_ids: i.toStationIds,
      vehicles: i.vehicles.map(vehicleBody),
      expected_updated_at: expectedUpdatedAt(expected),
    },
  }));

export const deletePriceFrame = async (routeId: number, frameId: string): Promise<void> =>
  void (await request(framePath(routeId, frameId), { method: 'DELETE' }));
/** A3: xoá nhiều khung giá trong MỘT request; `results[].id` = "<route_id>/<frame_id>" (xem `priceFrameKey`). */
export const deletePriceFrames = (items: Array<{ routeId: number; frameId: string }>) =>
  bulkCall('/admin/price-frames/delete-many', { items: items.map((x) => ({ route_id: x.routeId, frame_id: x.frameId })) });
/** Khoá của một khung giá trong kết quả hàng loạt. */
export const priceFrameKey = (x: { routeId: number; frameId: string }) => `${x.routeId}/${x.frameId}`;
