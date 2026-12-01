// Giữ station_prices khớp với khung giá khi tuyến / trạm của tuyến / loại xe thay đổi (Plan/ERD_Gia.mmd). Dùng chung cho module Giá vé,
// Mạng lưới tuyến và Thiết lập vận tải (module không import chéo nhau).
import type { Db } from '../prisma.service';
import { priceStations } from './price-rules';

const nums = (xs: { station_id: bigint }[]) => xs.map((x) => Number(x.station_id)).sort((a, b) => a - b);

/** Xoá station_price của cặp (+ loại xe) không còn khung nào giữ (FleetStore.releasePairPrices). */
export async function releaseOrphanPrices(tx: Db) {
  await tx.$executeRaw`
    DELETE FROM station_prices sp WHERE NOT EXISTS (
      SELECT 1 FROM route_price_frame_froms f
      JOIN route_price_frame_tos t USING (route_id, frame_id)
      JOIN route_price_frame_vehicles v USING (route_id, frame_id)
      WHERE f.station_id = sp.from_station_id AND t.station_id = sp.to_station_id AND v.vehicle_type_id = sp.vehicle_type_id)`;
}

/** Tuyến đổi trạm: bỏ khỏi khung các trạm không còn được đặt giá của tuyến, rồi giải phóng giá mồ côi. */
export async function trimFramesToRoute(tx: Db, routeId: bigint) {
  const r = await tx.route.findUnique({ where: { id: routeId }, include: { from: true, to: true, pickup: true } });
  if (!r) return;
  const set = { from: nums(r.from), to: nums(r.to), pickup: nums(r.pickup) };
  const big = (xs: number[]) => xs.map(BigInt);
  await tx.priceFrameFrom.deleteMany({ where: { route_id: routeId, station_id: { notIn: big(priceStations(set, 'from')) } } });
  await tx.priceFrameTo.deleteMany({ where: { route_id: routeId, station_id: { notIn: big(priceStations(set, 'to')) } } });
  await releaseOrphanPrices(tx);
}

/** Loại xe bị xoá / không còn là loại xe tuyến: gỡ khỏi mọi khung, khung hết loại xe thì bỏ (FleetStore.setVehicleTypes), giải phóng giá. */
export async function dropVehicleTypeFromPricing(tx: Db, vehicleTypeId: bigint) {
  await tx.priceFrameVehicle.deleteMany({ where: { vehicle_type_id: vehicleTypeId } });
  await tx.priceFrame.deleteMany({ where: { vehicles: { none: {} } } });
  await releaseOrphanPrices(tx);
}
