import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { closingQueries } from '@/entities/closing';
import { isRootAdmin, usePermission, useSession } from '@/entities/session';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate } from '@/shared/lib';
import s from './BookingLayout.module.css';

const BELL = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.7 21a2 2 0 0 1-3.4 0" />
  </svg>
);

const REASON: Record<'active' | 'locked' | 'resigned', string> = { active: 'đang làm', locked: 'tài khoản bị khóa', resigned: 'đã nghỉ việc' };
const days = (h: number) => (h >= 48 ? `${Math.floor(h / 24)} ngày` : `${h} giờ`);

/**
 * Chuông nhắc việc trên header khu Đặt vé (chủ chốt 30/10/2026). CHỈ nhắc, không đổi dữ liệu:
 *  - Phơi đã khởi hành quá N giờ chưa kết phơi (ERD_KetPhoi P9) — người có khóa freeze_trip và admin gốc;
 *  - Nhân viên (có khóa kết ca) còn dòng chưa kết quá N giờ (ERD_KetCa S14b) — chỉ admin gốc; tài khoản khóa / nghỉ việc bấm vào để Kết thay.
 * Không có khóa nào ở trên thì không hiện chuông. Số N do backend trả về, frontend không đặt cứng.
 */
export function NotificationBell() {
  const session = useSession();
  const isRoot = !!session && isRootAdmin(session);
  const canTrips = usePermission('freeze_trip');
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const tripsQ = useQuery(closingQueries.tripReminders(canTrips));
  const shiftsQ = useQuery(closingQueries.shiftReminders(isRoot));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    // Mở chuông thì tải lại để có số liệu mới nhất.
    tripsQ.reload();
    shiftsQ.reload();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
    // reload ổn định (useCallback); chỉ chạy khi đổi trạng thái mở.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!canTrips && !isRoot) return null;

  const trips = tripsQ.status === 'success' && tripsQ.data ? tripsQ.data : null;
  const shifts = shiftsQ.status === 'success' && shiftsQ.data ? shiftsQ.data : null;
  const count = (trips?.items.length ?? 0) + (shifts?.items.length ?? 0);
  const failed = tripsQ.status === 'error' || shiftsQ.status === 'error';
  const go = (path: string) => {
    setOpen(false);
    navigate(path);
  };

  return (
    <div className={s.bellWrap} ref={ref}>
      <button
        type="button"
        className={s.bell}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={count ? `Nhắc việc: ${count} mục` : 'Nhắc việc'}
        onClick={() => setOpen((v) => !v)}
      >
        {BELL}
        {count > 0 && <span className={s.bellBadge}>{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div className={s.bellPop} role="dialog" aria-label="Nhắc việc">
          <div className={s.bellHead}>Nhắc việc</div>
          {failed && <div className={s.bellErr}>Không tải được một phần nhắc việc.</div>}
          {canTrips && (
            <section className={s.bellSec}>
              <h4>Phơi chưa kết phơi{trips ? ` (quá ${days(trips.remindHours)})` : ''}</h4>
              {!trips?.items.length ? (
                <p className={s.bellEmpty}>{tripsQ.status === 'loading' ? 'Đang tải…' : 'Không có phơi nào quá hạn.'}</p>
              ) : (
                trips.items.map((t) => (
                  <button key={t.tripId} type="button" className={s.bellItem} onClick={() => go(`${ROUTES.booking}?trip=${t.tripId}&date=${t.departDate}`)}>
                    <span className={s.bellRow}>
                      <b title={t.tripLabel}>{t.tripLabel}</b>
                      <em className={s.bellAge}>{days(t.hoursSinceDeparted)}</em>
                    </span>
                    <span className={s.bellMeta}>
                      {formatDate(t.departDate)} • {t.plate || '—'}
                    </span>
                    {(t.hasOpenReopen || t.advancePending) && (
                      <span className={s.bellTags}>
                        {t.hasOpenReopen && <em>Đang Re-open</em>}
                        {t.advancePending && <em>Chưa nhận lại tiền ứng</em>}
                      </span>
                    )}
                  </button>
                ))
              )}
            </section>
          )}
          {isRoot && (
            <section className={s.bellSec}>
              <h4>Nhân viên chưa kết ca{shifts ? ` (quá ${days(shifts.remindHours)})` : ''}</h4>
              {!shifts?.items.length ? (
                <p className={s.bellEmpty}>{shiftsQ.status === 'loading' ? 'Đang tải…' : 'Không có ai quá hạn.'}</p>
              ) : (
                shifts.items.map((u) => (
                  <button
                    key={u.userId}
                    type="button"
                    className={s.bellItem}
                    onClick={() => go(u.reason === 'active' ? ROUTES.bookingShift : `${ROUTES.bookingShift}?behalf=${encodeURIComponent(u.userId)}`)}
                  >
                    <span className={s.bellRow}>
                      <b title={u.name}>
                        {u.name} {u.code && <small>({u.code})</small>}
                      </b>
                      <em className={s.bellAge}>{days(u.hoursPending)}</em>
                    </span>
                    <span className={s.bellMeta}>
                      {u.stationName || '—'} • {REASON[u.reason]}
                    </span>
                    {u.reason !== 'active' && (
                      <span className={s.bellTags}>
                        <em>Bấm để kết ca thay</em>
                      </span>
                    )}
                  </button>
                ))
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
