import { NOT_DEPARTED_LABEL, useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { CLOCK } from '@/shared/ui/icons';
import { tripNotDeparted } from '../model/lib';
import type { BookingTrip } from '../model/types';
import s from './ticket.module.css';
/** Thẻ phơi (renderPhoiTripCardHtml của bản cũ) — dùng chung cho Zone 1 màn Quản lý vé và danh sách phơi của modal Đặt lại vé. */
export function TripCard({ t, selected, onSelect }: { t: BookingTrip; selected: boolean; onSelect: () => void }) {
  const now = useNow();
  return (
    <button
      type="button"
      className={cx(s.tripCard, selected && s.tripCardOn, t.status === 'cancelled' && s.tripCancelled)}
      aria-pressed={selected}
      onClick={onSelect}
      title={t.sellLocked ? 'Phơi đã khoá bán vé' : 'Phơi còn bán vé'}
    >
      <span className={s.tripHeader}>
        <span className={s.tripTime}>
          <span className={s.tripClock}>{CLOCK}</span>
          {t.departTime}
        </span>
        <span className={s.tripDivider} />
        {t.plate && <span className={s.tripPlate}>{t.plate}</span>}
        <span className={cx(s.tripSeats, t.status === 'reopened' ? s.tripSeatsReopen : t.sellLocked ? s.tripSeatsLocked : s.tripSeatsOpen)}>
          {t.seatBooked}/{t.seatTotal}
        </span>
      </span>
      <span className={s.tripName}>
        {t.name}
        {tripNotDeparted(t, now) && <span className={s.tripNotDeparted}>{NOT_DEPARTED_LABEL}</span>}
      </span>
    </button>
  );
}
