import { Link } from 'react-router-dom';
import type { BookedTicket } from '@/entities/storefront';
import { ROUTES } from '@/shared/config';
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { CHECK, INFO } from '@/shared/ui/icons';
import { SummaryRows } from './ReviewStep';
import s from './BookingPage.module.css';

/** Màn hoàn tất: mã vé (để tra cứu), tóm tắt vé và hạn giữ chỗ nếu backend trả. */
export function DonePanel({ ticket }: { ticket: BookedTicket }) {
  return (
    <section className={cx(s.panel, s.done)} aria-labelledby="bk-done">
      <span className={s.doneIcon}>{CHECK}</span>
      <h2 id="bk-done" className={s.panelTitle}>
        Đặt vé thành công
      </h2>
      <p className={s.doneLead}>Mã vé của bạn — vui lòng lưu lại để tra cứu:</p>
      <div className={s.ticketNo} aria-label={`Mã vé ${ticket.ticketNo}`}>
        {ticket.ticketNo}
      </div>
      <SummaryRows
        rows={[
          ['Tuyến', ticket.routeLabel],
          ['Ngày giờ đi', `${formatDate(ticket.departDate)} · ${ticket.departTime}`],
          ['Loại xe', ticket.vehicleType],
          ['Ghế', ticket.seatCodes.join(', ')],
          ['Điểm lên xe', ticket.pickupName || '—'],
          ['Điểm xuống xe', ticket.dropoffName || '—'],
          ['Hành khách', `${ticket.passengerName} · ${ticket.phone}`],
          ['Tổng tiền', formatMoney(ticket.total)],
        ]}
      />
      {ticket.status === 'hold' && (
        <p className={s.notice}>
          {INFO}
          <span>
            Vé đang được giữ chỗ{ticket.holdUntil ? ` đến ${formatDateTime(ticket.holdUntil)}` : ''}. Vui lòng thanh toán theo hướng dẫn của nhà xe để vé được xác nhận.
          </span>
        </p>
      )}
      <div className={cx(s.actions, s.actionsCenter)}>
        <Link className={s.ghostBtn} to={ROUTES.customerLookup}>
          Tra cứu vé của tôi
        </Link>
        <Link className={s.primaryLink} to={ROUTES.customer}>
          Về trang chủ
        </Link>
      </div>
    </section>
  );
}
