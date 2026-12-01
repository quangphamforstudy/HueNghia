import type { ReactNode } from 'react';
import { cx } from '@/shared/ui';
import type { BookingTrip } from '../model/types';
import { TripCard } from './TripCard';
import s from './ticket.module.css';

/**
 * Danh sách phơi để chọn (dùng chung Zone 1 màn Đặt vé, Đặt lại vé ở Lịch sử, Chỉ định xe ở Trung chuyển): dòng "Phơi đi được (n)" + ô
 * "Hiện tất cả phơi" (chỉ khi truyền `fit`), rồi khối đang tải / lỗi / rỗng / các thẻ phơi. Dữ liệu lọc + sắp xếp do `pickableTrips` (hoặc
 * `visibleTrips` của Zone 1) tính sẵn; component chỉ hiển thị. `listClassName` = khung cuộn của nơi dùng.
 */
export function TripPickList({
  trips,
  selectedId,
  onSelect,
  loading,
  error,
  empty,
  fit,
  listClassName,
}: {
  trips: readonly BookingTrip[];
  selectedId: number | null;
  onSelect: (t: BookingTrip) => void;
  loading: boolean;
  /** Có lỗi tải: nội dung thông báo (kèm nút thử lại nếu cần). */
  error?: ReactNode;
  /** Nội dung khi không có phơi nào để hiện. */
  empty: ReactNode;
  /** Bộ đếm "Phơi đi được" + ô "Hiện tất cả phơi"; bỏ trống = không hiện dòng này. */
  fit?: { count: number; total: number; showAll: boolean; onShowAll: (v: boolean) => void; title?: string };
  listClassName?: string;
}) {
  return (
    <>
      {fit && (
        <div className={s.pickFit}>
          <span className={s.pickFitText} title={fit.title}>
            {fit.showAll ? `Đang hiện tất cả phơi (${fit.total})` : `Phơi đi được (${fit.count})`}
          </span>
          <label className={s.pickFitToggle}>
            <input type="checkbox" checked={fit.showAll} onChange={(e) => fit.onShowAll(e.target.checked)} />
            Hiện tất cả phơi
          </label>
        </div>
      )}
      <div className={listClassName}>
        {loading ? (
          <div className={s.pickEmpty}>Đang tải phơi xe...</div>
        ) : error ? (
          <div className={s.pickEmpty}>{error}</div>
        ) : trips.length ? (
          trips.map((t) => <TripCard key={t.id} t={t} selected={t.id === selectedId} onSelect={() => onSelect(t)} />)
        ) : (
          <div className={cx(s.pickEmpty)}>{empty}</div>
        )}
      </div>
    </>
  );
}
