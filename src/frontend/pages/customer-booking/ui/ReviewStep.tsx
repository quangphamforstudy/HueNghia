import { useState } from 'react';
import { isApiError, useAction } from '@/shared/api';
import { storefrontApi } from '@/entities/storefront';
import type { BookedTicket, PassengerInput, TripSearch } from '@/entities/storefront';
import { formatDate, formatMoney } from '@/shared/lib';
import { Button, cx } from '@/shared/ui';
import { INFO } from '@/shared/ui/icons';
import { seatsTotal } from './flow';
import type { Choice } from './flow';
import s from './BookingPage.module.css';

/** Dòng "nhãn — giá trị" của bảng tóm tắt; giá trị dài tự xuống dòng, không tràn. */
export function SummaryRows({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className={s.rows}>
      {rows.map(([k, v]) => (
        <div key={k} className={s.row}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function bookingRows(search: TripSearch, regionLabel: string, c: Choice, p: PassengerInput): Array<[string, string]> {
  const total = seatsTotal(c.seats);
  return [
    ['Tuyến', regionLabel],
    ['Ngày giờ đi', `${formatDate(search.date)} · ${c.trip?.departTime ?? ''}`],
    ['Loại xe', c.trip?.vehicleType ?? ''],
    ['Ghế', c.seats.map((x) => x.code).join(', ')],
    ['Điểm lên xe', c.pickup?.name ?? ''],
    ['Điểm xuống xe', c.dropoff?.name ?? ''],
    ['Hành khách', `${p.name.trim()} · ${p.phone.trim()}`],
    ['Tổng tiền', formatMoney(total)],
  ];
}

/** Bước 4 — xem lại và xác nhận đặt vé. Ghế vừa bị người khác lấy (409 SEAT_TAKEN) thì đưa khách về chọn lại ghế. */
export function ReviewStep({
  search,
  regionLabel,
  choice,
  passenger,
  onBack,
  onReselectSeats,
  onBooked,
}: {
  search: TripSearch;
  regionLabel: string;
  choice: Choice;
  passenger: PassengerInput;
  onBack: () => void;
  onReselectSeats: () => void;
  onBooked: (t: BookedTicket) => void;
}) {
  const action = useAction();
  // Lỗi do ghế / chuyến không còn giữ được thì mới đưa nút "Chọn lại ghế" (lỗi mạng, dữ liệu sai... thì chỉ cần bấm xác nhận lại).
  const [seatLost, setSeatLost] = useState(false);
  const { trip, pickup, dropoff } = choice;

  const submit = async () => {
    if (!trip || !pickup || !dropoff) return;
    setSeatLost(false);
    await action.run(async () => {
      try {
        onBooked(
          await storefrontApi.createBooking({
            ...passenger,
            tripId: trip.id,
            seatCodes: choice.seats.map((x) => x.code),
            pickupStationId: pickup.id,
            dropoffStationId: dropoff.id,
          }),
        );
      } catch (e) {
        setSeatLost(isApiError(e) && (e.code === 'SEAT_TAKEN' || e.code === 'TRIP_CLOSED'));
        throw e;
      }
    });
  };

  return (
    <section className={s.panel} aria-labelledby="bk-review">
      <h2 id="bk-review" className={s.panelTitle}>
        Xác nhận đặt vé
      </h2>
      <SummaryRows rows={bookingRows(search, regionLabel, choice, passenger)} />
      <p className={s.notice}>
        {INFO}
        <span>Vé sẽ được giữ chỗ sau khi xác nhận. Nhà xe chưa thu tiền trực tuyến — bạn thanh toán theo hướng dẫn của nhà xe khi nhận vé.</span>
      </p>
      {action.error && (
        <div className={s.stateError} role="alert">
          <span>{action.error}</span>
        </div>
      )}
      <div className={cx(s.actions, s.actionsSplit)}>
        <button type="button" className={s.ghostBtn} onClick={onBack} disabled={action.pending}>
          Quay lại
        </button>
        <div className={s.actionGroup}>
          {seatLost && (
            <button type="button" className={s.ghostBtn} onClick={onReselectSeats} disabled={action.pending}>
              Chọn lại ghế
            </button>
          )}
          <Button type="button" loading={action.pending} onClick={() => void submit()}>
            Xác nhận đặt vé
          </Button>
        </div>
      </div>
    </section>
  );
}
