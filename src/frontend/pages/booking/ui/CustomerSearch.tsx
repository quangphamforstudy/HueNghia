import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { canAccessPath, useSession } from '@/entities/session';
import { bookedByLabel, soldByLabel, ticketQueries } from '@/entities/ticket';
import type { HistoryRow, SeatView, Ticket, TripSeat } from '@/entities/ticket';
import { EMPTY_FILTERS, filterRows, transshipQueries } from '@/entities/transship';
import { useQuery } from '@/shared/api';
import { KEYWORD_PARAM, ROUTES } from '@/shared/config';
import { formatDate } from '@/shared/lib';
import { cx, showToast } from '@/shared/ui';
import { CLOSE, SEARCH } from '@/shared/ui/icons';
import { SeatCard } from './SeatCard';
import s from './BookingPage.module.css';
import c from './CustomerSearch.module.css';

/** Vé (bản chụp cuối ở Lịch sử) → dữ liệu thẻ ghế: cùng một thẻ với sơ đồ ghế, một thẻ cho cả vé (mã ghế ghép "A1, A2"). */
function toCard(r: HistoryRow): { seat: TripSeat; ticket: Ticket; view: SeatView } {
  const unitPrice = r.seatCount > 0 ? Math.round(r.totalAmount / r.seatCount) : r.totalAmount;
  const status = r.status === 'sold' ? 'sold' : 'hold';
  const ticket: Ticket = {
    id: r.ticketId,
    ticketNo: r.ticketNos.join(', '),
    status,
    groupTicketId: r.groupTicketId,
    customerName: r.customerName,
    phone: r.phone,
    phoneExtra: r.phoneExtra,
    shuttleDrivers: [],
    shuttlePrintedLegs: [],
    guestType: r.guestType,
    firstStop: r.firstStop,
    lastStop: r.lastStop,
    fromStationId: r.fromStationId,
    toStationId: r.toStationId,
    pickupAddress: r.pickupAddress,
    pickupStopId: r.pickupStopId,
    dropoffAddress: r.dropoffAddress,
    dropoffStopId: r.dropoffStopId,
    hasLuggage: r.hasLuggage,
    luggageNote: r.luggageNote,
    note: r.note,
    unitPrice,
    isDoubleSeat: false,
    zeroPriceReason: r.zeroPriceReason,
    agentId: r.agentId,
    agentName: '',
    seatCodes: r.seatCodes,
    depositAmount: 0,
    depositMethod: null,
    paidAmount: 0,
    totalAmount: r.totalAmount,
    remainingAmount: 0,
    bookedByName: r.bookedByName,
    bookedByCode: r.bookedByCode,
    soldByName: r.soldByName,
    soldByCode: r.soldByCode,
    historyCount: 0,
    createdAt: null,
    updatedAt: r.actedAt,
    paxOrder: null,
    channel: r.channel,
    onlinePending: false,
    holdExpiresAt: null,
    paymentOrderId: null,
  };
  const seat: TripSeat = {
    seatCode: r.seatCodes[0] ?? '',
    label: r.seatCodes.join(', '),
    floorType: 'down',
    isHidden: false,
    sortOrder: 0,
    price: unitPrice,
    ticketId: r.ticketId,
    tickets: [{ ticketId: r.ticketId, fromSeq: null, toSeq: null }],
  };
  return { seat, ticket, view: unitPrice === 0 ? 'free' : status };
}

/**
 * "Tìm kiếm vé khách hàng" (customerHistoryView + renderHistorySeatMap của ticketstaff bản cũ) — mở từ ô tìm kiếm thanh trên (Enter / nút tìm /
 * bấm một khách trong gợi ý), từ khoá ở ?q=. Mỗi vé: dòng "phơi — giờ · ngày" (bấm → mở phơi, nháy viền ghế của vé) + ĐÚNG thẻ ghế của sơ đồ
 * ghế (SeatCard) kèm mã nhân viên đặt / bán. Bấm thân thẻ = mở phơi; nút chân = mở panel vé (CHỈNH SỬA vé đang đặt / THÔNG TIN vé đã bán).
 * Không có vé nhưng có khách Rước liền khớp → chuyển sang Trung chuyển đã lọc sẵn (openCustomerHistory → goToPickupFromSearch của bản cũ).
 * Nằm cùng slice pages/booking để dùng lại thẻ ghế (FSD: trang không import trang khác).
 */
export function CustomerSearchPage() {
  const [params] = useSearchParams();
  const q = (params.get(KEYWORD_PARAM) ?? '').trim();
  const navigate = useNavigate();
  const session = useSession();
  const canTransship = canAccessPath(session, ROUTES.bookingTransship);

  const listQ = useQuery(ticketQueries.customerSearch(q));
  // Backend trả mỗi NHÓM vé một dòng (C21) → một thẻ "A1, A2, A3", hiển thị thẳng.
  const rows = listQ.status === 'success' ? listQ.data : null;
  // Chỉ tra khách Rước liền khi không có vé nào khớp (hiếm) — không tải danh sách trung chuyển cho mọi lần tìm.
  const pickupQ = useQuery(transshipQueries.searchRows(canTransship && !!q && rows?.length === 0));
  const waiting =
    rows?.length === 0 && pickupQ.status === 'success'
      ? filterRows(pickupQ.data, 'all', { ...EMPTY_FILTERS, search: q }, '').filter((r) => r.pickupRequestId != null && r.ticketId == null)
      : [];

  // Chuyển trang = điều hướng → làm trong effect.
  useEffect(() => {
    if (waiting.length) {
      showToast(`Không có vé — chuyển sang khách Rước liền khớp "${q}".`);
      navigate(`${ROUTES.bookingTransship}?${KEYWORD_PARAM}=${encodeURIComponent(q)}`, { replace: true });
    }
  }, [waiting.length, q, navigate]);

  const openTrip = (r: HistoryRow, extra: string) => navigate(`${ROUTES.booking}?trip=${r.tripId}&date=${r.departDate}${extra}`);
  // Khách đầu danh sách (thao tác gần nhất) làm tiêu đề — như chName / chPhone của bản cũ.
  const head = rows?.[0];
  const pickupPending = rows?.length === 0 && canTransship && pickupQ.status === 'loading';

  return (
    <section className={cx(s.seatVars, c.page)} aria-label="Tìm kiếm vé khách hàng">
      <header className={c.header}>
        <div className={c.titleBlock}>
          <h3 className={c.title}>Tìm kiếm vé khách hàng</h3>
          <span className={c.subtitle}>
            {head ? (
              <>
                <b>{head.customerName || 'Khách hàng'}</b>
                {head.phone && <span className={c.phone}> · {head.phone}</span>}
                <span>
                  {' '}
                  · {rows?.length} kết quả khớp "{q}"
                </span>
              </>
            ) : q ? (
              <>Từ khoá: "{q}"</>
            ) : (
              'Nhập SĐT, mã vé hoặc tên hành khách ở ô tìm kiếm phía trên.'
            )}
          </span>
        </div>
        <button type="button" className={c.closeBtn} onClick={() => navigate(ROUTES.booking)}>
          {CLOSE}
          Đóng
        </button>
      </header>

      {!q ? null : listQ.status === 'error' ? (
        <div className={c.empty}>
          {listQ.message}
          <button type="button" className={c.retry} onClick={listQ.reload}>
            Thử lại
          </button>
        </div>
      ) : rows == null || pickupPending ? (
        <div className={c.empty}>Đang tìm...</div>
      ) : !rows.length ? (
        <div className={c.empty}>
          <span className={c.emptyIcon}>{SEARCH}</span>
          <b>Không tìm thấy vé phù hợp</b>
          <span>Không có vé đang đặt / đã bán khớp "{q}".</span>
        </div>
      ) : (
        <div className={c.grid}>
          {rows.map((r) => {
            const card = toCard(r);
            return (
              <article key={r.ticketId} className={c.item}>
                <button
                  type="button"
                  className={c.tripHead}
                  title={`${r.tripName || r.routeLabel} — Biển số: ${r.plate || '—'} • Loại xe: ${r.vehicleTypeName || '—'} • Tài xế: ${r.driverName || '—'}`}
                  onClick={() => openTrip(r, `&focus=${r.ticketId}`)}
                >
                  <span className={c.tripTop}>
                    <span className={c.tripTime}>{r.departTime}</span>
                    <span className={c.tripDate}>{formatDate(r.departDate)}</span>
                  </span>
                  <span className={c.tripName}>{r.tripName || r.routeLabel || '—'}</span>
                </button>
                <SeatCard
                  seat={card.seat}
                  ticket={card.ticket}
                  view={card.view}
                  narrow={false}
                  picked={false}
                  groupSeats={null}
                  canCancel={false}
                  staff={{ booked: bookedByLabel(r).text, sold: soldByLabel(r).text }}
                  onClick={() => openTrip(r, `&focus=${r.ticketId}`)}
                  onFoot={() => openTrip(r, `&ticket=${r.ticketId}`)}
                  onCancel={() => undefined}
                />
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
