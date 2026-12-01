/** Lịch sử phơi xe — trang Admin > Phòng vé (ERD_Phoi, khóa view_trip_history). Chỉ đọc. Thời điểm là epoch ms; ngày là YYYY-MM-DD. */

/** trip_manifest.status (MANIFEST_CLOSED thêm ở giai đoạn kết ca). */
export const MANIFEST_STATUSES = ['DEPARTED', 'REOPEN', 'REOPEN_CLOSED', 'MANIFEST_CLOSED'] as const;
export type ManifestStatus = (typeof MANIFEST_STATUSES)[number];

/** Một lượt khởi hành thật của phơi (trip_manifest: tạo đúng một lần lúc bấm Khởi hành). */
export interface Departure {
  tripId: number;
  tripLabel: string;
  routeLabel: string;
  tripDate: string;
  departureTime: string;
  plate: string;
  driverName: string;
  helperName: string;
  /** trip_manifest.created_at — giờ xuất phơi thật. */
  departedAt: number;
  departedByName: string;
  /** Số liệu phơi GỐC chụp lúc khởi hành (orig_ticket_count / orig_passenger_count). */
  ticketCount: number;
  passengerCount: number;
  status: ManifestStatus;
  /** trip_manifest.frozen_at — null = chưa đóng băng. */
  frozenAt: number | null;
}

/** Một lần Re-open (trip_reopen_event). */
export interface ReopenEvent {
  id: string;
  tripId: number;
  tripLabel: string;
  seq: number;
  status: 'OPEN' | 'CLOSED';
  reason: string;
  openedAt: number;
  openedByName: string;
  closedAt: number | null;
  closedByName: string;
  /** Số liệu CHỤP lúc đóng Re-open (chưa đóng thì 0). */
  ticketsAdded: number;
  passengersAdded: number;
  amountAdded: number;
}

/** Phơi đã hủy (trip.status = cancelled; bắt buộc cancel_reason, cancelled_at, cancelled_by). */
export interface CancelledTrip {
  tripId: number;
  tripLabel: string;
  routeLabel: string;
  tripDate: string;
  departureTime: string;
  cancelReason: string;
  cancelledAt: number;
  cancelledByName: string;
}

/** activity_logs.action của phơi (entity_type = trip) + các mốc manifest / Re-open. */
export const DAILY_EVENTS = ['create', 'bulk_create', 'update', 'cancel', 'depart', 'reopen', 'reopen_close', 'freeze', 'close'] as const;
export type DailyEventType = (typeof DAILY_EVENTS)[number];

/** Một dòng diễn biến phơi trong ngày. */
export interface DailyEvent {
  id: string;
  occurredAt: number;
  tripId: number;
  tripLabel: string;
  event: DailyEventType;
  detail: string;
  userName: string;
}

export interface TripHistoryFilters {
  q: string;
  from: string;
  to: string;
}

export interface Paged<T> {
  items: T[];
  total: number;
}
