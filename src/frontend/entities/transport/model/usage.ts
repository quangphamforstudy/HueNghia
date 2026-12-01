import { inUseMessage } from '@/shared/lib';
import type { SeatLayout, Vehicle, VehicleType } from './types';

/**
 * Quy tắc XÓA = chặn cứng khi còn được tham chiếu (xem ERD v2). Mỗi hàm trả lý do không xóa được, hoặc null nếu xóa được.
 * Giao diện dùng để báo ngay không cần gọi mạng; backend là nơi quyết định thật và trả cùng câu qua `409 IN_USE`.
 * Muốn ngừng dùng thì TẮT (is_active = false) — luôn được phép, không đổi dữ liệu cũ.
 */

/** Sơ đồ đang là sơ đồ mặc định của loại xe chưa xóa thì không xóa được. */
export function layoutDeleteBlock(layout: Pick<SeatLayout, 'id' | 'name'>, types: VehicleType[]): string | null {
  const names = types.filter((t) => t.deletedAt === null && t.defaultLayoutId === layout.id).map((t) => t.name);
  return names.length ? inUseMessage(`sơ đồ "${layout.name}"`, `đang là sơ đồ mặc định của ${names.length} loại xe`, names) : null;
}

/** Loại xe còn xe thuộc về thì không xóa được. */
export function vehicleTypeDeleteBlock(type: Pick<VehicleType, 'id' | 'name'>, vehicles: Pick<Vehicle, 'vehicleTypeId' | 'plate'>[]): string | null {
  const plates = vehicles.filter((v) => v.vehicleTypeId === type.id).map((v) => v.plate);
  return plates.length ? inUseMessage(`loại xe "${type.name}"`, `đang có ${plates.length} xe thuộc loại này`, plates) : null;
}
