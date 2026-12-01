import type { FarePair, FrameFare, PriceFrame } from './types';

/** Khoá chuỗi của khung (route_id + frame_id) — dùng cho lựa chọn trong bảng. */
export const frameKey = (f: Pick<PriceFrame, 'routeId' | 'frameId'>) => `${f.routeId}|${f.frameId}`;

/** Các cặp của khung = tập đi × tập đến × loại xe, bỏ cặp đi = đến (FleetStore.framePairs của source cũ). */
export function framePairs(from: number[], to: number[], vehicleTypes: string[]): FarePair[] {
  return vehicleTypes.flatMap((vehicleType) => from.flatMap((a) => to.filter((b) => b !== a).map((b) => ({ from: a, to: b, vehicleType }))));
}

const pairId = (p: FarePair) => `${p.from}>${p.to}>${p.vehicleType}`;

/**
 * Mỗi (cặp, loại xe) chỉ thuộc 1 khung trên TOÀN hệ thống: cặp nào của tập from × to × vehicleTypes đã nằm trong khung khác
 * (bỏ qua khung `skip` đang sửa) → { frame, pair }; không trùng → null. Kiểm sớm ở form; backend vẫn chặn cuối (409 PAIR_CLASH).
 */
export function pairClash(
  frames: PriceFrame[],
  from: number[],
  to: number[],
  vehicleTypes: string[],
  skip?: Pick<PriceFrame, 'routeId' | 'frameId'>,
): { frame: PriceFrame; pair: FarePair } | null {
  const want = new Set(framePairs(from, to, vehicleTypes).map(pairId));
  if (!want.size) return null;
  for (const f of frames) {
    if (skip && f.routeId === skip.routeId && f.frameId === skip.frameId) continue;
    const hit = framePairs(
      f.fromStationIds,
      f.toStationIds,
      f.vehicles.map((v) => v.vehicleType),
    ).find((p) => want.has(pairId(p)));
    if (hit) return { frame: f, pair: hit };
  }
  return null;
}

/** CHECK của station_price: giá đơn nguyên > 0, giá đôi nguyên ≥ 0 → '' nếu ổn, ngược lại là lý do. */
export function validateFare(price: number, doubleSeatPrice: number): string {
  if (!(price > 0)) return 'Nhập giá ghế đơn.';
  if (!Number.isInteger(price)) return 'Giá ghế đơn phải là số nguyên.';
  if (!(doubleSeatPrice >= 0) || !Number.isInteger(doubleSeatPrice)) return 'Giá ghế đôi phải là số nguyên không âm.';
  return '';
}

/**
 * Giá của (trạm đi → trạm đến, loại xe) theo danh sách khung (FleetStore.getFare của source cũ): khung chứa cặp + loại xe đó;
 * chưa có thì dùng giá cũ chưa gắn loại xe (vehicleType ''). Không khung nào có giá → null.
 */
export function fareFor(frames: PriceFrame[], from: number, to: number, vehicleType: string): FrameFare | null {
  if (from === to) return null;
  const find = (vt: string) =>
    frames.flatMap((f) =>
      f.fromStationIds.includes(from) && f.toStationIds.includes(to) ? f.vehicles.filter((v) => v.vehicleType === vt && v.price) : [],
    )[0] ?? null;
  return find(vehicleType) ?? find('');
}
