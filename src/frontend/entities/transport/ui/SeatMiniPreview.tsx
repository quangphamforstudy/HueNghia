import { cx } from '@/shared/ui';
import type { SeatLayout } from '../model/types';
import styles from './SeatMiniPreview.module.css';

type PreviewLayout = Pick<SeatLayout, 'isDoubleDeck' | 'seats' | 'colsPerRow'>;

/**
 * Sơ đồ ghế thu nhỏ ở thẻ danh sách (slMiniPreview cũ): ô xám = ghế, ô trong suốt = ô ẩn, ô đen = ghế tài xế
 * nằm 1 hàng riêng phía trên tầng 1. Tầng 2 có hàng giữ chỗ để hàng ghế của 2 tầng thẳng nhau.
 */
export function SeatMiniPreview({ layout }: { layout: PreviewLayout }) {
  const cols = { gridTemplateColumns: `repeat(${layout.colsPerRow}, 1fr)` };
  const floors = layout.isDoubleDeck ? ([1, 2] as const) : ([1] as const);
  return (
    <div className={styles.wrap}>
      <div className={styles.floors}>
        {floors.map((floor) => (
          <div key={floor} className={styles.floor}>
            {layout.isDoubleDeck && <span className={styles.label}>{`T${floor}`}</span>}
            <div className={cx(styles.grid, styles.driverRow)} style={cols}>
              <span className={cx(styles.cell, floor === 1 ? styles.driver : styles.spacer)} title={floor === 1 ? 'Ghế tài xế' : undefined} />
            </div>
            <div className={styles.grid} style={cols}>
              {layout.seats
                .filter((s) => s.floor === floor)
                .map((s) => (
                  <span key={s.seatCode} className={cx(styles.cell, s.isHidden && styles.hidden)} />
                ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
