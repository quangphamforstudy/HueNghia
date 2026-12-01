import type { KeyboardEvent } from 'react';
import { TRIP_DISPLAY_LABEL } from '@/entities/trip';
import { formatMoney } from '@/shared/lib';
import { ak, cx } from '@/shared/ui';
import { PEN_ICON, ROUTE_ICON, TICKET_ICON } from './TripCard';
import type { TripView } from './TripCard';
import styles from './TripsPage.module.css';

/**
 * Trang Phơi xe dạng DANH SÁCH: mỗi phơi một dòng, cùng dữ liệu và thao tác với thẻ phơi (TripView) — STT liên tục qua các trang,
 * bấm dòng = mở phơi, ô tick cuối dòng = chọn để hủy nhiều phơi (như nút tròn trên thẻ).
 */
export function TripTable({ rows }: { rows: TripView[] }) {
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, v: TripView) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    v.onOpen();
  };
  const stop = (fn: () => void) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    fn();
  };
  return (
    <div className={styles.listWrap}>
      <table className={cx(ak.table, styles.list)}>
        <thead>
          <tr>
            <th className={ak.colStt}>STT</th>
            <th className={ak.center}>Giờ chạy</th>
            <th className={ak.center}>Ngày</th>
            <th>Tên phơi</th>
            <th className={ak.center}>Biển số</th>
            <th>Loại xe</th>
            <th className={ak.center}>Trạng thái</th>
            <th className={ak.center}>Ghế trống</th>
            <th className={ak.right}>Giá vé</th>
            <th className={ak.center}>Thao tác</th>
            <th className={ak.colCheck} aria-label="Chọn để hủy" />
          </tr>
        </thead>
        <tbody>
          {rows.map((v) => {
            const d = v.data;
            return (
              <tr
                key={v.id}
                tabIndex={0}
                aria-label={d.name}
                className={cx(styles.listRow, v.picked && ak.selectedRow)}
                data-status={d.status}
                onClick={v.onOpen}
                onKeyDown={(e) => onKey(e, v)}
              >
                <td className={ak.colStt}>{d.stt}</td>
                <td className={cx(ak.center, styles.listTime)}>{d.time || '--:--'}</td>
                <td className={cx(ak.center, ak.nowrap)}>{d.dateText}</td>
                <td className={styles.listName}>{d.name}</td>
                <td className={ak.center}>{d.plate ? <span className={styles.plate}>{d.plate}</span> : <span className={styles.muted}>—</span>}</td>
                <td className={ak.nowrap}>{d.vehicleType || '—'}</td>
                <td className={ak.center}>
                  <span className={styles.status} data-status={d.status}>
                    {TRIP_DISPLAY_LABEL[d.status]}
                  </span>
                </td>
                <td className={cx(ak.center, d.seats === '—' && styles.muted)}>{d.seats ?? '—'}</td>
                <td className={cx(ak.right, ak.nowrap, d.price == null && styles.muted)}>{d.price == null ? 'Chưa có giá' : formatMoney(d.price)}</td>
                <td className={ak.center}>
                  <div className={styles.listActions}>
                    <button type="button" className={cx(ak.btn, ak.btnSm, styles.iconOnly)} title="Xem lộ trình" aria-label="Xem lộ trình" onClick={stop(v.onRoute)}>
                      {ROUTE_ICON}
                    </button>
                    <button
                      type="button"
                      className={cx(ak.btn, ak.btnSm, styles.iconOnly)}
                      title={v.editLabel}
                      aria-label={v.editLabel}
                      onClick={stop(v.onEdit)}
                    >
                      {PEN_ICON}
                    </button>
                    <button
                      type="button"
                      className={cx(ak.btn, ak.btnSm, ak.btnPrimary)}
                      disabled={!v.onSell}
                      title={v.onSell ? 'Mở sơ đồ ghế của phơi để đặt / bán vé' : 'Bạn không có quyền đặt / bán vé'}
                      onClick={stop(() => v.onSell?.())}
                    >
                      {TICKET_ICON}
                      Bán vé
                    </button>
                  </div>
                </td>
                <td className={ak.colCheck} onClick={(e) => e.stopPropagation()}>
                  {v.check && <input type="checkbox" aria-label={v.check.label} checked={v.check.on} onChange={v.check.onToggle} />}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
