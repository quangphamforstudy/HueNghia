import { useState } from 'react';
import { ticketQueries } from '@/entities/ticket';
import type { TicketEvent, TicketTimelineEntry } from '@/entities/ticket';
import { useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { CHEVRON_DOWN, CHEVRON_UP } from '@/shared/ui/icons';
import s from './TicketTimeline.module.css';

/** Tên + màu của từng event_type (B33). `tone` khớp class trong TicketTimeline.module.css. */
const EVENT: Record<TicketEvent, { label: string; tone: 'hold' | 'sold' | 'cancel' | 'move' | 'info' }> = {
  book: { label: 'Đặt vé', tone: 'hold' },
  edit: { label: 'Sửa thông tin', tone: 'info' },
  add_group: { label: 'Đặt thêm cho nhóm', tone: 'hold' },
  sell: { label: 'Bán vé', tone: 'sold' },
  split_sell: { label: 'Bán tách vé', tone: 'sold' },
  cancel_seat: { label: 'Hủy ghế', tone: 'cancel' },
  transfer: { label: 'Chuyển ghế', tone: 'move' },
  restore: { label: 'Đặt lại vé hủy', tone: 'hold' },
  rebook: { label: 'Đặt lại', tone: 'hold' },
  refund: { label: 'Hoàn tiền', tone: 'cancel' },
  assign_pickup: { label: 'Chỉ định trung chuyển', tone: 'move' },
  reprint: { label: 'In lại vé', tone: 'info' },
  migrated: { label: 'Dữ liệu cũ', tone: 'info' },
};

const STATUS: Record<TicketTimelineEntry['status'], string> = { hold: 'Đã đặt', sold: 'Đã bán', cancelled: 'Đã hủy', transferred: 'Đã chuyển' };

/** Tên cột của ticket_history → chữ hiển thị (changed_fields). */
const FIELD: Record<string, string> = {
  customer_name: 'Tên khách',
  customer_id: 'Tên khách',
  phone: 'SĐT',
  phone_extra: 'SĐT phụ',
  guest_type: 'Loại khách',
  first_stop: 'Trạm đi',
  from_station_id: 'Trạm đi',
  last_stop: 'Trạm đến',
  to_station_id: 'Trạm đến',
  pickup_address: 'Điểm đón',
  pickup_stop_id: 'Điểm đón',
  dropoff_address: 'Điểm trả',
  dropoff_stop_id: 'Điểm trả',
  has_luggage: 'Hành lý',
  luggage_note: 'Hành lý',
  note: 'Ghi chú',
  unit_price: 'Giá vé',
  is_double_seat: 'Ghế đôi',
  zero_price_reason: 'Lý do 0đ',
  agent_id: 'Đại lý',
  agent_name: 'Đại lý',
  status: 'Trạng thái',
  seat_codes: 'Ghế',
  paid_amount: 'Đã thu',
};
const fieldsText = (list: string[]) => [...new Set(list.map((f) => FIELD[f] ?? f))].join(', ');

/** Ghế vé này mất đi so với bản trước của CHÍNH vé đó (hủy / chuyển một phần hoặc hết ghế). */
function removedSeats(list: TicketTimelineEntry[], i: number): string[] {
  const cur = list[i];
  const prev = list
    .slice(0, i)
    .reverse()
    .find((x) => x.ticketId === cur.ticketId);
  return prev ? prev.seatCodes.filter((c) => !cur.seatCodes.includes(c)) : [];
}

/**
 * Khối "Lịch sử vé" trong panel vé (v_ticket_timeline, B33): các giai đoạn của vé theo thời gian — Đặt, Sửa, Bán, Hủy ghế, Đặt lại vé
 * hủy, Chuyển ghế, Hoàn tiền… kể cả các vé TRƯỚC nó trong chuỗi (backend nối theo transferred_from_ticket_id / restored_from_cancellation_id).
 * Chỉ hiện khi có khóa view_ticket_history (C24, nơi gọi kiểm). Tiêu đề lấy số lượng từ `count` (seat-map → history_count, A5) nên KHÔNG tải timeline
 * khi panel mở; chỉ gọi GET /booking/tickets/:id/timeline khi người dùng mở khối.
 */
export function TicketTimeline({ ticketId, ticketNo, count }: { ticketId: number; ticketNo: string; count: number }) {
  const [open, setOpen] = useState(false);

  return (
    <section className={s.wrap} aria-label="Lịch sử vé">
      <button type="button" className={s.toggle} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>Lịch sử vé{count > 0 ? ` (${count})` : ''}</span>
        {open ? CHEVRON_UP : CHEVRON_DOWN}
      </button>
      {open && <TimelineBody ticketId={ticketId} ticketNo={ticketNo} />}
    </section>
  );
}

/** Thân khối — chỉ mount khi mở nên chỉ khi đó mới tải timeline. */
function TimelineBody({ ticketId, ticketNo }: { ticketId: number; ticketNo: string }) {
  const q = useQuery(ticketQueries.timeline(ticketId));
  const list = q.status === 'success' ? q.data : null;
  return q.status === 'loading' ? (
    <p className={s.empty}>Đang tải lịch sử vé...</p>
  ) : q.status === 'error' ? (
    <p className={cx(s.empty, s.error)}>
      {q.message}{' '}
      <button type="button" className={s.retry} onClick={q.reload}>
        Thử lại
      </button>
    </p>
  ) : !list?.length ? (
    <p className={s.empty}>Chưa có dữ liệu lịch sử cho vé này.</p>
  ) : (
    <ol className={s.list}>
      {list.map((e, i) => {
        const ev = EVENT[e.event];
        const gone = removedSeats(list, i);
        const refundLike = e.event === 'refund' || e.event === 'cancel_seat';
        const prevTrip = i > 0 ? list[i - 1] : null;
        const tripChanged =
          !!e.tripName && (!prevTrip || prevTrip.tripName !== e.tripName || prevTrip.departDate !== e.departDate || prevTrip.departTime !== e.departTime);
        return (
          <li key={e.historyId} className={cx(s.item, s[`tone_${ev.tone}`])}>
            <span className={s.dot} aria-hidden="true" />
            <div className={s.main}>
              <div className={s.top}>
                <span className={s.badge}>{ev.label}</span>
                {e.ticketNo !== ticketNo && <span className={s.ticketNo}>Vé {e.ticketNo}</span>}
                <span className={s.status}>→ {STATUS[e.status]}</span>
                <time className={s.time}>{e.actedAt ? formatDateTime(e.actedAt) : '—'}</time>
              </div>
              {tripChanged && (
                <div className={s.line} title={e.tripName}>
                  Phơi: {e.departTime} {formatDate(e.departDate)} • {e.tripName}
                </div>
              )}
              <div className={s.line}>
                {e.seatCodes.length ? `Ghế: ${e.seatCodes.join(', ')}` : 'Không còn ghế'}
                {gone.length > 0 && (
                  <span className={s.gone}>
                    {' '}
                    • {e.event === 'transfer' ? 'Ghế chuyển đi' : 'Ghế bỏ'}: {gone.join(', ')}
                  </span>
                )}
              </div>
              <div className={s.line}>
                {e.customerName || 'Khách'} {e.phone && `• ${e.phone}`} • Tiền vé {formatMoney(e.totalAmount)} • Đã thu {formatMoney(Math.max(0, e.paidAmount))}
              </div>
              {e.paymentAmount != null && (
                <div className={cx(s.line, refundLike ? s.minus : s.plus)}>
                  {refundLike ? 'Hoàn' : 'Thu'} {formatMoney(e.paymentAmount)}
                  {e.paymentMethod && ` (${e.paymentMethod})`}
                </div>
              )}
              {e.reason && <div className={s.line}>Lý do: {e.reason}</div>}
              {e.changedFields.length > 0 && e.event === 'edit' && <div className={s.line}>Đổi: {fieldsText(e.changedFields)}</div>}
              <div className={s.by}>
                {e.actedByName || '—'}
                {e.actedStationName && ` • ${e.actedStationName}`}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
