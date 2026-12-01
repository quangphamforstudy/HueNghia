// Quy tắc THUẦN của module Thiết lập vận tải (không phụ thuộc Nest/Prisma), bám Plan/ERD_ThietLapVanTai_v2.mmd
// và src/frontend/entities/transport/model/{lib,usage,validation}.ts — hai bên phải cùng câu chữ để lỗi 409 IN_USE hiển thị nguyên văn.

/** vehicles.plate: viết hoa, bỏ mọi khoảng trắng. */
export const normalizePlate = (v: string) => v.replace(/\s+/g, '').toUpperCase();

/** seat_codes.code: bỏ khoảng trắng đầu/cuối, gộp khoảng trắng thừa; giữ chữ hoa/thường như gõ. */
export const normalizeSeatCode = (v: string) => v.trim().replace(/\s+/g, ' ');

const SHOWN = 3;

/** "Không thể xóa <đối tượng>: <ai đang dùng> (a, b, c, …)." */
export function inUseMessage(subject: string, usedBy: string, names: string[]): string {
  const shown = names.slice(0, SHOWN).join(', ');
  return `Không thể xóa ${subject}: ${usedBy} (${shown}${names.length > SHOWN ? ', …' : ''}).`;
}

export interface LayoutSeatIn {
  seat_code: string;
  floor: number;
  label?: string | null;
  is_hidden: boolean;
}

/** Tên hiển thị của ô ghế: label nếu có, không thì mã ghế. */
export const displayLabel = (s: Pick<LayoutSeatIn, 'seat_code' | 'label'>) => s.label?.trim() || s.seat_code;

/** Lỗi của danh sách ghế trong sơ đồ (floor là tầng HIỆU LỰC của mã ghế), hoặc null. */
export function layoutSeatsError(seats: LayoutSeatIn[], isDoubleDeck: boolean): string | null {
  if (!seats.length) return 'Số ghế phải lớn hơn 0.';
  const codes = new Set<string>();
  for (const s of seats) {
    if (codes.has(s.seat_code)) return `Mã ghế "${s.seat_code}" xuất hiện hai lần trong sơ đồ.`;
    codes.add(s.seat_code);
  }
  if (!isDoubleDeck && seats.some((s) => s.floor === 2)) return 'Sơ đồ 1 tầng không được có ghế tầng 2.';
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const s of seats) {
    if (s.is_hidden) continue; // ô ẩn = không có ghế
    const name = displayLabel(s);
    if (seen.has(name.toLowerCase())) dup.add(name);
    seen.add(name.toLowerCase());
  }
  return dup.size ? `Trong sơ đồ có ghế trùng tên: ${[...dup].join(', ')}. Hãy đổi tên để mỗi ghế khác nhau.` : null;
}

export interface TypeState {
  name: string;
  scope: string;
  is_passenger: boolean;
  is_cargo: boolean;
  seat_count: number | null;
  default_layout_id: number | null;
}

/** Lỗi trạng thái của loại xe (CHECK của ERD), hoặc null. seat_count chưa chuẩn hoá. */
export function vehicleTypeError(t: TypeState): string | null {
  if (!t.name.trim()) return 'Tên loại xe không được để trống.';
  if (!t.is_passenger && !t.is_cargo) return 'Loại xe phải chở khách hoặc chở hàng.';
  if (!t.is_passenger) return t.default_layout_id != null ? 'Loại xe không chở khách thì không có sơ đồ mặc định.' : null;
  if (t.default_layout_id != null) return null; // số chỗ suy ra từ sơ đồ
  if (t.scope === 'line') return 'Loại xe tuyến chở khách phải có sơ đồ ghế mặc định.';
  return Number.isInteger(t.seat_count) && (t.seat_count as number) >= 1 ? null : 'Số chỗ khách phải là số nguyên từ 1 trở lên.';
}

/** seat_count lưu xuống DB: có sơ đồ → null (suy ra từ sơ đồ); không chở khách → 0; còn lại là số nhập tay. */
export const storedSeatCount = (t: Pick<TypeState, 'is_passenger' | 'seat_count' | 'default_layout_id'>): number | null =>
  !t.is_passenger ? 0 : t.default_layout_id != null ? null : t.seat_count;
