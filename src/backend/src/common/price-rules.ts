// Quy tắc THUẦN của module Giá vé (không phụ thuộc Nest/Prisma), bám Plan/ERD_Gia.mmd và
// src/frontend/entities/pricing/model/lib.ts — hai bên phải cùng câu chữ / cùng phép suy cặp.

export interface FarePair {
  from: number;
  to: number;
  vehicleType: number;
}

/** Các cặp của khung = tập đi × tập đến × loại xe, bỏ cặp đi = đến (FleetStore.framePairs). */
export function framePairs(from: number[], to: number[], vehicleTypes: number[]): FarePair[] {
  return vehicleTypes.flatMap((vehicleType) => from.flatMap((a) => to.filter((b) => b !== a).map((b) => ({ from: a, to: b, vehicleType }))));
}

export const pairKey = (p: FarePair) => `${p.from}>${p.to}>${p.vehicleType}`;

/** CHECK của station_price: giá đơn nguyên > 0, giá đôi nguyên >= 0 → null nếu ổn, ngược lại là lý do (cùng câu chữ validateFare của frontend). */
export function fareError(price: number, doubleSeatPrice: number): string | null {
  if (!(price > 0)) return 'Nhập giá ghế đơn.';
  if (!Number.isInteger(price)) return 'Giá ghế đơn phải là số nguyên.';
  if (!(doubleSeatPrice >= 0) || !Number.isInteger(doubleSeatPrice)) return 'Giá ghế đôi phải là số nguyên không âm.';
  if (price > 2_000_000_000 || doubleSeatPrice > 2_000_000_000) return 'Giá quá lớn.';
  if (price % 1000 !== 0 || doubleSeatPrice % 1000 !== 0) return 'Giá vé phải là bội số của 1.000đ.';
  return null;
}

/** Trạm vừa là điểm đi vừa là điểm đến của cùng một khung (không hợp lệ). */
export const overlapStations = (from: number[], to: number[]) => from.filter((s) => to.includes(s));

/** Câu báo lỗi khi có trạm trùng hai phía (cùng câu chữ overlapMessage của frontend: pages/admin-pricing/ui/StationGrid.tsx). */
export const overlapError = (names: string[]) => `Trạm ${names.join(', ')} không thể vừa là điểm đi vừa là điểm đến — bỏ chọn ở một bên.`;

/** Trạm được đặt giá của tuyến: điểm đi = trạm đi + trạm nhận thêm; điểm đến = trạm đến + trạm nhận thêm. */
export const priceStations = (route: { from: number[]; to: number[]; pickup: number[] }, kind: 'from' | 'to') => [
  ...new Set([...(kind === 'from' ? route.from : route.to), ...route.pickup]),
];
