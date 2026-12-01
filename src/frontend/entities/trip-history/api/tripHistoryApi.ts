import { asRow, asRows, optNum, optStr, optTime, reqEnum, reqId, reqNum, reqStr, reqTime, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { DAILY_EVENTS, MANIFEST_STATUSES } from '../model/types';
import type { CancelledTrip, DailyEvent, Departure, Paged, ReopenEvent, TripHistoryFilters } from '../model/types';

/**
 * API Lịch sử phơi xe — trang Admin > Phòng vé (Plan/ERD_Phoi, khóa view_trip_history). HỢP ĐỒNG ĐỀ XUẤT cho backend, chỉ ĐỌC.
 * Tên trường JSON theo cột ERD (snake_case). Không có thao tác ghi. Danh sách phân trang ở backend (limit / offset, mới nhất trước).
 * Ngày lọc YYYY-MM-DD (múi giờ Asia/Ho_Chi_Minh), gồm cả hai đầu. q tìm theo tên phơi / biển số / tài xế / phụ xe.
 *
 *   GET /admin/trip-history/departures?q&from&to&limit&offset
 *        → { items[{ trip_id, trip_label, route_label, trip_date, departure_time, plate, driver_name, helper_name, departed_at, departed_by_name,
 *                    orig_ticket_count, orig_passenger_count, status DEPARTED|REOPEN|REOPEN_CLOSED|MANIFEST_CLOSED, frozen_at }], total }
 *        trip_manifest (1-1 với phơi; departed_at = created_at, departed_by_name = created_by). from / to lọc theo trip_date. Mới khởi hành trước.
 *   GET /admin/trip-history/reopens?q&from&to&limit&offset
 *        → { items[{ reopen_event_id, trip_id, trip_label, seq, status OPEN|CLOSED, reason, opened_at, opened_by_name, closed_at, closed_by_name,
 *                    tickets_added, passengers_added, amount_added }], total }   from / to lọc theo ngày opened_at. Mới mở trước.
 *   GET /admin/trip-history/cancelled?q&from&to&limit&offset
 *        → { items[{ trip_id, trip_label, route_label, trip_date, departure_time, cancel_reason, cancelled_at, cancelled_by_name }], total }
 *        trip.status = cancelled. from / to lọc theo trip_date. Mới hủy trước.
 *   GET /admin/trip-history/daily?date&q
 *        → [{ event_id, occurred_at, trip_id, trip_label, event create|bulk_create|update|cancel|depart|reopen|reopen_close|freeze|close, detail, user_name }]
 *        Toàn bộ diễn biến của MỘT ngày (theo giờ xảy ra, không phải ngày chạy của phơi), mới nhất trước. Gộp activity_logs (entity_type = trip:
 *        create, bulk_create, update, cancel, freeze) với trip_manifest (depart, close) và trip_reopen_event (reopen, reopen_close). Cần activity_logs.action có đủ
 *        các giá trị này (ERD_Phoi mục 14). Không phân trang (một ngày).
 */

const qs = (params: Record<string, string | number>) => {
  const s = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
  return s ? `?${s}` : '';
};
type Pg = { page: number; pageSize: number };
const paging = (p: Pg) => ({ limit: p.pageSize, offset: (p.page - 1) * p.pageSize });
const page = <T>(data: unknown, map: (r: Row) => T): Paged<T> => {
  const r = asRow(data);
  return { items: asRows(r.items ?? []).map(map), total: reqNum(r, 'total') };
};
const day = (r: Row, key: string) => optStr(r, key).slice(0, 10);
const hhmm = (r: Row, key: string) => optStr(r, key).slice(0, 5);
const query = (f: TripHistoryFilters, p: Pg) => qs({ q: f.q.trim(), from: f.from, to: f.to, ...paging(p) });

const toDeparture = (r: Row): Departure => ({
  tripId: reqNum(r, 'trip_id'),
  tripLabel: reqStr(r, 'trip_label'),
  routeLabel: optStr(r, 'route_label'),
  tripDate: day(r, 'trip_date'),
  departureTime: hhmm(r, 'departure_time'),
  plate: optStr(r, 'plate'),
  driverName: optStr(r, 'driver_name'),
  helperName: optStr(r, 'helper_name'),
  departedAt: reqTime(r, 'departed_at'),
  departedByName: optStr(r, 'departed_by_name'),
  ticketCount: optNum(r, 'orig_ticket_count') ?? 0,
  passengerCount: optNum(r, 'orig_passenger_count') ?? 0,
  status: reqEnum(r, 'status', MANIFEST_STATUSES),
  frozenAt: optTime(r, 'frozen_at'),
});
export async function listDepartures(f: TripHistoryFilters, p: Pg, signal?: AbortSignal): Promise<Paged<Departure>> {
  return page(await request(`/admin/trip-history/departures${query(f, p)}`, { signal }), toDeparture);
}

const toReopen = (r: Row): ReopenEvent => ({
  id: reqId(r, 'reopen_event_id'),
  tripId: reqNum(r, 'trip_id'),
  tripLabel: reqStr(r, 'trip_label'),
  seq: reqNum(r, 'seq'),
  status: reqEnum(r, 'status', ['OPEN', 'CLOSED'] as const),
  reason: optStr(r, 'reason'),
  openedAt: reqTime(r, 'opened_at'),
  openedByName: optStr(r, 'opened_by_name'),
  closedAt: optTime(r, 'closed_at'),
  closedByName: optStr(r, 'closed_by_name'),
  ticketsAdded: optNum(r, 'tickets_added') ?? 0,
  passengersAdded: optNum(r, 'passengers_added') ?? 0,
  amountAdded: optNum(r, 'amount_added') ?? 0,
});
export async function listReopens(f: TripHistoryFilters, p: Pg, signal?: AbortSignal): Promise<Paged<ReopenEvent>> {
  return page(await request(`/admin/trip-history/reopens${query(f, p)}`, { signal }), toReopen);
}

const toCancelled = (r: Row): CancelledTrip => ({
  tripId: reqNum(r, 'trip_id'),
  tripLabel: reqStr(r, 'trip_label'),
  routeLabel: optStr(r, 'route_label'),
  tripDate: day(r, 'trip_date'),
  departureTime: hhmm(r, 'departure_time'),
  cancelReason: optStr(r, 'cancel_reason'),
  cancelledAt: reqTime(r, 'cancelled_at'),
  cancelledByName: optStr(r, 'cancelled_by_name'),
});
export async function listCancelled(f: TripHistoryFilters, p: Pg, signal?: AbortSignal): Promise<Paged<CancelledTrip>> {
  return page(await request(`/admin/trip-history/cancelled${query(f, p)}`, { signal }), toCancelled);
}

export async function listDaily(date: string, q: string, signal?: AbortSignal): Promise<DailyEvent[]> {
  return asRows(await request(`/admin/trip-history/daily${qs({ date, q: q.trim() })}`, { signal })).map((r) => ({
    id: reqId(r, 'event_id'),
    occurredAt: reqTime(r, 'occurred_at'),
    tripId: reqNum(r, 'trip_id'),
    tripLabel: reqStr(r, 'trip_label'),
    event: reqEnum(r, 'event', DAILY_EVENTS),
    detail: optStr(r, 'detail'),
    userName: optStr(r, 'user_name'),
  }));
}
