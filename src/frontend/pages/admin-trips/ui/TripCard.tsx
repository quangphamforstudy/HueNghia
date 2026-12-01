import type { KeyboardEvent, ReactNode } from 'react';
import { TRIP_DISPLAY_LABEL } from '@/entities/trip';
import type { TripDisplayKey } from '@/entities/trip';
import { formatMoney } from '@/shared/lib';
import { ak, cx } from '@/shared/ui';
import styles from './TripsPage.module.css';

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const ROUTE_ICON = svg(
  <>
    <path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z" />
    <path d="M15 5.764v15.472M9 3.236v15.472" />
  </>,
);
const PEN_ICON = svg(
  <>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </>,
);
const TICKET_ICON = svg(
  <>
    <path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1a2 2 0 0 0 0 4v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a2 2 0 0 0 0-4V9Z" />
    <path d="M13 5v2M13 17v2M13 11v2" />
  </>,
);
const CHECK_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

export interface TripCardData {
  /** Số thứ tự trong danh sách (phơi xe: liên tục qua các trang; phơi mẫu: theo thứ tự đang hiển thị); không truyền = không hiện. */
  stt?: number;
  time: string;
  /** Ngày dd/MM/yyyy; phơi mẫu: chữ mô tả ("Phơi mẫu · PM001"). */
  dateText: string;
  plate: string;
  status: TripDisplayKey;
  /** Nhãn badge thay nhãn trạng thái (phơi mẫu: "Đang dùng" / "Đang tắt"). */
  statusLabel?: string;
  name: string;
  nameExtra?: string;
  vehicleType: string;
  /** Không truyền (phơi mẫu — chưa có ngày chạy nên không có ghế trống) thì bỏ hẳn ô Ghế trống, 2 ô còn lại chia đôi. */
  seats?: string;
  price: number | null;
}

/** Một phơi trên trang Phơi xe — dùng chung cho thẻ (TripCard) và dòng bảng (TripTable). */
export interface TripView {
  id: number;
  data: TripCardData;
  picked: boolean;
  /** Ô chọn để hủy nhiều phơi; không có = phơi không hủy được / không có quyền. */
  check?: { label: string; on: boolean; onToggle: () => void };
  onOpen: () => void;
  onRoute: () => void;
  editLabel: string;
  onEdit: () => void;
  /** Không có = không có quyền đặt / bán vé (nút Bán vé bị khoá). */
  onSell?: () => void;
}

/**
 * Thẻ phơi (.phoi-card của source cũ): giờ + biển số | ngày | badge trạng thái → tên phơi → Loại xe / Ghế trống (phơi thật) / Giá vé → footer.
 * `check` = nút tròn tick chọn ở góc phải; `corner` = nút icon cạnh đó (xem lộ trình / sửa phơi mẫu); `footer` = 2 nút cuối thẻ.
 */
export function TripCard({
  data,
  picked,
  check,
  corner,
  footer,
  template,
  onOpen,
}: {
  data: TripCardData;
  picked?: boolean;
  check?: { label: string; on: boolean; onToggle: () => void };
  corner?: { label: string; icon: ReactNode; onClick: () => void };
  footer?: ReactNode;
  template?: boolean;
  onOpen: () => void;
}) {
  const corners = (check ? 1 : 0) + (corner ? 1 : 0);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onOpen();
  };
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={data.name}
      aria-pressed={check ? check.on : undefined}
      className={cx(styles.card, template && styles.cardTemplate, picked && styles.cardPicked)}
      data-status={data.status}
      onClick={onOpen}
      onKeyDown={onKey}
    >
      {check && (
        <button
          type="button"
          className={cx(styles.check, check.on && styles.checkOn)}
          aria-label={check.label}
          aria-pressed={check.on}
          onClick={(e) => {
            e.stopPropagation();
            check.onToggle();
          }}
        >
          {check.on && CHECK_ICON}
        </button>
      )}
      {corner && (
        <button
          type="button"
          className={cx(styles.iconBtn, check && styles.iconBtnShift)}
          title={corner.label}
          aria-label={corner.label}
          onClick={(e) => {
            e.stopPropagation();
            corner.onClick();
          }}
        >
          {corner.icon}
        </button>
      )}
      <div className={cx(styles.top, corners === 1 && styles.topPadOne, corners === 2 && styles.topPadTwo)}>
        <div className={styles.schedule}>
          <div className={styles.timeRow}>
            {data.stt != null && <span className={styles.stt}>#{data.stt}</span>}
            <span className={styles.time}>{data.time || '--:--'}</span>
            {/* Chưa có xe thì không hiện chip — badge trạng thái đã ghi "Chưa chỉ định". */}
            {!template && data.plate && <span className={styles.plate} title={data.plate}>{data.plate}</span>}
          </div>
          <span className={styles.date}>{data.dateText}</span>
        </div>
        <span className={styles.status} data-status={data.status}>
          {data.statusLabel ?? TRIP_DISPLAY_LABEL[data.status]}
        </span>
      </div>
      <div className={styles.name}>
        {data.name}
        {data.nameExtra && <span className={styles.nameExtra}>{data.nameExtra}</span>}
      </div>
      <div className={cx(styles.meta, data.seats == null && styles.metaTwo)}>
        <div className={styles.metaItem}>
          <label>Loại xe</label>
          <span title={data.vehicleType}>{data.vehicleType || '—'}</span>
        </div>
        {data.seats != null && (
          <div className={styles.metaItem}>
            <label>Ghế trống</label>
            <span className={data.seats === '—' ? styles.muted : undefined}>{data.seats}</span>
          </div>
        )}
        <div className={styles.metaItem}>
          <label>Giá vé</label>
          <span
            className={data.price == null ? styles.muted : undefined}
            title={data.price == null ? 'Cặp trạm + loại xe chưa có giá ở "Quản lý giá"' : undefined}
          >
            {data.price == null ? 'Chưa có giá' : formatMoney(data.price)}
          </span>
        </div>
      </div>
      {footer && <div className={styles.cardFooter}>{footer}</div>}
    </div>
  );
}

/** 2 nút cuối thẻ phơi: Chỉnh sửa (hoặc Xem) | Bán vé (mở sơ đồ ghế của phơi ở màn Đặt vé; không có `onSell` = không có quyền → khoá). */
export function TripCardFooter({ editLabel, onEdit, onSell }: { editLabel: string; onEdit: () => void; onSell?: () => void }) {
  return (
    <>
      <button
        type="button"
        className={cx(ak.btn, ak.btnSm)}
        onClick={(e) => {
          e.stopPropagation();
          onEdit();
        }}
      >
        {PEN_ICON}
        {editLabel}
      </button>
      <button
        type="button"
        className={cx(ak.btn, ak.btnSm, ak.btnPrimary)}
        disabled={!onSell}
        title={onSell ? 'Mở sơ đồ ghế của phơi để đặt / bán vé' : 'Bạn không có quyền đặt / bán vé'}
        onClick={(e) => {
          e.stopPropagation();
          onSell?.();
        }}
      >
        {TICKET_ICON}
        Bán vé
      </button>
    </>
  );
}

export { PEN_ICON, TICKET_ICON };
