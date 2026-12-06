import { cleanSeatPrefix, displayLabel, MAX_AMENITIES, MAX_AMENITY_LENGTH, MAX_SEATS_PER_FLOOR, seatPrefix } from './lib';
import type { SeatNaming } from './lib';
import type { SeatLayoutInput, VehicleInput, VehicleTypeInput } from './types';

/**
 * Kiểm tra form — CHỈ các quy tắc có căn cứ ERD (CHECK/UNIQUE/trigger). Trùng tên/biển số do backend
 * (UNIQUE) kiểm tra và trả lỗi; frontend không tự đoán luật độ dài hay định dạng biển số.
 */
export type Errors<F extends string> = Partial<Record<F, string>>;

export type VehicleTypeField = 'name' | 'kind' | 'seatCount' | 'defaultLayoutId' | 'amenities';

/** Loại xe tuyến chở khách bắt buộc có sơ đồ ghế mặc định (số chỗ tính từ sơ đồ); xe trung chuyển không bắt buộc. */
export const layoutRequired = (f: Pick<VehicleTypeInput, 'isPassenger' | 'scope'>) => f.isPassenger && f.scope === 'line';

export function validateVehicleType(f: VehicleTypeInput): Errors<VehicleTypeField> {
  const e: Errors<VehicleTypeField> = {};
  if (!f.name.trim()) e.name = 'Vui lòng nhập tên loại xe.';
  if (!f.isPassenger && !f.isCargo) e.kind = 'Loại xe phải chở khách hoặc chở hàng.';
  if (layoutRequired(f) && f.defaultLayoutId == null) e.defaultLayoutId = 'Vui lòng chọn sơ đồ ghế mặc định.';
  // Chở khách mà không dùng sơ đồ (xe trung chuyển): số chỗ nhập tay phải là số nguyên từ 1 trở lên — không cho lưu loại xe 0 ghế.
  else if (f.isPassenger && f.defaultLayoutId == null && (!Number.isInteger(f.seatCount) || f.seatCount < 1))
    e.seatCount = 'Nhập số chỗ khách (số nguyên từ 1 trở lên).';
  if (f.amenities.length > MAX_AMENITIES) e.amenities = `Tối đa ${MAX_AMENITIES} tiện nghi.`;
  else if (f.amenities.some((a) => a.length > MAX_AMENITY_LENGTH)) e.amenities = `Mỗi tiện nghi tối đa ${MAX_AMENITY_LENGTH} ký tự.`;
  return e;
}

export type SeatLayoutField = 'name' | 'seats';
export function validateSeatLayout(f: SeatLayoutInput): Errors<SeatLayoutField> {
  const e: Errors<SeatLayoutField> = {};
  if (!f.name.trim()) e.name = 'Vui lòng nhập tên sơ đồ.';
  if (!f.seats.length) e.seats = 'Số ghế phải lớn hơn 0.';
  // ERD: ghế tầng 2 chỉ có trong sơ đồ 2 tầng (trigger).
  else if (!f.isDoubleDeck && f.seats.some((s) => s.floor === 2)) e.seats = 'Sơ đồ 1 tầng không được có ghế tầng 2.';
  else {
    // Mỗi ô ghế (không ẩn) phải có tên hiển thị riêng trong sơ đồ: label nếu có, không thì mã ghế.
    const seen = new Set<string>();
    const dup = new Set<string>();
    for (const s of f.seats) {
      if (s.isHidden) continue;
      const name = displayLabel(s).trim();
      if (seen.has(name.toLowerCase())) dup.add(name);
      seen.add(name.toLowerCase());
    }
    if (dup.size) e.seats = `Trong sơ đồ có ghế trùng tên: ${[...dup].join(', ')}. Hãy đổi tên để mỗi ghế khác nhau.`;
  }
  return e;
}

/** Ô số ghế / chữ cái từng tầng của form Sơ đồ ghế; null = hợp lệ. */
export function validateSeatNaming(n: SeatNaming, isDoubleDeck: boolean): string | null {
  const floors = [
    { name: 'tầng dưới', count: n.down, raw: n.prefixDown, prefix: seatPrefix(n.prefixDown, 1) },
    ...(isDoubleDeck ? [{ name: 'tầng trên', count: n.up, raw: n.prefixUp, prefix: seatPrefix(n.prefixUp, 2) }] : []),
  ];
  for (const f of floors) {
    if (!Number.isInteger(f.count) || f.count < 1) return `Nhập số ghế ${f.name} (từ 1 trở lên).`;
    if (f.count > MAX_SEATS_PER_FLOOR) return `Số ghế ${f.name} tối đa ${MAX_SEATS_PER_FLOOR}.`;
    if (f.raw.trim() && cleanSeatPrefix(f.raw) !== f.raw.trim()) return `Chữ cái ${f.name} chỉ gồm chữ A–Z, không dấu, không số.`;
  }
  if (isDoubleDeck && floors[0].prefix === floors[1].prefix) return 'Chữ cái tầng dưới và tầng trên phải khác nhau.';
  return null;
}

export type VehicleField = 'plate' | 'vehicleTypeId';
export function validateVehicle(f: VehicleInput): Errors<VehicleField> {
  const e: Errors<VehicleField> = {};
  if (!f.plate.trim()) e.plate = 'Nhập biển số.';
  if (f.vehicleTypeId == null) e.vehicleTypeId = 'Chọn loại xe.';
  return e;
}
