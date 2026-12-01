import type { ShuttleNotice } from '@/entities/transship';
import { formatDateTime } from '@/shared/lib';
import { ak, cx } from '@/shared/ui';
import s from './TransshipPage.module.css';

/**
 * Một thông báo ghi chú Phòng vé nằm xen trong danh sách (shuttle_notice, TC-20 dạng 1; chỉ người có transship_assign thấy, chỉ ở tab Tất cả).
 * Không tự hết hạn: mất đi với người xem khi bấm "Đến vị trí" hoặc x (x có hộp xác nhận); đóng riêng từng người.
 */
export function NoticeRow({ notice: n, colSpan, onGo, onClose }: { notice: ShuttleNotice; colSpan: number; onGo: () => void; onClose: () => void }) {
  return (
    <tr className={s.noticeRow}>
      <td colSpan={colSpan}>
        <div className={s.noticeItem}>
          <span className={s.noticeText}>
            <b>Phòng vé ghi chú</b> · {n.phone || '—'} ({n.leg === 'pickup' ? 'chặng đón' : 'chặng trả'}): {n.noteSnapshot}
          </span>
          <span className={cx(ak.mono, s.noticeTime)}>{formatDateTime(n.createdAt)}</span>
          <button type="button" className={ak.btn} onClick={onGo}>
            Đến vị trí
          </button>
          <button type="button" className={s.noticeClose} aria-label="Đóng thông báo" title="Đóng thông báo (chỉ với bạn)" onClick={onClose}>
            &times;
          </button>
        </div>
      </td>
    </tr>
  );
}
