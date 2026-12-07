import { memo } from 'react';
import type { KeyboardEvent } from 'react';
import { isOnlinePending, noteWithReason, onlinePendingNote, phonesOf, seatLabel, shortStop, shuttleTicketPrinted } from '@/entities/ticket';
import type { SeatView, Ticket, TripSeat } from '@/entities/ticket';
import { formatDateTime } from '@/shared/lib';
import { cx } from '@/shared/ui';
import s from './BookingPage.module.css';

const GUEST_TAG: Record<string, string | undefined> = { 'Trung chuyển': s.guest_tc, 'Rước đường': s.guest_rd };
/** Chữ viết tắt loại khách khi thẻ ghế hẹp (sơ đồ 3 ô / hàng) — tên đầy đủ ở tooltip. */
const GUEST_SHORT: Record<string, string | undefined> = { 'Trung chuyển': 'TC', 'Rước đường': 'RĐ' };

/**
 * Thẻ ghế (seatCard() của bản cũ): mã ghế + chấm trạng thái + loại khách ngay cạnh ("A2 · Trung chuyển"), giá (rê chuột hiện nút "Hủy"),
 * baga + cọc cùng một hàng, nhóm "2: A2, A3" (số ghế: các ghế), chặng đi, điểm trung chuyển (TC đi / Rước, TC đến), KH, SĐT, ghi chú,
 * nút chân "ĐẶT VÉ" / "CHỈNH SỬA" / "THÔNG TIN".
 * Bấm thân thẻ = chọn ghế (chuyển ghế / đặt nhóm; ghế thuộc nhóm thì chọn cả nhóm, giữ Ctrl / Cmd để chọn riêng 1 ghế); bấm nút chân = mở panel.
 * memo: chọn 1 ghế chỉ vẽ lại thẻ đổi trạng thái, không vẽ lại cả sơ đồ — props phải ổn định (callback nhận `seat`, mảng nhóm tính sẵn theo sơ đồ).
 */
export const SeatCard = memo(function SeatCard({
  seat,
  ticket,
  view,
  narrow,
  picked,
  heldBy = null,
  focused = false,
  groupSeats,
  canCancel,
  staff,
  onClick,
  onFoot,
  onCancel,
}: {
  seat: TripSeat;
  ticket?: Ticket;
  view: SeatView;
  /** Sơ đồ 3 ô / hàng: chặng đi tách 2 dòng Đi / Đến (route-split-line của bản cũ). */
  narrow: boolean;
  picked: boolean;
  /** Ghế trống đang được NGƯỜI KHÁC chọn (seat_holds): tên người đó → nhãn "<tên> đang chọn"; null = không ai giữ. */
  heldBy?: string | null;
  /** Ghế của vé đang được đánh dấu (mở từ mã ghế trang Trung chuyển) — nháy viền cam đậm. */
  focused?: boolean;
  /** Các ghế đi chung (["A2", "A3", "A6"]) khi vé thuộc nhóm / có nhiều ghế; null = vé 1 ghế đứng riêng. */
  groupSeats: string[] | null;
  canCancel: boolean;
  /** Mã nhân viên đặt / bán (trang Tìm kiếm vé khách hàng) — có thì thêm dòng "NV: Đặt … · Bán …" trên chân thẻ. */
  staff?: { booked: string; sold: string };
  /** `single` = đang giữ Ctrl / Cmd: chỉ chọn đúng ghế này, không kéo theo cả nhóm. */
  onClick: (seat: TripSeat, single: boolean) => void;
  onFoot: (seat: TripSeat) => void;
  onCancel: (seat: TripSeat) => void;
}) {
  if (seat.isHidden) return <div className={cx(s.seatCard, s.seatHidden)} aria-hidden="true" />;
  const empty = !ticket;
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    onClick(seat, e.ctrlKey || e.metaKey);
  };
  const first = ticket ? shortStop(ticket.firstStop) : '—';
  const last = ticket ? shortStop(ticket.lastStop) : '—';
  const note = ticket ? noteWithReason(ticket) : '';
  const phones = ticket ? phonesOf(ticket) : [];
  const routeTitle =
    ticket && (ticket.pickupAddress || ticket.dropoffAddress)
      ? `Đón: ${ticket.pickupAddress || first} • Trả: ${ticket.dropoffAddress || last}`
      : `${first} → ${last}`;
  const name = seatLabel(seat);
  // Màu thẻ theo kênh: online (xanh dương) ưu tiên, rồi vé đại lý (tím); chỉ vé đang đặt / đã bán (v_hold, v_sold).
  const onlineTicket = ticket?.channel === 'online';
  const agentTicket = !onlineTicket && ticket?.agentId != null;
  // Điểm trung chuyển: khách Trung chuyển = TC đi, Rước đường = địa điểm rước (Khách trạm không có); TC đến hiện cho mọi loại khách nếu có.
  const pickupText = ticket && ticket.guestType !== 'Khách trạm' ? ticket.pickupAddress : '';
  const pickupLabel = ticket?.guestType === 'Rước đường' ? 'Rước' : 'TC đi';
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={picked}
      aria-label={`Ghế ${name}${ticket ? ` — ${ticket.customerName || 'khách'} (${view === 'boarded' ? 'đã lên xe' : view === 'sold' ? 'đã bán' : view === 'hold' ? 'đã đặt' : 'giá 0đ'})` : heldBy ? ` — ${heldBy} đang chọn` : ' — trống'}`}
      data-seat-card=""
      data-focus={focused || undefined}
      className={cx(s.seatCard, s[`v_${view}`], picked && s.seatPicked, focused && s.seatFocus, heldBy && !picked && s.seatHeld, onlineTicket && s.seatOnline, agentTicket && s.seatAgent)}
      title={onlineTicket && ticket ? (isOnlinePending(ticket) ? onlinePendingNote(ticket, formatDateTime) : 'Vé khách đặt qua website, đã thanh toán online') : agentTicket ? `Vé đại lý: ${ticket?.agentName || ''}`.trim() : undefined}
      onClick={(e) => onClick(seat, e.ctrlKey || e.metaKey)}
      onKeyDown={onKey}
    >
      <div className={s.seatTop}>
        <span className={s.seatHead}>
          <span className={s.seatCode}>
            {name}
            {!empty && <span className={s.dot} />}
            {view === 'boarded' && (
              <span
                aria-hidden="true"
                title={`Đã lên xe${seat.boardedAt ? ` lúc ${formatDateTime(seat.boardedAt)}` : ''}${seat.boardedByName ? ` — ${seat.boardedManual ? 'xác nhận thủ công bởi' : 'quét bởi'} ${seat.boardedByName}` : ''}`}
              >
                ✓
              </span>
            )}
          </span>
          {ticket && GUEST_TAG[ticket.guestType] && (
            <span
              className={cx(s.guestTag, GUEST_TAG[ticket.guestType], ticket.guestType === 'Trung chuyển' && shuttleTicketPrinted(ticket) && s.guest_tc_printed)}
              title={ticket.guestType === 'Trung chuyển' && shuttleTicketPrinted(ticket) ? 'Trung chuyển — đã in vé' : ticket.guestType}
            >
              <span className={s.tagFull}>{ticket.guestType}</span>
              <span className={s.tagShort}>{GUEST_SHORT[ticket.guestType]}</span>
            </span>
          )}
        </span>
        <span className={s.seatTopRight}>
          {heldBy && (
            <span className={s.heldTag} title={`${heldBy} đang chọn ghế này (giữ tạm tối đa 5 phút)`}>
              {heldBy} đang chọn
            </span>
          )}
          {ticket && (
            <span className={cx(s.priceTag, canCancel && s.priceSwap)}>
              {ticket.unitPrice === 0 ? 'Miễn phí' : `${ticket.unitPrice.toLocaleString('vi-VN')}đ`}
            </span>
          )}
          {ticket && canCancel && (
            <button
              type="button"
              className={s.cancelTag}
              onClick={(e) => {
                e.stopPropagation();
                onCancel(seat);
              }}
            >
              Hủy
            </button>
          )}
        </span>
      </div>
      {ticket && (ticket.hasLuggage || (ticket.status === 'hold' && ticket.depositAmount > 0)) && (
        <div className={s.secondRow}>
          {/* Baga cùng hàng với tiền cọc: chỉ nhãn "Baga", ghi chú baga xem khi rê chuột. */}
          <span>
            {ticket.hasLuggage && (
              <span className={s.luggageTag} title={ticket.luggageNote ? `Baga: ${ticket.luggageNote}` : 'Khách có baga'}>
                Baga
              </span>
            )}
          </span>
          {ticket.status === 'hold' && ticket.depositAmount > 0 && (
            <span className={s.depositTag} title={`Đã cọc ${ticket.depositAmount.toLocaleString('vi-VN')}đ`}>
              {ticket.depositAmount.toLocaleString('vi-VN')}đ
            </span>
          )}
        </div>
      )}
      {groupSeats && (
        <div className={s.seatLine} title={`${groupSeats.length} ghế đi chung: ${groupSeats.join(', ')}`}>
          <span className={s.groupBadge}>
            {groupSeats.length}: {groupSeats.join(', ')}
          </span>
        </div>
      )}
      {narrow && !empty ? (
        <>
          <div className={s.seatLine} title={ticket?.pickupAddress ? `Đón: ${ticket.pickupAddress}` : first}>
            Đi: <span className={s.stop}>{first}</span>
          </div>
          <div className={s.seatLine} title={ticket?.dropoffAddress ? `Trả: ${ticket.dropoffAddress}` : last}>
            Đến: <span className={s.stop}>{last}</span>
          </div>
        </>
      ) : (
        <div className={s.seatLine} title={empty ? undefined : routeTitle}>
          {empty ? (
            '—'
          ) : (
            <>
              <span className={s.stop}>{first}</span> → <span className={s.stop}>{last}</span>
            </>
          )}
        </div>
      )}
      {pickupText && (
        <div className={s.seatLine} title={`${pickupLabel}: ${pickupText}`}>
          {pickupLabel}: <span className={s.tcPoint}>{pickupText}</span>
        </div>
      )}
      {ticket?.dropoffAddress && (
        <div className={s.seatLine} title={`TC đến: ${ticket.dropoffAddress}`}>
          TC đến: <span className={s.tcPoint}>{ticket.dropoffAddress}</span>
        </div>
      )}
      <div className={s.seatLine}>KH: {ticket?.customerName || '—'}</div>
      {phones.length > 1 ? (
        <div className={s.seatPhones} title={`${phones.length} số điện thoại: ${phones.join(', ')}`}>
          SĐT ({phones.length}):
          {phones.map((ph) => (
            <span key={ph}>{ph}</span>
          ))}
        </div>
      ) : (
        <div className={s.seatLine}>SĐT: {phones[0] || '—'}</div>
      )}
      <div className={cx(s.seatNote, note && s.seatNoteOn)} title={note || undefined}>
        GC: {note || '—'}
      </div>
      {staff && (
        <div className={cx(s.seatLine, s.staffLine)}>
          NV: Đặt <b>{staff.booked || '—'}</b> · Bán <b>{staff.sold || '—'}</b>
        </div>
      )}
      <button
        type="button"
        className={s.footBtn}
        onClick={(e) => {
          e.stopPropagation();
          onFoot(seat);
        }}
      >
        <span className={s.footNormal}>{empty ? 'ĐẶT VÉ' : (ticket?.ticketNo ?? '')}</span>
        <span className={s.footHover}>{ticket?.status === 'sold' ? 'THÔNG TIN' : 'CHỈNH SỬA'}</span>
      </button>
    </div>
  );
});
