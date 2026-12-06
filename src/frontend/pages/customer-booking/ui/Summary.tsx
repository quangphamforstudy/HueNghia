import { bookingTotal, shuttleDeltaTotal } from '@/entities/storefront';
import { formatDate, formatMoney } from '@/shared/lib';
import { SummaryRows } from './ReviewStep';
import type { Choice } from './flow';
import s from './BookingPage.module.css';

/** Cột tóm tắt bên phải: chỉ hiện những gì khách đã chọn, tổng tiền cập nhật theo số ghế. */
export function Summary({ regionLabel, date, choice }: { regionLabel: string; date: string; choice: Choice }) {
  const { pickup, dropoff, trip, seats, shuttlePickup, shuttleDropoff } = choice;
  const rows: Array<[string, string]> = [['Tuyến', regionLabel], ['Ngày đi', formatDate(date)]];
  if (pickup) rows.push(['Lên xe', pickup.name]);
  if (dropoff) rows.push(['Xuống xe', dropoff.name]);
  if (shuttlePickup) rows.push(['Trung chuyển đón', shuttlePickup.name]);
  if (shuttleDropoff) rows.push(['Trung chuyển trả', shuttleDropoff.name]);
  if (trip) rows.push(['Chuyến', `${trip.departTime} · ${trip.vehicleType}`]);
  if (seats.length) rows.push(['Ghế', seats.map((x) => x.code).join(', ')]);
  return (
    <aside className={s.summary} aria-label="Tóm tắt chuyến đi">
      <h2>Chuyến của bạn</h2>
      <SummaryRows rows={rows} />
      <div className={s.sumTotal}>
        <span>Tổng tiền</span>
        <strong>{seats.length ? formatMoney(bookingTotal(seats, trip ? shuttleDeltaTotal(trip.price, shuttlePickup, shuttleDropoff) : 0)) : '—'}</strong>
      </div>
    </aside>
  );
}
