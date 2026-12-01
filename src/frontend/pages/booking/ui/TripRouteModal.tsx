import type { CSSProperties } from 'react';
import { routeStopCounts } from '@/entities/ticket';
import type { SeatMap } from '@/entities/ticket';
import { formatDate } from '@/shared/lib';
import { AdminModal } from '@/shared/ui';
import s from './TripRouteModal.module.css';

const KIND_LABEL = { start: 'Điểm đi', pickup: 'Trạm', end: 'Điểm đến' } as const;

/**
 * "Lộ trình" ở Zone 2 (z2-link + tripRouteModal của ticketstaff.html bản cũ), dạng NGANG A → B → C: mỗi điểm một cột trên đường nối,
 * dưới tên điểm là 2 ô nhỏ Khách lên / Khách xuống đếm theo ghế của vé đang hiệu lực (routeStopCounts); lộ trình dài thì xuống hàng
 * (không cuộn ngang).
 * Thứ tự điểm lấy từ route_stops của backend (trip_pickup_station.seq).
 */
export function TripRouteModal({ map, onClose }: { map: SeatMap; onClose: () => void }) {
  const { trip } = map;
  const stops = map.routeStops;
  const { rows, unmatched } = routeStopCounts(stops, map.tickets);
  const seatsTitle = (label: string, seats: string[]) => (seats.length ? `${label}: ${seats.join(', ')}` : undefined);
  let pickupNo = 0;
  return (
    <AdminModal title="Lộ trình chuyến" cancelLabel="Đóng" xwide onClose={onClose}>
      <div className={s.head} title={trip.name}>
        {trip.departTime} - {trip.routeLabel || trip.name}
      </div>
      <p className={s.sub}>{[formatDate(trip.departDate), trip.plate, trip.vehicleTypeName].filter(Boolean).join(' • ')}</p>
      {stops.length ? (
        <div className={s.scroller}>
          <ol className={s.track} style={{ '--n': stops.length } as CSSProperties}>
            {stops.map((st, i) => {
              const r = rows[i];
              const label = st.kind === 'pickup' ? `${KIND_LABEL.pickup} ${++pickupNo}` : KIND_LABEL[st.kind];
              return (
                <li key={st.stationId} className={s.stop} data-kind={st.kind}>
                  <span className={s.dot} aria-hidden="true" />
                  <div className={s.label}>{label}</div>
                  <div className={s.name} title={st.name}>
                    {st.name || '—'}
                  </div>
                  <div className={s.boxes}>
                    <span
                      className={s.box}
                      data-dir="up"
                      data-zero={r.up === 0 || undefined}
                      title={seatsTitle('Ghế lên', r.upSeats)}
                      aria-label={`Khách lên: ${r.up}`}
                    >
                      <span className={s.boxLabel}>Lên</span>
                      {r.up}
                    </span>
                    <span
                      className={s.box}
                      data-dir="down"
                      data-zero={r.down === 0 || undefined}
                      title={seatsTitle('Ghế xuống', r.downSeats)}
                      aria-label={`Khách xuống: ${r.down}`}
                    >
                      <span className={s.boxLabel}>Xuống</span>
                      {r.down}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <p className={s.sub}>Chưa có thông tin lộ trình chi tiết cho phơi xe này.</p>
      )}
      {(unmatched.up > 0 || unmatched.down > 0) && (
        <p className={s.note}>
          Có vé chưa khớp trạm nào trên lộ trình: {unmatched.up} khách lên, {unmatched.down} khách xuống.
        </p>
      )}
    </AdminModal>
  );
}
