// Luật thuần của module Trung chuyển (Plan/ERD_Trungchuyen) — dùng chung cho modules/transship.ts và hook đồng bộ khi bán / chuyển / hủy vé (shuttle-core.ts).

export type Leg = 'pickup' | 'dropoff';
export type LegStatus = 'waiting' | 'enroute' | 'done';

/** Quyền vào màn (TC-17, TC-21 a): năm khóa trung chuyển và sell_ticket đều BAO GỒM view_transship. */
export const VIEW_KEYS = ['view_transship', 'transship_pickup', 'transship_assign', 'print_transship_list', 'print_transship_ticket', 'sell_ticket'] as const;

/** Phơi khởi hành 00:00 - 04:59 thì chặng đón lùi 1 ngày (rước từ tối hôm trước, TC-13). */
export const EVENING_PICKUP_BEFORE_HOUR = 5;

export interface LegRow {
  status: LegStatus;
  driver_id: bigint | null;
  started_at: Date | null;
  completed_at: Date | null;
}

/**
 * Trạng thái chặng TỰ CẬP NHẬT (TC-11, TC-21): chặng đón waiting (chưa tài xế) | enroute (có tài xế, vé chưa sold) | done (có tài xế và vé sold);
 * chặng trả waiting | done (done ngay khi có tài xế). Giờ thật completed_at giữ nguyên khi đã có (TC-19).
 */
export function settleLeg(leg: Leg, row: LegRow, ticketSold: boolean, now: Date): Pick<LegRow, 'status' | 'started_at' | 'completed_at'> {
  if (row.driver_id == null) return { status: 'waiting', started_at: null, completed_at: null };
  if (row.status === 'done') return { status: 'done', started_at: row.started_at, completed_at: row.completed_at ?? now }; // done không rời done nữa (TC-21)
  if (leg === 'dropoff') return { status: 'done', started_at: null, completed_at: row.completed_at ?? now };
  const started_at = row.started_at ?? now;
  if (ticketSold) return { status: 'done', started_at, completed_at: row.completed_at ?? now };
  return { status: 'enroute', started_at, completed_at: null };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const vnDay = (d: Date) => ymd(new Date(d.getTime() + 7 * 3_600_000)); // ngày theo Asia/Ho_Chi_Minh

/** Ngày thực tế của chặng, YYYY-MM-DD (TC-13); '' = không có chặng. */
export function legDay(
  leg: Leg,
  o: { ticketId: bigint | null; pickupDate: string; tripDate: string; departHHMM: string; hasDropoffAddress: boolean; status: LegStatus; completedAt: Date | null },
): string {
  if (leg === 'pickup' && o.status === 'done' && o.completedAt) return vnDay(o.completedAt);
  if (o.ticketId == null) return leg === 'pickup' ? o.pickupDate : '';
  if (leg === 'dropoff') return o.hasDropoffAddress ? o.tripDate : '';
  if (Number(o.departHHMM.slice(0, 2)) < EVENING_PICKUP_BEFORE_HOUR) return ymd(new Date(Date.parse(o.tripDate) - 86_400_000));
  return o.tripDate;
}

/** Số khách của vé = số ghế × (ghế đôi ? 2 : 1) (TC-15). */
export const guestsOfSeats = (seatCount: number, isDouble: boolean) => seatCount * (isDouble ? 2 : 1);

/** SĐT phụ chỉ được THÊM (TC-21 c): trả null nếu hợp lệ, ngược lại thông báo. */
export function phoneExtraError(prev: string[], next: string[]): string | null {
  return prev.every((p) => next.includes(p)) ? null : 'SĐT phụ chỉ được thêm số mới, không sửa hoặc xóa số đã có.';
}
