import { cx } from '@/shared/ui';
import type { GuestType } from '../model/types';
import s from './ticket.module.css';

type Stops = { guestType: GuestType; firstStop: string; lastStop: string; pickupAddress: string; dropoffAddress: string };

/**
 * Cột "Hành trình" dạng timeline dọc (getHistoryStopsDisplay + .pax-route của bản cũ): chấm đỏ = trạm đi, ghim xám = trạm đến,
 * nối bằng một đường kẻ ngắn; dòng phụ nhỏ dưới tên trạm là điểm rước / đón / trả trung chuyển nếu có. Dùng chung cho tab Hành khách
 * và tab Lịch sử để hai bảng trình bày hành trình giống hệt nhau.
 */
export function PaxRoute({ t }: { t: Stops }) {
  const pickLabel = t.guestType === 'Rước đường' ? 'Rước: ' : t.guestType === 'Trung chuyển' ? 'Đón: ' : '';
  const dropLabel = 'TC: '; // điểm trả = trung chuyển trả, mọi loại khách
  return (
    <div className={s.paxRoute}>
      <div className={cx(s.paxRouteRow, s.paxRouteFrom)}>
        <svg className={s.paxRouteIcon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="12" r="5" />
        </svg>
        <div className={s.paxRouteText}>
          {t.firstStop || '—'}
          {pickLabel && t.pickupAddress && (
            <div className={s.paxRouteSub}>
              {pickLabel}
              {t.pickupAddress}
            </div>
          )}
        </div>
      </div>
      <div className={s.paxRouteConnector} />
      <div className={cx(s.paxRouteRow, s.paxRouteTo)}>
        <svg
          className={s.paxRouteIcon}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z" />
          <circle cx="12" cy="10" r="3" />
        </svg>
        <div className={s.paxRouteText}>
          {t.lastStop || '—'}
          {t.dropoffAddress && (
            <div className={s.paxRouteSub}>
              {dropLabel}
              {t.dropoffAddress}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
