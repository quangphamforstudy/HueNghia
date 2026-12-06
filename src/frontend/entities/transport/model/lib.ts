import type { ColsPerRow, LayoutSeat, SeatFloor, SeatLayout, VehicleScope, VehicleType } from './types';

export const SCOPE_LABEL: Record<VehicleScope, string> = { line: 'Xe tuyến', shuttle: 'Trung chuyển' };
export const DEFAULT_DRIVER_SEAT_LABEL = 'Tài xế';

/** Xếp A2 trước A10 (so sánh số theo giá trị). */
/** Giới hạn của backend (`amenities`): tối đa 20 mục, mỗi mục tối đa 50 ký tự. */
export const MAX_AMENITIES = 20;
export const MAX_AMENITY_LENGTH = 50;

/** Ô nhập "mỗi dòng một tiện nghi" → danh sách: bỏ khoảng trắng thừa, bỏ dòng trống, bỏ mục trùng (không phân biệt hoa thường). */
export function parseAmenities(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const v = line.replace(/\s+/g, ' ').trim();
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      out.push(v);
    }
  }
  return out;
}
export const amenitiesToText = (list: readonly string[]): string => list.join('\n');

export const naturalCompare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/** vehicles.plate: viết hoa, bỏ mọi khoảng trắng (CHECK ở DB). */
export const normalizePlate = (v: string) => v.replace(/\s+/g, '').toUpperCase();

/** Số chỗ bán được của sơ đồ = số ô không ẩn. */
export const bookableSeatCount = (l: Pick<SeatLayout, 'seats'>) => l.seats.filter((s) => !s.isHidden).length;

/** Sơ đồ còn dùng được: tồn tại và chưa bị xóa (sơ đồ chỉ bị tắt vẫn dùng bình thường). */
export const usableLayout = (id: number | null | undefined, layouts: SeatLayout[]) =>
  id == null ? undefined : layouts.find((l) => l.id === id && l.deletedAt === null);

/**
 * Số ghế ngồi được của loại xe — và cũng của mọi xe thuộc loại đó (xe KHÔNG lưu số ghế, không có sơ đồ riêng):
 * theo sơ đồ mặc định nếu sơ đồ còn dùng được, không có sơ đồ (xe trung chuyển) thì theo số chỗ nhập tay của loại xe.
 * Sơ đồ đã xóa thì coi như không còn: loại xe phải chọn sơ đồ khác (số ghế = 0 cho tới lúc đó).
 */
export const typeSeatCount = (t: Pick<VehicleType, 'defaultLayoutId' | 'seatCount'> | undefined, layouts: SeatLayout[]) => {
  if (!t) return 0;
  const l = usableLayout(t.defaultLayoutId, layouts);
  return l ? bookableSeatCount(l) : t.seatCount;
};

export const displayLabel = (s: Pick<LayoutSeat, 'label' | 'seatCode'>) => s.label || s.seatCode;

/** Số ô mỗi hàng: sơ đồ > 24 ghế dùng 3 ô/hàng, còn lại 2 ô/hàng (luật vẽ của source cũ; ghi vào cols_per_row). */
export const colsFor = (seatCount: number): ColsPerRow => (seatCount > 24 ? 3 : 2);

/* ---------- sinh mã ghế của sơ đồ (thay cho danh mục Ghế xe đã bỏ) ---------- */

/** Chữ cái mặc định của mã ghế khi người dùng để trống: tầng dưới A, tầng trên B. */
export const DEFAULT_SEAT_PREFIX: Record<SeatFloor, string> = { 1: 'A', 2: 'B' };
/** Số ghế tối đa mỗi tầng. */
export const MAX_SEATS_PER_FLOOR = 100;

/** Cách đặt mã ghế của sơ đồ: số ghế và chữ cái đứng trước số của từng tầng (A1, A2… / B1, B2…). */
export interface SeatNaming {
  down: number;
  up: number;
  prefixDown: string;
  prefixUp: string;
}
export const NEW_SEAT_NAMING: SeatNaming = { down: 0, up: 0, prefixDown: DEFAULT_SEAT_PREFIX[1], prefixUp: DEFAULT_SEAT_PREFIX[2] };

/** Ô chữ cái chỉ nhận chữ A–Z, tự viết hoa. */
export const cleanSeatPrefix = (v: string) => v.toUpperCase().replace(/[^A-Z]/g, '');
/** Chữ cái thật dùng để sinh mã của tầng: ô để trống thì dùng mặc định (A / B). */
export const seatPrefix = (v: string, floor: SeatFloor) => cleanSeatPrefix(v) || DEFAULT_SEAT_PREFIX[floor];

const clampCount = (n: number) => Math.min(MAX_SEATS_PER_FLOOR, Math.max(0, Math.floor(n) || 0));

/**
 * Sinh danh sách ghế của sơ đồ: tầng dưới <chữ dưới>1…<chữ dưới>n, tầng trên <chữ trên>1…<chữ trên>m (không có số 0 đằng trước).
 * Số đánh theo VỊ TRÍ ô: ô ẩn (lối đi) vẫn giữ mã của nó, ghế kế tiếp không bị dồn số. Ô cùng mã + cùng tầng với `prev` giữ lại
 * tên tuỳ chỉnh và trạng thái ẩn (thêm / bớt ghế không làm mất lối đi đã đánh dấu).
 */
export function buildLayoutSeats(n: SeatNaming, isDoubleDeck: boolean, prev: readonly LayoutSeat[]): LayoutSeat[] {
  const make = (floor: SeatFloor, count: number, prefix: string): LayoutSeat[] =>
    Array.from({ length: clampCount(count) }, (_, i) => {
      const seatCode = `${prefix}${i + 1}`;
      const old = prev.find((s) => s.seatCode === seatCode && s.floor === floor);
      return { seatCode, floor, sortOrder: 0, label: old?.label ?? '', isHidden: old?.isHidden ?? false };
    });
  return [...make(1, n.down, seatPrefix(n.prefixDown, 1)), ...(isDoubleDeck ? make(2, n.up, seatPrefix(n.prefixUp, 2)) : [])].map((s, i) => ({
    ...s,
    sortOrder: i,
  }));
}

/**
 * Đọc lại cách đặt mã từ sơ đồ đã lưu (mở form Sửa). Mỗi tầng đúng dạng <chữ>1, <chữ>2… liên tục theo thứ tự vẽ thì lấy được chữ cái;
 * không thì `custom` = true (sơ đồ cũ có mã tự đặt): số ghế vẫn đọc được, chữ cái để mặc định.
 */
export function readSeatNaming(l: Pick<SeatLayout, 'seats' | 'isDoubleDeck'>): { naming: SeatNaming; custom: boolean } {
  const floor = (f: SeatFloor) => {
    const list = l.seats.filter((s) => s.floor === f);
    const m = list.map((s) => /^([A-Z]+)(\d+)$/.exec(s.seatCode));
    const prefix = m[0]?.[1] ?? '';
    const regular = m.every((x, i) => x != null && x[1] === prefix && x[2] === String(i + 1));
    return { count: list.length, prefix: regular && prefix ? prefix : DEFAULT_SEAT_PREFIX[f], regular };
  };
  const d = floor(1);
  const u = floor(2);
  return {
    naming: { down: d.count, up: u.count, prefixDown: d.prefix, prefixUp: u.prefix },
    custom: !d.regular || (l.isDoubleDeck && !u.regular),
  };
}
