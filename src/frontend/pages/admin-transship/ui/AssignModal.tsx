import { useEffect, useState } from 'react';
import { usePermission } from '@/entities/session';
import {
  doublePrice,
  fareOf,
  hasDoubleSeat,
  seatCompare,
  seatFreeFor,
  seatQrText,
  seatsOn,
  segmentFor,
  segmentOf,
  shortStop,
  ticketApi,
  pickableTrips,
  ticketNosText,
  ticketQueries,
  TripPickList,
} from '@/entities/ticket';
import type { BookingTrip, PayMethod, TripSeat } from '@/entities/ticket';
import { guestsOfSeats, todayStr, transshipApi, validateAssign } from '@/entities/transship';
import type { TransshipRow } from '@/entities/transship';
import { useAction, useQuery } from '@/shared/api';
import { formatMoney, useNow } from '@/shared/lib';
import { ak, cx, showToast, DateInput, ThousandField, panelStyles as p } from '@/shared/ui';
import { CHECK, CLOSE } from '@/shared/ui/icons';
import { printTickets, SellPaymentModal } from '@/features/ticket-sale';
import s from './TransshipPage.module.css';

const SEAT_SVG = (
  <svg width="100%" height="100%" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M5 5C5 3.89543 5.89543 3 7 3H17C18.1046 3 19 3.89543 19 5V17C19 18.6569 17.6569 20 16 20H8C6.34315 20 5 18.6569 5 17V5Z" />
    <path d="M2 8C2 7.44772 2.44772 7 3 7H5V15H3C2.44772 15 2 14.5523 2 14V8Z" />
    <path d="M19 7H21C21.5523 7 22 7.44772 22 8V14C22 14.5523 21.5523 15 21 15H19V7Z" />
  </svg>
);

/**
 * Chỉ định xe rước (#atsAssignOverlay của bản cũ): danh sách phơi bên trái, sơ đồ ghế + giá bên phải. Dùng lại danh sách phơi / sơ đồ ghế
 * của màn Đặt vé (entities/ticket). Khác bản cũ theo ERD_Trungchuyen: giá tra theo trạm KHÁCH (B5), 0đ cần lý do (B4), số khách = số ghế
 * (TC-15), gửi expect_ticket_id để chặn hai người cùng chỉ định (TC-14). CHỈ dùng cho khách Rước liền (chỉ định / đổi chỉ định = bán vé qua
 * fn_assign_pickup); vé Trung chuyển thường không chỉ định ở đây — đổi phơi / ghế làm ở màn Đặt vé (Chuyển ghế).
 * Danh sách phơi mặc định CHỈ gồm phơi phù hợp với trạm đi / trạm đến của khách (tripServes — kể cả phơi có trạm của khách ở giữa lộ trình);
 * tick "Hiện tất cả phơi" để chọn tay phơi khác (vẫn có cảnh báo "Phơi này không đi qua…").
 *
 * NỐI TUYẾN (BACKEND_TODO C13): khi seat-map trả dạng nối tuyến và trạm đi / đến của khách nằm trên lộ trình phơi, ghế đã có vé ở CHẶNG KHÁC
 * (không chồng chặng của khách) vẫn chọn được (màu riêng); ghế chồng chặng bị khóa. Đổi chỉ định thì vé hiện tại của khách không tính là chồng.
 * Backend cũ / không xác định được chặng → chỉ ghế không còn vé nào (như trước).
 *
 * KIỂM QUYỀN TRƯỚC (backend vẫn kiểm lại): giá 0đ cần change_price; không có change_price mà bảng giá có giá thì ô giá chỉ đọc (như form Đặt
 * vé); ĐỔI chỉ định vé đã bán khi phơi cũ hoặc phơi mới đang Re-open cần edit_after_departure (ERD_KetPhoi P1 — chỉ định lần đầu vào phơi Re-open
 * là bán thêm vé mới, sell_ticket là đủ); phơi của vé hiện tại đã khởi hành chưa Re-open / đã đóng băng thì không đổi chỉ định được.
 */
export function AssignModal({ row, onClose, onDone }: { row: TransshipRow; onClose: () => void; onDone: () => void }) {
  const action = useAction();
  const [date, setDate] = useState(row.departDate || row.pickupDay || todayStr());
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [tripId, setTripId] = useState<number | null>(row.tripId);
  const [picked, setPicked] = useState<string[]>(row.tripId != null ? row.seatCodes : []);
  const [wantDouble, setIsDouble] = useState(row.isDoubleSeat);
  const [price, setPrice] = useState<number | null>(null);
  const [zeroReason, setZeroReason] = useState('');
  const [paying, setPaying] = useState(false);

  const canChangePrice = usePermission('change_price');
  const canEditAfterDeparture = usePermission('edit_after_departure');
  const tripsQ = useQuery(ticketQueries.trips(date));
  // Phơi của vé hiện tại (đổi chỉ định) — lúc mở form trùng khóa truy vấn với danh sách phơi nên không gọi thêm API; chưa có vé thì dùng
  // lại đúng truy vấn của danh sách.
  const currentTripsQ = useQuery(ticketQueries.trips(row.tripId != null && row.departDate ? row.departDate : date));
  const currentTrip = row.tripId != null && currentTripsQ.status === 'success' ? (currentTripsQ.data.find((t) => t.id === row.tripId) ?? null) : null;
  const now = useNow();
  const { base: dayTrips, fit: fitTrips, shown: trips } = pickableTrips(
    tripsQ.status === 'success' ? tripsQ.data : [],
    { fromId: row.fromStationId, toId: row.toStationId, showAll, keyword: search },
    now,
  );

  // Chưa chọn phơi (hoặc phơi cũ không có trong ngày đang xem) → tự chọn phơi còn bán đầu tiên.
  const trip = trips.find((t) => t.id === tripId) ?? trips.find((t) => !t.sellLocked) ?? trips[0] ?? null;
  const effectiveTripId = trip?.id ?? null;
  const mapQ = useQuery(ticketQueries.seatMap(effectiveTripId));
  const map = mapQ.status === 'success' ? mapQ.data : null;

  // Chặng của khách trên lộ trình phơi (nối tuyến); null = backend chưa nối tuyến hoặc trạm của khách không nằm trên lộ trình.
  const lastSeq = map ? map.routeStops.length - 1 : 0;
  const seg = map?.segmented ? segmentFor(map.routeStops, row.fromStationId, row.toStationId) : null;
  const segText = (from: number, to: number) => `${shortStop(map?.routeStops[from]?.name ?? '')} → ${shortStop(map?.routeStops[to]?.name ?? '')}`;
  const fare = map ? fareOf(map.fares, row.fromStationId, row.toStationId) : null;
  // Cùng quy tắc với panel Đặt vé / Đặt lại vé: trạm đi / đến của khách phải thuộc danh sách trạm của phơi được chọn — không thì báo để chọn phơi khác.
  const offRoute = map
    ? [
        row.fromStationId != null && !map.fromStations.some((x) => x.id === row.fromStationId) && `trạm đi "${row.fromPlace || '—'}"`,
        row.toStationId != null && !map.toStations.some((x) => x.id === row.toStationId) && `trạm đến "${row.toPlace || '—'}"`,
      ].filter((x): x is string => !!x)
    : [];
  // Luật chung: đi ĐÚNG CHIỀU — hai trạm đều trên lộ trình mà trạm đến đứng trước trạm đi thì phơi không chở được khách này.
  const reversed =
    !!map &&
    !offRoute.length &&
    row.fromStationId != null &&
    row.toStationId != null &&
    map.routeStops.length >= 2 &&
    !segmentFor(map.routeStops, row.fromStationId, row.toStationId);
  // Ghế đôi chỉ khi bảng giá của loại xe + cặp trạm CÓ giá ghế đôi; không có thì không cho tick và dùng giá đơn (không tự nhân đôi).
  const canDouble = hasDoubleSeat(fare);
  const isDouble = wantDouble && canDouble;
  const firstPickedSeat = map?.seats.find((x) => x.seatCode === picked[0]);
  // Giá điền sẵn: bảng giá theo trạm KHÁCH (B5); thiếu giá thì lấy giá cũ của vé / giá niêm yết của ghế, để nhân viên sửa.
  const listed = fare ? (isDouble ? doublePrice(fare) : fare.price) : row.unitPrice || firstPickedSeat?.price || 0;
  // Như form Đặt vé: không có change_price mà bảng giá có giá thì ô giá chỉ đọc; cặp trạm chưa có giá vẫn nhập tay.
  const priceLocked = !canChangePrice && fare != null;
  const unitPrice = priceLocked ? listed : (price ?? listed);
  const total = unitPrice * picked.length;

  const selectTrip = (t: BookingTrip) => {
    setTripId(t.id);
    setPicked(t.id === row.tripId ? row.seatCodes : []);
    setPrice(null);
  };
  const toggleSeat = (code: string) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));
  const changeDate = (v: string) => {
    setDate(v);
    setTripId(null);
    setPicked([]);
    setPrice(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !paying && !action.pending && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [paying, action.pending, onClose]);

  const reassignSold = row.ticketId != null && row.ticketStatus === 'sold';
  const check = () =>
    validateAssign({
      tripId: effectiveTripId,
      tripLocked: !!trip?.sellLocked,
      currentTripLocked: row.ticketId != null && !!currentTrip?.sellLocked,
      needsEditAfterDeparture: reassignSold && (trip?.status === 'reopened' || currentTrip?.status === 'reopened'),
      canEditAfterDeparture,
      canChangePrice,
      seatCount: picked.length,
      isDoubleSeat: isDouble,
      guestCount: row.guestCount,
      unitPrice,
      zeroPriceReason: zeroReason,
    });
  const firstError = (e: ReturnType<typeof check>) => e.trip ?? e.seats ?? e.unitPrice ?? e.zeroPriceReason;
  // Báo TRƯỚC khi bấm Bán vé: phơi khóa / thiếu quyền Re-open, giá 0đ thiếu change_price (lỗi ghế / lý do 0đ chỉ báo lúc bấm).
  const early = check();
  const preIssue = effectiveTripId == null ? undefined : (early.trip ?? (unitPrice === 0 && !canChangePrice ? early.unitPrice : undefined));

  const order = new Map((map?.seats ?? []).map((x) => [x.seatCode, x.sortOrder]));
  const bySeatOrder = (a: string, b: string) => (order.get(a) ?? 0) - (order.get(b) ?? 0) || seatCompare(a, b);

  const submit = async () => {
    const found = check();
    const msg = firstError(found);
    if (msg) return action.setError(msg);
    action.setError(null);
    setPaying(true);
  };

  const confirmSale = async (method: PayMethod) => {
    if (row.pickupRequestId == null || effectiveTripId == null) return;
    const res = await transshipApi.assignPickup(row.pickupRequestId, {
      tripId: effectiveTripId,
      seatCodes: [...picked].sort(bySeatOrder),
      unitPrice,
      isDoubleSeat: isDouble,
      zeroPriceReason: zeroReason,
      paymentMethod: method,
      expectTicketId: row.ticketId,
    });
    showToast(
      `Đã bán ${ticketNosText(res)} cho ${row.customerName || 'khách'} — ${picked.length} ghế (${[...picked].sort(bySeatOrder).join(', ')}) · Tổng: ${formatMoney(total)}`,
    );
    // In vé vừa bán (đọc lại sơ đồ để có đủ thông tin vé): MỖI GHẾ MỘT VÉ (C20) nên in tất cả vé vừa tạo, không chỉ vé đầu. Backend cũ không trả
    // tickets[] thì chỉ có vé đầu. Lỗi in không làm hỏng việc đã bán.
    try {
      const fresh = await ticketApi.getSeatMap(effectiveTripId);
      const ids = new Set(res.tickets.length ? res.tickets.map((x) => x.ticketId) : [res.ticketId]);
      const pages = fresh.tickets
        .filter((x) => ids.has(x.id))
        .flatMap((t) => t.seatCodes.map((seatCode) => ({ seatCode, ticket: t, qrText: seatQrText(fresh.seats, seatCode, t.id) })));
      if (pages.length) printTickets(fresh.trip, pages, method);
    } catch {
      /* bỏ qua: vé đã bán, in lại từ màn Đặt vé */
    }
    onDone();
  };

  const seatCell = (seat: TripSeat) => {
    if (seat.isHidden) return <div key={seat.seatCode} className={cx(s.seat, s.seatHidden)} aria-hidden="true" />;
    // Vé khác trên ghế (bỏ vé hiện tại của khách khi đổi chỉ định).
    const others = seat.tickets.filter((t) => t.ticketId !== row.ticketId);
    const blocked = !seatFreeFor(seat, seg, lastSeq, row.ticketId);
    const shared = !blocked && others.length > 0; // nối tuyến: có vé ở chặng khác, chặng của khách còn trống
    const occupied = map?.segmented
      ? others
          .map((t) => segmentOf(t, lastSeq))
          .map((g) => segText(g.from, g.to))
          .join(', ')
      : '';
    const on = picked.includes(seat.seatCode);
    const note = blocked
      ? ` đã có khách${occupied ? ` (${occupied})` : ''}`
      : shared && seg
        ? ` nối tuyến — đã có vé ${occupied}, còn trống ${segText(seg.from, seg.to)}`
        : '';
    return (
      <button
        key={seat.seatCode}
        type="button"
        className={cx(s.seat, blocked ? s.seatBlocked : on ? s.seatPicked : shared ? s.seatShared : s.seatEmpty)}
        disabled={blocked}
        aria-pressed={on}
        aria-label={`Ghế ${seat.seatCode}${note}`}
        title={note ? `Ghế ${seat.label || seat.seatCode}${note}` : undefined}
        onClick={() => toggleSeat(seat.seatCode)}
      >
        {SEAT_SVG}
        <span className={s.seatNum}>{seat.label || seat.seatCode}</span>
      </button>
    );
  };

  const down = map ? seatsOn(map.seats, 'down') : [];
  const up = map ? seatsOn(map.seats, 'up') : [];
  const grid = cx(s.seatGrid, map?.colsPerRow === 3 && s.seatGrid3);
  const guests = guestsOfSeats(picked.length, isDouble);
  const sub = `Khách: ${row.customerName || 'Khách'} · ${row.phone || '—'} · SL: ${row.guestCount} khách · ${row.fromPlace || '—'} → ${row.toPlace || '—'}`;

  return (
    <>
      <div className={p.overlay} onMouseDown={(e) => e.target === e.currentTarget && !action.pending && !paying && onClose()}>
        <div className={p.panel} style={{ width: 980, height: 650 }} role="dialog" aria-modal="true" aria-label="Chỉ định xe rước">
          <div className={p.head}>
            <div>
              <h2>{row.ticketId != null ? 'Đổi chỉ định xe rước' : 'Chỉ định xe rước'}</h2>
              <div className={p.sub}>{sub}</div>
            </div>
            <button type="button" className={p.close} aria-label="Đóng" onClick={onClose} disabled={action.pending}>
              {CLOSE}
            </button>
          </div>
          <div className={s.assignBody}>
            <div className={s.assign}>
              <div className={s.assignCol}>
                <div className={s.colTitle}>Danh sách phơi xe</div>
                <div className={s.tripFilters}>
                  <input
                    type="search"
                    aria-label="Tìm phơi"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Tìm giờ, biển số, tuyến..."
                  />
                  <DateInput className={s.dateBox} aria-label="Ngày phơi" value={date} onChange={(e) => e.target.value && changeDate(e.target.value)} />
                </div>
                <TripPickList
                  trips={trips}
                  selectedId={effectiveTripId}
                  onSelect={selectTrip}
                  loading={tripsQ.status === 'loading'}
                  error={tripsQ.status === 'error' ? tripsQ.message : undefined}
                  empty={
                    !showAll && !search.trim() && dayTrips.length
                      ? `Không có phơi nào đi từ ${row.fromPlace || '—'} đến ${row.toPlace || '—'} trong ngày này — đổi ngày hoặc tick "Hiện tất cả phơi".`
                      : 'Không tìm thấy phơi xe phù hợp'
                  }
                  fit={{
                    count: fitTrips.length,
                    total: dayTrips.length,
                    showAll,
                    onShowAll: setShowAll,
                    title: `Phơi đi qua ${row.fromPlace || '—'} → ${row.toPlace || '—'} của khách`,
                  }}
                  listClassName={s.tripList}
                />
              </div>
              <div className={s.assignCol}>
                <div className={s.seatHead}>
                  <div className={s.colTitle}>Sơ đồ ghế</div>
                  <div className={s.priceBox}>
                    <label>
                      Giá vé:
                      <ThousandField
                        className={s.priceInput}
                        wrapClassName={s.priceField}
                        suffixClassName={s.priceSuffix}
                        readOnly={priceLocked}
                        title={priceLocked ? 'Giá theo bảng giá — cần quyền đổi giá (change_price) để sửa' : undefined}
                        value={String(unitPrice)}
                        onChange={(v) => setPrice(Math.max(0, Number(v) || 0))}
                        aria-label="Giá vé 1 ghế (nghìn đồng)"
                      />
                    </label>
                    {canDouble && (
                      <label>
                        <input type="checkbox" checked={isDouble} onChange={(e) => (setIsDouble(e.target.checked), setPrice(null))} />
                        Ghế đôi
                      </label>
                    )}
                    <span>
                      Tổng tiền: <span className={s.priceTotal}>{formatMoney(total)}</span>
                    </span>
                  </div>
                </div>
                <div className={s.vanFrame}>
                  {mapQ.status === 'loading' && <div className={s.tripEmpty}>Đang tải sơ đồ ghế...</div>}
                  {mapQ.status === 'error' && <div className={s.tripEmpty}>{mapQ.message}</div>}
                  {mapQ.status === 'success' && !map && <div className={s.tripEmpty}>Chọn một phơi xe.</div>}
                  {map && !down.length && !up.length && <div className={s.tripEmpty}>Phơi này chưa tạo sơ đồ ghế.</div>}
                  {map && (down.length > 0 || up.length > 0) && (
                    <>
                      <div className={cx(s.floor, !up.length && s.floorSingle)}>
                        <div className={s.floorTitle}>TẦNG DƯỚI</div>
                        <div className={grid}>{down.map(seatCell)}</div>
                      </div>
                      {up.length > 0 && (
                        <div className={s.floor}>
                          <div className={s.floorTitle}>TẦNG TRÊN</div>
                          <div className={grid}>{up.map(seatCell)}</div>
                        </div>
                      )}
                    </>
                  )}
                </div>
                <div className={s.legend}>
                  <span className={s.legendItem}>
                    <span className={cx(s.legendDot, s.dotEmpty)} />
                    Trống
                  </span>
                  <span className={s.legendItem}>
                    <span className={cx(s.legendDot, s.dotPicked)} />
                    Đang chọn
                  </span>
                  {seg && (
                    <span className={s.legendItem}>
                      <span className={cx(s.legendDot, s.dotShared)} />
                      Nối tuyến (trống {segText(seg.from, seg.to)})
                    </span>
                  )}
                  <span className={s.legendItem}>
                    <span className={cx(s.legendDot, s.dotBlocked)} />
                    Đã có khách
                  </span>
                </div>
                {preIssue && (
                  <div className={s.assignExtra} role="status">
                    <span className={p.err}>{preIssue}</span>
                  </div>
                )}
                {reversed && (
                  <div className={s.assignExtra} role="status">
                    <span className={p.err}>
                      Phơi này đi ngược chiều với khách ({row.fromPlace || '—'} → {row.toPlace || '—'}) — chọn phơi khác.
                    </span>
                  </div>
                )}
                {offRoute.length > 0 && (
                  <div className={s.assignExtra} role="status">
                    <span className={p.err}>Phơi này không đi qua {offRoute.join(' và ')} của khách — kiểm tra lại hoặc chọn phơi khác.</span>
                  </div>
                )}
                {(unitPrice === 0 || !fare) && (
                  <div className={s.assignExtra}>
                    {unitPrice === 0 && (
                      <input
                        type="text"
                        aria-label="Lý do giá 0đ"
                        value={zeroReason}
                        onChange={(e) => setZeroReason(e.target.value)}
                        placeholder="Lý do giá vé 0đ (bắt buộc)"
                      />
                    )}
                    {!fare && <span className={ak.fieldHint}>Chưa có giá cho cặp trạm của khách — đã điền giá niêm yết của ghế, hãy kiểm tra.</span>}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className={p.foot}>
            {action.error ? (
              <div className={cx(p.alert, p.note)}>{action.error}</div>
            ) : (
              <span className={p.note}>
                {picked.length ? (
                  <>
                    Sẽ chỉ định{' '}
                    <b>
                      {picked.length} ghế ({[...picked].sort(bySeatOrder).join(', ')})
                    </b>{' '}
                    — phơi xe <b>{trip?.departTime ?? '—'}</b> · {guests}/{row.guestCount} khách
                  </>
                ) : (
                  'Chọn 1 phơi xe và ghế còn trống chặng của khách để chỉ định.'
                )}
              </span>
            )}
            <button type="button" className={p.btn} onClick={onClose} disabled={action.pending}>
              Đóng
            </button>
            <button
              type="button"
              className={cx(p.btn, p.btnSell)}
              onClick={() => void submit()}
              disabled={action.pending || !picked.length}
              aria-busy={action.pending || undefined}
            >
              {CHECK}
              Bán vé
            </button>
          </div>
        </div>
      </div>
      {paying && (
        <SellPaymentModal
          lines={[
            `Khách: ${row.customerName || '—'} · ${row.phone || '—'}`,
            `Phơi ${trip?.departTime ?? ''} · ghế ${[...picked].sort(bySeatOrder).join(', ')}`,
          ]}
          due={total}
          onClose={() => setPaying(false)}
          onConfirm={confirmSale}
        />
      )}
    </>
  );
}
