import type { SeatCell, ShuttleOption, StationChoice, TripOffer } from '@/entities/storefront';

/** Các bước của luồng đặt vé khách (hiện trên thanh tiến trình, trừ `done`). */
export type Step = 'route' | 'trip' | 'passenger' | 'review' | 'done';

export const STEPS: Array<{ key: Exclude<Step, 'done'>; label: string }> = [
  { key: 'route', label: 'Lộ trình' },
  { key: 'trip', label: 'Chuyến & ghế' },
  { key: 'passenger', label: 'Hành khách' },
  { key: 'review', label: 'Xác nhận' },
];

/** Lựa chọn của khách tích luỹ qua các bước; đổi bước trước thì bỏ các lựa chọn sau nó (xem BookingFlow). */
export interface Choice {
  pickup: StationChoice | null;
  dropoff: StationChoice | null;
  trip: TripOffer | null;
  seats: SeatCell[];
  /** Điểm trung chuyển đón / trả (chọn ở bước Hành khách); null = không dùng. Đổi chuyến thì bỏ. */
  shuttlePickup: ShuttleOption | null;
  shuttleDropoff: ShuttleOption | null;
}

export const EMPTY_CHOICE: Choice = { pickup: null, dropoff: null, trip: null, seats: [], shuttlePickup: null, shuttleDropoff: null };

/** Tổng tiền = tổng giá từng ghế đã chọn (trip_seat.price); chỉ để hiển thị — backend tính lại khi tạo vé. */
export const seatsTotal = (seats: readonly SeatCell[]): number => seats.reduce((sum, s) => sum + s.price, 0);
