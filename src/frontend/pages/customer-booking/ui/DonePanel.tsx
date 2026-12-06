import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { BookedTicket } from '@/entities/storefront';
import { ROUTES } from '@/shared/config';
import { HoldCountdown, OrderActions } from '@/features/online-payment';
import { formatDate, formatMoney, useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { CHECK, INFO } from '@/shared/ui/icons';
import { SummaryRows } from './ReviewStep';
import s from './BookingPage.module.css';

/**
 * Màn sau khi đặt: mã vé (để tra cứu) và tóm tắt vé. Vé còn chờ thanh toán online (hold + có mã đơn) thì hiện đếm ngược hạn giữ chỗ, nút Thanh toán / Hủy đơn
 * (đến đây khi chưa mở được cổng VNPAY: `payNotice` là lý do). Vé không đi qua đơn online (backend cũ) thì chỉ hiện thông tin vé.
 */
export function DonePanel({ ticket, payNotice }: { ticket: BookedTicket; payNotice?: string }) {
  const [cancelled, setCancelled] = useState(false);
  const now = useNow(1000);
  const awaiting = ticket.status === 'hold' && !!ticket.orderCode && !cancelled;
  return (
    <section className={cx(s.panel, s.done)} aria-labelledby="bk-done">
      <span className={s.doneIcon}>{CHECK}</span>
      <h2 id="bk-done" className={s.panelTitle}>
        {cancelled ? 'Đã hủy đơn' : awaiting ? 'Đã giữ chỗ — chờ thanh toán' : 'Đặt vé thành công'}
      </h2>
      <p className={s.doneLead}>Mã vé của bạn — xem lại ở mục “Vé của tôi”:</p>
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
          ...(ticket.shuttlePickupName ? ([['Trung chuyển đón', ticket.shuttlePickupName]] as Array<[string, string]>) : []),
          ['Điểm xuống xe', ticket.dropoffName || '—'],
          ...(ticket.shuttleDropoffName ? ([['Trung chuyển trả', ticket.shuttleDropoffName]] as Array<[string, string]>) : []),
          ['Hành khách', `${ticket.passengerName} · ${ticket.phone}`],
          ['Tổng tiền', formatMoney(ticket.total)],
        ]}
      />
      {cancelled && (
        <p className={s.notice}>
          {INFO}
          <span>Đơn đã được hủy và ghế đã nhả. Bạn có thể đặt lại vé bất cứ lúc nào.</span>
        </p>
      )}
      {awaiting && ticket.orderCode && (
        <>
          <p className={s.notice}>
            {INFO}
            <span>
              {payNotice ? `${payNotice} ` : ''}Ghế đang được giữ cho bạn. Hoàn tất thanh toán qua VNPAY trước khi hết hạn giữ chỗ, nếu không vé sẽ tự hủy. Mã
              đơn: <b>{ticket.orderCode}</b>.
            </span>
          </p>
          <HoldCountdown holdUntil={ticket.holdUntil} />
          <OrderActions orderCode={ticket.orderCode} expired={ticket.holdUntil != null && ticket.holdUntil <= now} onCancelled={() => setCancelled(true)} />
        </>
      )}
      <div className={cx(s.actions, s.actionsCenter)}>
        <Link className={s.ghostBtn} to={ROUTES.customerOrders}>
          Vé của tôi
        </Link>
        <Link className={s.primaryLink} to={ROUTES.customer}>
          Về trang chủ
        </Link>
      </div>
    </section>
  );
}
