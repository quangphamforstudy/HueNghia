import { isPastDepartTime, NOT_DEPARTED_LABEL, TRIP_OVERDUE_MS } from '@/shared/lib';
import type { Trip, TripStatus } from './types';

/**
 * Trạng thái hiển thị trên thẻ phơi — như adminTripDisplayStatus() của source cũ, suy từ trips.status + xe đã gán:
 * open chưa có xe = "Chưa chỉ định", open đã có xe = "Đang bán", open đã có xe mà quá giờ chạy 2 tiếng = "Chưa chạy", departed = "Khởi hành", reopened = "Re-open", cancelled = "Đã hủy".
 */
export type TripDisplayKey = 'unassigned' | 'selling' | 'notDeparted' | 'departed' | 'reopened' | 'cancelled';

export const TRIP_DISPLAY_LABEL: Record<TripDisplayKey, string> = {
  unassigned: 'Chưa chỉ định',
  selling: 'Đang bán',
  notDeparted: NOT_DEPARTED_LABEL,
  departed: 'Khởi hành',
  reopened: 'Re-open',
  cancelled: 'Đã hủy',
};

export const TRIP_DISPLAY_KEYS = Object.keys(TRIP_DISPLAY_LABEL) as TripDisplayKey[];

/** `now` (ms) có thì phơi open đã có xe mà quá giờ chạy 2 tiếng là "Chưa chạy" (tách khỏi "Đang bán"); không truyền = không xét giờ. */
export function tripDisplayKey(t: Pick<Trip, 'status' | 'vehicleId'> & Partial<Pick<Trip, 'departDate' | 'departTime'>>, now?: number): TripDisplayKey {
  const byStatus: Record<Exclude<TripStatus, 'open'>, TripDisplayKey> = { departed: 'departed', reopened: 'reopened', cancelled: 'cancelled' };
  if (t.status !== 'open') return byStatus[t.status];
  if (t.vehicleId == null) return 'unassigned';
  return now != null && t.departDate && t.departTime && isPastDepartTime(t.departDate, t.departTime, now) ? 'notDeparted' : 'selling';
}

export { TRIP_OVERDUE_MS };

/** Phơi quá giờ chạy 2 tiếng mà chưa khởi hành (còn open) — hiện nhãn "Chưa chạy" cạnh trạng thái. */
export const tripNotDeparted = (t: Pick<Trip, 'status' | 'departDate' | 'departTime'>, now: number): boolean =>
  t.status === 'open' && isPastDepartTime(t.departDate, t.departTime, now);

/** Phơi xếp cuối NGÀY của nó: đã khởi hành, đã hủy, hoặc quá giờ chạy 2 tiếng mà chưa khởi hành. Re-open vẫn ở trên (đang bán thêm). */
export function tripSinks(t: Pick<Trip, 'status' | 'departDate' | 'departTime'>, now: number): boolean {
  return t.status === 'departed' || t.status === 'cancelled' || tripNotDeparted(t, now);
}

/**
 * Thứ tự trang Phơi xe: ngày chạy MỚI NHẤT trước; trong cùng ngày phơi còn bán theo giờ chạy sớm trước, rồi tới phơi đã khởi hành /
 * đã hủy / quá giờ 2 tiếng (cũng theo giờ chạy). Cùng giờ thì phơi tạo trước đứng trước.
 */
export function sortTripsByDay<T extends Pick<Trip, 'id' | 'status' | 'departDate' | 'departTime'>>(trips: readonly T[], now: number): T[] {
  return [...trips].sort(
    (a, b) =>
      b.departDate.localeCompare(a.departDate) ||
      Number(tripSinks(a, now)) - Number(tripSinks(b, now)) ||
      a.departTime.localeCompare(b.departTime) ||
      a.id - b.id,
  );
}

/* ---------- đổi hướng của phơi đã tạo (cùng quy tắc backend: trip-rules.ts directionChangeError + TRIP_HAS_TICKETS) ---------- */

/** Phần của hướng đủ để biết lộ trình tỉnh (direction + direction_via_region). */
export type DirectionRegions = { fromRegionId: number; viaRegionIds: number[]; toRegionId: number };

/** Lộ trình tỉnh của hướng: [tỉnh đi, các tỉnh qua, tỉnh đến]. */
export const directionPath = (d: DirectionRegions) => [d.fromRegionId, ...d.viaRegionIds, d.toRegionId];

/**
 * Phơi đang thuộc hướng `from` đổi sang hướng `to` được không: lộ trình mới phải CHỨA đủ, đúng thứ tự mọi tỉnh của lộ trình cũ — chỉ được chèn
 * thêm tỉnh (ở đầu, qua, hoặc nối dài), không đổi hay bỏ tỉnh nào (backend: 422 DIRECTION_LOCKED); SG-AG → BD-SG-AG được, BD-AG thì không.
 * Phơi đã có vé không được đổi trạm đến, mà trạm đến phải thuộc tỉnh đến của hướng → chỉ đổi được sang hướng CÙNG tỉnh đến.
 */
export function canSwitchDirection(from: DirectionRegions, to: DirectionRegions, hasTickets: boolean): boolean {
  const oldPath = directionPath(from);
  const newPath = directionPath(to);
  let i = 0;
  for (const r of newPath) if (r === oldPath[i]) i++;
  if (i !== oldPath.length) return false; // hướng mới phải chứa đủ lộ trình cũ
  return !hasTickets || from.toRegionId === to.toRegionId;
}

/** Phơi đã có vé (còn ít ghế trống hơn tổng ghế); chưa biết số ghế thì coi như chưa có — backend vẫn chặn (TRIP_HAS_TICKETS). */
export const tripHasTickets = (t: Pick<Trip, 'seatTotal' | 'seatEmpty'>) => t.seatTotal != null && t.seatEmpty != null && t.seatEmpty < t.seatTotal;

/** Sửa đủ thông tin phơi: chỉ khi chưa khởi hành (open). */
export const canEditTrip = (t: Pick<Trip, 'status'>) => t.status === 'open';
/** Đổi xe / tài xế / phụ xe: khi chưa khởi hành hoặc đang Re-open (ERD: đổi được cả khi re-open). */
export const canChangeCrew = (t: Pick<Trip, 'status'>) => t.status === 'open' || t.status === 'reopened';
/** Hủy phơi: chỉ phơi chưa khởi hành (backend kiểm thêm phơi còn vé thì chặn — 409). */
export const canCancelTrip = (t: Pick<Trip, 'status'>) => t.status === 'open';

/** Tên phơi gợi ý "Trạm đi - Trạm đến" — không kèm giờ chạy ở cuối (giờ đã hiện riêng trên thẻ phơi). */
export function suggestTripName(from: string, to: string): string {
  if (!from || !to) return '';
  return `${from} - ${to}`;
}

interface RouteLike {
  id: number;
  directionId: number;
  fromStationIds: number[];
  toStationIds: number[];
  pickupStationIds: number[];
  active: boolean;
  sortOrder: number;
}

/**
 * Tuyến chính của phơi suy từ trạm đi / trạm đến (pickBestRoute của source cũ), trong các tuyến đang bật của hướng:
 * khớp cả trạm đi + trạm đến (tính cả trạm có thể nhận) > khớp trạm đến > tuyến đầu tiên của hướng; không có tuyến nào → null.
 */
export function pickRoute<R extends RouteLike>(routes: R[], directionId: number | null, from: number | null, to: number | null): R | null {
  const list = routes.filter((r) => r.directionId === directionId && r.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const serves = (r: R, id: number | null, ends: number[]) => id != null && (ends.includes(id) || r.pickupStationIds.includes(id));
  return (
    list.find((r) => serves(r, from, r.fromStationIds) && serves(r, to, r.toStationIds)) ?? list.find((r) => serves(r, to, r.toStationIds)) ?? list[0] ?? null
  );
}

/** Các ngày YYYY-MM-DD từ `from` tới `to` (gồm cả hai đầu); sai thứ tự / sai định dạng → []. Tính theo UTC để không lệch múi giờ. */
export function dateRange(from: string, to: string): string[] {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return [];
  const out: string[] = [];
  for (let t = a; t <= b; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
