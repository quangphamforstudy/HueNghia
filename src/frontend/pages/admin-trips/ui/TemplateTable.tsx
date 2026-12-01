import type { KeyboardEvent } from 'react';
import { formatMoney } from '@/shared/lib';
import { ak, cx } from '@/shared/ui';
import { PEN_ICON } from './TripCard';
import type { TripCardData } from './TripCard';
import styles from './TripsPage.module.css';

/** Một phơi mẫu trên trang Phơi xe (chế độ "Tạo phơi xe hàng loạt") — dùng chung cho thẻ và dòng bảng. */
export interface TemplateView {
  id: number;
  code: string;
  data: TripCardData;
  picked: boolean;
  /** Ô chọn để tạo hàng loạt; không có = phơi mẫu đang tắt (không chọn được). */
  check?: { label: string; on: boolean; onToggle: () => void };
  onOpen: () => void;
  /** Không có = không có quyền sửa phơi mẫu. */
  onEdit?: () => void;
}

/**
 * Phơi xe mẫu dạng DANH SÁCH (cùng nút đổi dạng với phơi xe): mỗi phơi mẫu một dòng, STT theo thứ tự đang hiển thị; bấm dòng = như bấm thẻ
 * (phơi mẫu đang dùng thì chọn / bỏ chọn, đang tắt thì mở sửa), ô tick cuối dòng = chọn để tạo hàng loạt, nút bút = sửa phơi mẫu.
 */
export function TemplateTable({ rows }: { rows: TemplateView[] }) {
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, v: TemplateView) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    v.onOpen();
  };
  return (
    <div className={styles.listWrap}>
      <table className={cx(ak.table, styles.list)}>
        <thead>
          <tr>
            <th className={ak.colStt}>STT</th>
            <th className={ak.center}>Mã mẫu</th>
            <th className={ak.center}>Giờ chạy</th>
            <th>Tên phơi mẫu</th>
            <th>Loại xe</th>
            <th className={ak.center}>Trạng thái</th>
            <th className={ak.right}>Giá vé</th>
            <th className={ak.center}>Thao tác</th>
            <th className={ak.colCheck} aria-label="Chọn để tạo hàng loạt" />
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
                <td className={cx(ak.center, ak.mono)}>{v.code}</td>
                <td className={cx(ak.center, styles.listTime)}>{d.time || '--:--'}</td>
                <td className={styles.listName}>{d.name}</td>
                <td className={ak.nowrap}>{d.vehicleType || '—'}</td>
                <td className={ak.center}>
                  <span className={styles.status} data-status={d.status}>
                    {d.statusLabel}
                  </span>
                </td>
                <td className={cx(ak.right, ak.nowrap, d.price == null && styles.muted)}>{d.price == null ? 'Chưa có giá' : formatMoney(d.price)}</td>
                <td className={ak.center}>
                  {v.onEdit ? (
                    <div className={styles.listActions}>
                      <button
                        type="button"
                        className={cx(ak.btn, ak.btnSm, styles.iconOnly)}
                        title="Sửa phơi mẫu"
                        aria-label={`Sửa phơi mẫu ${d.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          v.onEdit?.();
                        }}
                      >
                        {PEN_ICON}
                      </button>
                    </div>
                  ) : (
                    <span className={styles.muted}>—</span>
                  )}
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
