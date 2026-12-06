import { useState } from 'react';
import { describeError, isApiError, useAction, useQuery } from '@/shared/api';
import { bookingTotal, DEFAULT_HOLD_MINUTES, shuttleDeltaTotal, storefrontApi, storefrontQueries } from '@/entities/storefront';
import { payAndRedirect } from '@/features/online-payment';
import type { BookedTicket, PassengerInput, TripSearch } from '@/entities/storefront';
import { formatDate, formatMoney } from '@/shared/lib';
import { Button, cx } from '@/shared/ui';
import { INFO } from '@/shared/ui/icons';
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
  const total = bookingTotal(c.seats, c.trip ? shuttleDeltaTotal(c.trip.price, c.shuttlePickup, c.shuttleDropoff) : 0);
  return [
    ['Tuyến', regionLabel],
    ['Ngày giờ đi', `${formatDate(search.date)} · ${c.trip?.departTime ?? ''}`],
    ['Loại xe', c.trip?.vehicleType ?? ''],
    ['Ghế', c.seats.map((x) => x.code).join(', ')],
    ['Điểm lên xe', c.pickup?.name ?? ''],
    ...(c.shuttlePickup ? ([['Trung chuyển đón', c.shuttlePickup.name]] as Array<[string, string]>) : []),
    ['Điểm xuống xe', c.dropoff?.name ?? ''],
    ...(c.shuttleDropoff ? ([['Trung chuyển trả', c.shuttleDropoff.name]] as Array<[string, string]>) : []),
    ['Hành khách', `${p.name.trim()} · ${p.phone.trim()}`],
    ['Tổng tiền', formatMoney(total)],
  ];
}

/**
 * Bước 4 — xem lại, xác nhận đặt vé rồi chuyển sang cổng VNPAY thanh toán. Ghế vừa bị người khác lấy (409 SEAT_TAKEN) thì đưa khách về chọn lại ghế.
 * Đặt xong mà chưa mở được cổng (cổng bảo trì...) thì vẫn sang màn Hoàn tất với vé đang giữ chỗ, kèm lý do và nút thanh toán lại.
 */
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
  onBooked: (t: BookedTicket, payError?: string) => void;
}) {
  const action = useAction();
  const site = useQuery(storefrontQueries.site());
  const holdMinutes = site.status === 'success' ? site.data.holdMinutes : DEFAULT_HOLD_MINUTES;
  // Nhà xe tạm đóng bán online: không tạo đơn (backend cũng từ chối), báo rõ thay vì để khách bấm rồi gặp lỗi.
  const closed = site.status === 'success' && !site.data.onlinePaymentEnabled;
  // Lỗi do ghế / chuyến không còn giữ được thì mới đưa nút "Chọn lại ghế" (lỗi mạng, dữ liệu sai... thì chỉ cần bấm xác nhận lại).
  const [seatLost, setSeatLost] = useState(false);
  const { trip, pickup, dropoff } = choice;

  const submit = async () => {
    if (!trip || !pickup || !dropoff) return;
    setSeatLost(false);
    await action.run(async () => {
      let booked: BookedTicket;
      try {
        booked = await storefrontApi.createBooking({
          ...passenger,
          tripId: trip.id,
          seatCodes: choice.seats.map((x) => x.code),
          pickupStationId: pickup.id,
          dropoffStationId: dropoff.id,
          shuttlePickupStationId: choice.shuttlePickup?.id ?? null,
          shuttleDropoffStationId: choice.shuttleDropoff?.id ?? null,
        });
      } catch (e) {
        setSeatLost(isApiError(e) && (e.code === 'SEAT_TAKEN' || e.code === 'TRIP_CLOSED'));
        throw e;
      }
      // Vé đã giữ chỗ: sang cổng thanh toán (rời trang). Không có mã đơn (backend cũ) hoặc cổng lỗi thì ở lại màn Hoàn tất.
      if (!booked.orderCode) return onBooked(booked);
      try {
        await payAndRedirect(booked.orderCode);
      } catch (e) {
        onBooked(booked, describeError(e));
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
        <span>
          Sau khi xác nhận, bạn được chuyển sang cổng VNPAY để thanh toán. Ghế được giữ {holdMinutes} phút; quá hạn mà chưa thanh toán thì vé tự hủy và ghế được nhả.
        </span>
      </p>
      {closed && (
        <div className={s.stateError} role="alert">
          <span>Nhà xe đang tạm đóng đặt vé trực tuyến. Vui lòng liên hệ hotline hoặc quay lại sau.</span>
        </div>
      )}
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
          <Button type="button" loading={action.pending} disabled={closed} onClick={() => void submit()}>
            Xác nhận và thanh toán
          </Button>
        </div>
      </div>
    </section>
  );
}
