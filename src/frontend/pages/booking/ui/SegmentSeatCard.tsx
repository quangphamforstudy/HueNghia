import { freeSegments, seatLabel, segmentOf, shortStop } from '@/entities/ticket';
import type { RouteStop, SeatTicket, Segment, Ticket, TripSeat } from '@/entities/ticket';
import { formatDateTime } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { CLOSE, SWAP } from '@/shared/ui/icons';
import s from './BookingPage.module.css';

type Row = { seg: Segment; ticket: Ticket | null; st?: SeatTicket };

/**
 * Khối NỐI TUYẾN nằm NGOÀI, ngay dưới thẻ ghế (BACKEND_TODO C13) — thẻ ghế vẫn là thẻ thường hiện vé đầu tiên của ghế; khối này liệt kê các chặng CÒN LẠI:
 * vé khác trên cùng ghế (mỗi vé một dòng: chặng · khách, dài thì "…"; bấm = mở vé, ⇄ / × = chuyển / hủy đúng vé đó) và chặng trống (dòng nét
 * đứt + "+ Nối tuyến" = đặt vé mới đúng chặng đó). Mỗi dòng một hàng chữ để thẻ không cao thêm nhiều.
 */
export function SeatSegments({
  seat,
  stops,
  byId,
  canBook,
  canTouch,
  canCancel,
  onOpen,
  onCancel,
  onTransfer,
  onConnect,
  move = null,
}: {
  seat: TripSeat;
  stops: readonly RouteStop[];
  byId: Map<number, Ticket>;
  /** Được đặt vé mới vào chặng trống (quyền + phơi chưa khóa). */
  canBook: boolean;
  canTouch: (t: Ticket) => boolean;
  canCancel: (t: Ticket) => boolean;
  onOpen: (seat: TripSeat, t: Ticket) => void;
  onCancel: (seat: TripSeat, t: Ticket) => void;
  onTransfer: (seat: TripSeat, t: Ticket) => void;
  onConnect: (seat: TripSeat, seg: Segment) => void;
  /**
   * Đang CHUYỂN vé: chặng trống `free` của ghế này nhận được vé đang chuyển (chặng của vé nằm trọn trong chặng trống) thì dòng trống có nút
   * "Chuyển vào đây" để chọn ghế này làm ghế đích (ghép nối tuyến, ghế vẫn giữ vé hiện có). `picked` = ghế đã được chọn làm đích (bấm lại để bỏ).
   */
  move?: { fits: (seat: TripSeat, free: Segment) => boolean; picked: (seat: TripSeat) => boolean; onPick: (seat: TripSeat) => void } | null;
}) {
  const lastSeq = stops.length - 1;
  const name = (i: number) => shortStop(stops[i]?.name ?? '') || '—';
  // Vé đầu (seat.ticketId) đã hiện ở thân thẻ → khối này chỉ còn các vé khác + chặng trống, theo thứ tự đi.
  const rows: Row[] = [
    ...seat.tickets.filter((x) => x.ticketId !== seat.ticketId).map((x) => ({ seg: segmentOf(x, lastSeq), ticket: byId.get(x.ticketId) ?? null, st: x })),
    ...freeSegments(seat, lastSeq).map((seg) => ({ seg, ticket: null })),
  ].sort((a, b) => a.seg.from - b.seg.from);
  const label = seatLabel(seat);
  // Bấm trong khối không được kích hoạt thao tác của thân thẻ (chọn ghế để chuyển).
  const stop = (fn: () => void) => (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    fn();
  };

  return (
    <div className={s.segBox} role="group" aria-label={`Nối tuyến ghế ${label}`} onClick={(e) => e.stopPropagation()}>
      <div className={s.segHead}>Nối tuyến · {seat.tickets.length} vé</div>
      {rows.map(({ seg, ticket, st }) => {
        const route = `${name(seg.from)} → ${name(seg.to)}`;
        if (!ticket)
          return (
            <div key={`free-${seg.from}`} className={s.segFree} title={`${stops[seg.from]?.name} → ${stops[seg.to]?.name}: còn trống`}>
              <span className={s.segRoute}>{route}</span>
              <span className={s.segEmpty}>Trống</span>
              {move && move.fits(seat, seg) && (
                <button
                  type="button"
                  className={cx(s.segMove, move.picked(seat) && s.segMoveOn)}
                  aria-pressed={move.picked(seat)}
                  title={`Chuyển vé đang chọn vào chặng ${route} của ghế ${label} (ghép nối tuyến)`}
                  onClick={stop(() => move.onPick(seat))}
                >
                  {move.picked(seat) ? '✓ Chuyển vào đây' : 'Chuyển vào đây'}
                </button>
              )}
              {canBook && (
                <button type="button" className={s.segConnect} title={`Đặt vé chặng ${route} trên ghế ${label}`} onClick={stop(() => onConnect(seat, seg))}>
                  + Nối tuyến
                </button>
              )}
            </div>
          );
        // Lên xe theo TỪNG vé (QR quét theo chặng): vé đã quét → xanh lá như thẻ ghế "Đã lên xe".
        const view = st?.boardedAt ? 'boarded' : ticket.unitPrice === 0 ? 'free' : ticket.status;
        const boardedTitle = st?.boardedAt
          ? ` · đã lên xe ${formatDateTime(st.boardedAt)}${st.boardedByName ? ` (${st.boardedManual ? 'xác nhận thủ công bởi' : 'quét bởi'} ${st.boardedByName})` : ''}`
          : '';
        return (
          <div key={ticket.id} className={cx(s.segRow, s[`seg_${view}`])}>
            <button
              type="button"
              className={s.segMain}
              title={`${route} · ${ticket.customerName || 'Khách'} · ${ticket.phone || '—'}${boardedTitle} — mở vé ${ticket.ticketNo}`}
              onClick={stop(() => onOpen(seat, ticket))}
            >
              <span className={s.segRoute}>{route}</span>
              <span className={s.segWho}>{ticket.customerName || ticket.phone || 'Khách'}</span>
              {st?.boardedAt && (
                <span className={s.segBoarded} aria-label="đã lên xe">
                  ✓
                </span>
              )}
            </button>
            {canTouch(ticket) && (
              <span className={s.segActs}>
                <button
                  type="button"
                  className={s.segAct}
                  aria-label={`Chuyển vé ${ticket.ticketNo}`}
                  title="Chuyển ghế vé này"
                  onClick={stop(() => onTransfer(seat, ticket))}
                >
                  {SWAP}
                </button>
                {canCancel(ticket) && (
                  <button
                    type="button"
                    className={cx(s.segAct, s.segActDanger)}
                    aria-label={`Hủy vé ${ticket.ticketNo}`}
                    title="Hủy vé này"
                    onClick={stop(() => onCancel(seat, ticket))}
                  >
                    {CLOSE}
                  </button>
                )}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
