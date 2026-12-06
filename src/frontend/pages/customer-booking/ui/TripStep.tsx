import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  arriveAt,
  DEFAULT_BOOKING_CUTOFF_MINUTES,
  filterTrips,
  formatCutoff,
  formatDuration,
  HOUR_BANDS,
  isOnlineBookable,
  NO_TRIP_FILTER,
  PRICE_BANDS,
  storefrontQueries,
  vehicleTypesOf,
} from '@/entities/storefront';
import type { SeatCell, StationChoice, TripFilter, TripOffer, TripSearch } from '@/entities/storefront';
import { useQuery } from '@/shared/api';
import { formatMoney, useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { ARROW_RIGHT, BLANKET, BOLT, BOTTLE, CLOCK, INFO, WIFI } from '@/shared/ui/icons';
import { QueryBlock } from './QueryBlock';
import { SeatPicker } from './SeatPicker';
import s from './BookingPage.module.css';

const amenityIcon = (name: string) => {
  const n = name.toLowerCase();
  if (n.includes('wifi')) return WIFI;
  if (n.includes('sạc') || n.includes('usb')) return BOLT;
  if (n.includes('nước')) return BOTTLE;
  if (n.includes('chăn')) return BLANKET;
  return INFO;
};

function TripCard({ trip, open, closed, onToggle, children }: { trip: TripOffer; open: boolean; closed: boolean; onToggle: () => void; children: ReactNode }) {
  const arrive = arriveAt(trip.departTime, trip.durationMin);
  const full = trip.seatsEmpty <= 0;
  const low = !full && trip.seatsEmpty <= 5;
  // Đã đóng bán online (còn quá ít thời gian tới giờ chạy, hoặc admin tắt đặt vé online): không chọn chỗ được, kể cả khi còn ghế.
  const blocked = full || closed;
  return (
    <li className={cx(s.trip, open && s.tripOpen, blocked && s.tripFull)}>
      <div className={s.tripRow}>
        <div className={s.tripTime}>
          <div className={s.times}>
            <strong>{trip.departTime}</strong>
            {arrive && (
              <>
                {ARROW_RIGHT}
                <strong>
                  {arrive.time}
                  {arrive.nextDay && <sup>+1</sup>}
                </strong>
              </>
            )}
          </div>
          {trip.durationMin ? (
            <span className={s.duration}>
              {CLOCK}
              {formatDuration(trip.durationMin)}
            </span>
          ) : null}
        </div>
        <div className={s.tripInfo}>
          <div className={s.vehicle}>
            <b>{trip.vehicleType}</b>
            <span className={cx(s.seatsLeft, low && s.seatsLow, blocked && s.seatsNone)}>{closed ? 'Đã đóng bán online' : full ? 'Hết chỗ' : `Còn ${trip.seatsEmpty}/${trip.seatsTotal} chỗ`}</span>
          </div>
          <p className={s.stops}>
            {trip.fromStation} {ARROW_RIGHT} {trip.toStation}
          </p>
          {trip.amenities.length > 0 && (
            <ul className={s.amenities}>
              {trip.amenities.map((a) => (
                <li key={a}>
                  {amenityIcon(a)}
                  {a}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={s.tripSide}>
          <strong className={s.price}>{formatMoney(trip.price)}</strong>
          <button type="button" className={cx(s.chooseBtn, open && s.chooseOn)} disabled={blocked} aria-expanded={open} onClick={onToggle}>
            {closed ? 'Đã đóng bán' : full ? 'Hết chỗ' : open ? 'Đóng sơ đồ' : 'Chọn chỗ'}
          </button>
        </div>
      </div>
      {open && <div className={s.tripSeats}>{children}</div>}
    </li>
  );
}

/** Bước 2 — danh sách chuyến (lọc giá / loại xe / giờ đi) và sơ đồ ghế mở ngay dưới chuyến được chọn. */
export function TripStep({
  search,
  pickup,
  dropoff,
  trip,
  seats,
  onChange,
  onNext,
}: {
  search: TripSearch;
  pickup: StationChoice;
  dropoff: StationChoice;
  trip: TripOffer | null;
  seats: SeatCell[];
  onChange: (next: { trip: TripOffer | null; seats: SeatCell[] }) => void;
  onNext: () => void;
}) {
  const res = useQuery(storefrontQueries.trips(search, pickup.id, dropoff.id));
  const site = useQuery(storefrontQueries.site());
  // Chưa đọc được cài đặt thì dùng mặc định; backend vẫn là nơi chặn thật (409 ONLINE_CLOSED).
  const cutoff = site.status === 'success' ? site.data.bookingCutoffMinutes : DEFAULT_BOOKING_CUTOFF_MINUTES;
  const onlineOn = site.status === 'success' ? site.data.onlinePaymentEnabled : true;
  const now = useNow(30_000);
  const isClosed = (t: TripOffer) => !onlineOn || !isOnlineBookable(search.date, t.departTime, now, cutoff);
  const [filter, setFilter] = useState<TripFilter>(NO_TRIP_FILTER);
  const all = res.status === 'success' ? res.data : null;
  const shown = useMemo(() => (all ? filterTrips(all, filter) : []), [all, filter]);
  const types = useMemo(() => (all ? vehicleTypesOf(all) : []), [all]);
  const set = (patch: Partial<TripFilter>) => setFilter((f) => ({ ...f, ...patch }));

  return (
    <section className={s.panel} aria-labelledby="bk-trips">
      <div className={s.panelHead}>
        <h2 id="bk-trips" className={s.panelTitle}>
          Chọn chuyến xe
        </h2>
        {all && (
          <span className={s.count}>
            {shown.length}/{all.length} chuyến
          </span>
        )}
      </div>
      <p className={s.routeLine}>
        <b>{pickup.name}</b> {ARROW_RIGHT} <b>{dropoff.name}</b>
      </p>

      {!onlineOn && (
        <div className={s.stateError} role="alert">
          <span>Đặt vé online tạm ngưng. Vui lòng liên hệ nhà xe để đặt vé.</span>
        </div>
      )}
      <QueryBlock state={res} empty={(d) => d.length === 0} emptyText="Không có chuyến nào cho ngày và điểm đón / trả đã chọn. Hãy thử đổi ngày hoặc điểm đón / trả.">
        {() => (
          <>
            <div className={s.filters}>
              <label>
                <span>Giá vé</span>
                <select value={filter.price} onChange={(e) => set({ price: e.target.value })}>
                  <option value="">Tất cả mức giá</option>
                  {PRICE_BANDS.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Loại xe</span>
                <select value={filter.vehicleType} onChange={(e) => set({ vehicleType: e.target.value })}>
                  <option value="">Tất cả loại xe</option>
                  {types.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Giờ đi</span>
                <select value={filter.hour} onChange={(e) => set({ hour: e.target.value })}>
                  <option value="">Tất cả khung giờ</option>
                  {HOUR_BANDS.map((b) => (
                    <option key={b.key} value={b.key}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {onlineOn && all?.some(isClosed) && (
              <p className={s.notice}>
                {INFO}
                <span>Vé online đóng bán trước giờ chạy khoảng {formatCutoff(cutoff)}. Chuyến đã đóng bán vui lòng đặt qua hotline hoặc tại quầy.</span>
              </p>
            )}
            {shown.length === 0 ? (
              <div className={s.state}>
                Không có chuyến nào khớp bộ lọc.{' '}
                <button type="button" className={s.linkBtn} onClick={() => setFilter(NO_TRIP_FILTER)}>
                  Xoá bộ lọc
                </button>
              </div>
            ) : (
              <ul className={s.tripList}>
                {shown.map((t) => (
                  <TripCard
                    key={t.id}
                    trip={t}
                    open={trip?.id === t.id && !isClosed(t)}
                    closed={isClosed(t)}
                    onToggle={() => onChange(trip?.id === t.id ? { trip: null, seats: [] } : { trip: t, seats: [] })}
                  >
                    <SeatPicker tripId={t.id} pickupId={pickup.id} dropoffId={dropoff.id} selected={seats} onChange={(next) => onChange({ trip: t, seats: next })} onContinue={onNext} />
                  </TripCard>
                ))}
              </ul>
            )}
          </>
        )}
      </QueryBlock>
    </section>
  );
}
