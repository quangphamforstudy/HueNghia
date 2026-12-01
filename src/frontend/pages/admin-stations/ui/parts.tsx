import { formatDateTime } from '@/shared/lib';
import { ak, cx } from '@/shared/ui';
import styles from './StationsPage.module.css';

/** Cột "Thứ tự": số thứ tự trong nhóm + ▲▼ xếp dọc (sort_order theo quãng đường A → B). */
export function OrderCell({ no, canUp, canDown, onMove }: { no: number; canUp: boolean; canDown: boolean; onMove: (delta: -1 | 1) => void }) {
  return (
    <td className={styles.colOrder}>
      <span className={styles.ordNo}>{no}</span>
      <span className={styles.mv}>
        <button type="button" disabled={!canUp} aria-label="Lên" title="Lên" onClick={() => onMove(-1)}>
          ▲
        </button>
        <button type="button" disabled={!canDown} aria-label="Xuống" title="Xuống" onClick={() => onMove(1)}>
          ▼
        </button>
      </span>
    </td>
  );
}

/** Ô "Tạo" / "Cập nhật": ngày một dòng, giờ + tên người thao tác dòng dưới (cột hẹp). */
export function AuditCell({ at, by, className }: { at: number | null; by: string; className?: string }) {
  const [date, time] = formatDateTime(at).split(' ');
  return (
    <td className={cx(ak.colDate, styles.audit, className)}>
      {at ? (
        <>
          {date}
          <div className={ak.cellSub}>
            {time} · {by || '—'}
          </div>
        </>
      ) : (
        '—'
      )}
    </td>
  );
}

/** Dòng tiêu đề nhóm theo tỉnh trong bảng. */
export function GroupRow({ colSpan, title, count, unit }: { colSpan: number; title: string | null; count: number; unit: string }) {
  return (
    <tr className={styles.groupRow}>
      <td colSpan={colSpan}>
        <b>{title ?? 'Chưa gán tỉnh / mồ côi'}</b>
        <span className={styles.groupCount}>
          {count} {unit}
        </span>
      </td>
    </tr>
  );
}
