import { useMemo } from 'react';
import { DEFAULT_MAX_SEATS_PER_BOOKING, groupByFloor, seatColumns, storefrontQueries, toggleSeat } from '@/entities/storefront';
import type { SeatCell } from '@/entities/storefront';
import { useQuery } from '@/shared/api';
import { formatMoney } from '@/shared/lib';
import { Button, cx } from '@/shared/ui';
import { QueryBlock } from './QueryBlock';
import { seatsTotal } from './flow';
import s from './BookingPage.module.css';

const SEAT_ICON = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v12a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5Z" />
    <path d="M2 8a1 1 0 0 1 1-1h2v8H3a1 1 0 0 1-1-1V8Zm17-1h2a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2V7Z" />
  </svg>
);

/** Sơ đồ ghế của một chuyến theo chặng đón → trả: ghế trống chọn được, ghế đã có người khoá; tối đa `max_seats` ghế mỗi lần (cài đặt trang khách). */
export function SeatPicker({
  tripId,
  pickupId,
  dropoffId,
  selected,
  onChange,
  onContinue,
}: {
  tripId: number;
  /** Điểm đón / trả khách đã chọn: ghế trống và giá được tính theo đúng chặng này. */
  pickupId: number;
  dropoffId: number;
  selected: SeatCell[];
  onChange: (seats: SeatCell[]) => void;
  onContinue: () => void;
}) {
  const res = useQuery(storefrontQueries.seats(tripId, pickupId, dropoffId));
  const site = useQuery(storefrontQueries.site());
  // Chưa đọc được cài đặt thì dùng mặc định; backend vẫn là nơi chặn thật (422 khi vượt).
  const maxSeats = site.status === 'success' ? site.data.maxSeats : DEFAULT_MAX_SEATS_PER_BOOKING;
  const seats = res.status === 'success' ? res.data : null;
  const floors = useMemo(() => (seats ? groupByFloor(seats) : []), [seats]);
  const cols = seatColumns(seats?.length ?? 0);
  const codes = selected.map((x) => x.code);

  // Ghế đã chọn mà lần tải lại cho thấy vừa có người lấy thì bỏ khỏi lựa chọn.
  const still = seats ? selected.filter((x) => seats.find((c) => c.code === x.code)?.taken === false) : selected;
  const lost = selected.length - still.length;

  const toggle = (seat: SeatCell) => {
    const next = toggleSeat(codes, seat.code, maxSeats);
    onChange(next.map((c) => seats?.find((x) => x.code === c) ?? selected.find((x) => x.code === c)).filter((x): x is SeatCell => !!x));
  };

  return (
    <QueryBlock state={res} empty={(d) => d.length === 0} emptyText="Chuyến này chưa có sơ đồ ghế.">
      {() => (
        <div className={s.seatBox}>
          {lost > 0 && (
            <div className={s.stateError} role="alert">
              <span>{lost} ghế bạn chọn vừa có người đặt trước. Vui lòng chọn ghế khác.</span>
              <button type="button" className={s.linkBtn} onClick={() => onChange(still)}>
                Bỏ ghế đó
              </button>
            </div>
          )}
          <div className={s.floors}>
            {floors.map((f) => (
              <div key={f.label} className={s.floor}>
                {(floors.length > 1 || f.floor !== 'down') && <h4>{f.label}</h4>}
                <div className={cx(s.seatGrid, cols === 3 && s.seatGrid3)}>
                  {f.seats.map((seat) => {
                    const on = codes.includes(seat.code);
                    return (
                      <button
                        key={seat.code}
                        type="button"
                        className={cx(s.seat, on && s.seatOn, seat.taken && s.seatTaken)}
                        disabled={seat.taken}
                        aria-pressed={on}
                        aria-label={`Ghế ${seat.code}${seat.taken ? ', đã có người' : ''}`}
                        onClick={() => toggle(seat)}
                      >
                        {SEAT_ICON}
                        <span>{seat.code}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <ul className={s.legend} aria-label="Chú thích ghế">
            <li>
              <span className={s.swatch} />
              Trống
            </li>
            <li>
              <span className={cx(s.swatch, s.swatchOn)} />
              Đang chọn
            </li>
            <li>
              <span className={cx(s.swatch, s.swatchTaken)} />
              Đã có người
            </li>
          </ul>
          <div className={s.seatBar}>
            <div className={s.seatSum}>
              {selected.length ? (
                <>
                  Đã chọn <b>{selected.length}</b> ghế ({codes.join(', ')}) — <b className={s.total}>{formatMoney(seatsTotal(selected))}</b>
                </>
              ) : (
                `Chọn tối đa ${maxSeats} ghế cho một lần đặt.`
              )}
            </div>
            <Button type="button" disabled={selected.length === 0 || lost > 0} onClick={onContinue}>
              Tiếp tục
            </Button>
          </div>
        </div>
      )}
    </QueryBlock>
  );
}
