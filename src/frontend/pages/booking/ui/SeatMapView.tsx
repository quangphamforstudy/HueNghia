import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import { CancelKindBadge, groupKeyOf, isRestorable, isSegmentedSeat, isSellableSeat, seatCompare, seatsOn, seatView, shortStop, ticketMap } from '@/entities/ticket';
import type { SeatCancellation, SeatMap, Segment, Ticket, TripSeat } from '@/entities/ticket';
import { formatMoney, useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { SeatCard } from './SeatCard';
import { SeatSegments } from './SegmentSeatCard';
import s from './BookingPage.module.css';

/**
 * Zone 3 — sơ đồ ghế: TẦNG DƯỚI | TẦNG TRÊN, ghế phụ (+ ô "+"), ghế dư đang có vé, ghế hủy đặt lại được, chú thích màu.
 * Nhãn nhóm "3: A2, A3, A6" (số ghế: các ghế) gom các ghế cùng vé hoặc cùng nhóm (group_ticket_id) để nhân viên thấy khách đi chung.
 */
export function SeatMapView({
  map,
  picked,
  pickedCancellation,
  focusTicketId = null,
  canTouch,
  canCancel,
  canRestoreSold,
  onSeat,
  onFoot,
  onCancel,
  canAddSub,
  onAddSub,
  onRestore,
  segment,
}: {
  map: SeatMap;
  picked: Set<string>;
  pickedCancellation: number | null;
  /** Vé đang đánh dấu (mở từ mã ghế trang Trung chuyển): các ghế của vé nháy viền và được cuộn vào giữa màn hình. */
  focusTicketId?: number | null;
  /** Được hủy vé này không (khóa phơi + quyền theo trạng thái, B16). */
  canTouch: (t: Ticket) => boolean;
  /** Được hủy vé này không: như canTouch, vé đã bán cần thêm quyền hủy vé đã bán. */
  canCancel: (t: Ticket) => boolean;
  /** Được đặt lại ghế hủy của vé đã bán (quyền hủy vé đã bán). */
  canRestoreSold: boolean;
  onSeat: (seat: TripSeat, single: boolean) => void;
  onFoot: (seat: TripSeat) => void;
  onCancel: (seat: TripSeat) => void;
  canAddSub: boolean;
  onAddSub: () => void;
  onRestore: (c: SeatCancellation) => void;
  /**
   * NỐI TUYẾN (chỉ khi backend trả vé theo chặng — map.segmented): thao tác trên thẻ ghế nhiều chặng — mở / chuyển / hủy đúng một vé, đặt vé
   * vào chặng trống. `canBook` = được đặt vé mới (quyền + phơi chưa khóa).
   */
  segment: {
    canBook: boolean;
    onOpen: (seat: TripSeat, t: Ticket) => void;
    onCancel: (seat: TripSeat, t: Ticket) => void;
    onTransfer: (seat: TripSeat, t: Ticket) => void;
    onConnect: (seat: TripSeat, seg: Segment) => void;
    /** Đang chuyển vé: cho chọn chặng trống của ghế đã có vé làm đích (xem SeatSegments); null = không đang chuyển. */
    move: { fits: (seat: TripSeat, free: Segment) => boolean; picked: (seat: TripSeat) => boolean; onPick: (seat: TripSeat) => void } | null;
  };
}) {
  // Tính SẴN theo sơ đồ (chỉ tính lại khi sơ đồ đổi): vé theo id, nhóm ghế, ghế từng tầng. Chọn ghế / đánh dấu chỉ đổi
  // picked / focused của vài thẻ — SeatCard (memo) bỏ qua mọi thẻ còn lại vì props của chúng giữ nguyên.
  const layout = useMemo(() => {
    const byId = ticketMap(map.tickets);
    // Nhãn nhóm: mọi ghế của các vé cùng khoá nhóm (đã sắp); vé 1 ghế đứng riêng → không có nhãn.
    const codesByGroup = new Map<number, string[]>();
    map.tickets.forEach((t) => {
      const codes = codesByGroup.get(groupKeyOf(t));
      if (codes) codes.push(...t.seatCodes);
      else codesByGroup.set(groupKeyOf(t), [...t.seatCodes]);
    });
    const groups = new Map<number, string[]>();
    codesByGroup.forEach((codes, key) => codes.length > 1 && groups.set(key, codes.sort(seatCompare)));
    return {
      byId,
      groups,
      down: seatsOn(map.seats, 'down'),
      up: seatsOn(map.seats, 'up'),
      sub: seatsOn(map.seats, 'sub'),
      extra: seatsOn(map.seats, 'extra').filter(isSellableSeat),
      restorable: map.cancellations.filter((c) => isRestorable(c, canRestoreSold)),
    };
  }, [map, canRestoreSold]);
  const { byId, groups, down, up, sub, extra, restorable } = layout;
  // Đánh dấu cả nhóm vé: mọi vé cùng khoá nhóm với vé được mở (vé đứng riêng thì chỉ chính nó).
  const focusTicket = focusTicketId == null ? undefined : byId.get(focusTicketId);
  const focusKey = focusTicket ? groupKeyOf(focusTicket) : null;
  // Ghế trống người KHÁC đang chọn → tên người chọn (nhãn "<tên> đang chọn" trên thẻ). Lượt giữ hết hạn (5 phút) không có sự kiện báo về → tự bỏ khi
  // `expiresAt` đã qua (useNow 30 giây), không đợi tải lại sơ đồ.
  const now = useNow(30_000);
  const heldBy = useMemo(
    () => new Map(map.holds.filter((h) => !h.mine && (h.expiresAt == null || h.expiresAt > now)).map((h) => [h.seatCode, h.byName || 'Người khác'])),
    [map.holds, now],
  );
  // Callback của màn cha đổi ở mỗi lần render (đọc lượt chọn hiện tại) → giữ bản MỚI nhất trong ref, đưa xuống thẻ ghế hàm cố định.
  // Cập nhật sau mỗi lần vẽ (useLayoutEffect chạy xong trước khi người dùng kịp bấm) — không ghi ref trong lúc render.
  const handlers = useRef({ onSeat, onFoot, onCancel });
  useLayoutEffect(() => {
    handlers.current = { onSeat, onFoot, onCancel };
  });
  const onCardClick = useCallback((seat: TripSeat, single: boolean) => handlers.current.onSeat(seat, single), []);
  const onCardFoot = useCallback((seat: TripSeat) => handlers.current.onFoot(seat), []);
  const onCardCancel = useCallback((seat: TripSeat) => handlers.current.onCancel(seat), []);
  const rootRef = useRef<HTMLElement>(null);
  // Mọi thẻ ghế cao bằng thẻ cao nhất: trả --seat-h về mặc định, đo chiều cao tự nhiên của từng thẻ rồi đặt lại = max.
  // Đo lại khi dữ liệu sơ đồ đổi và khi đổi cỡ cửa sổ (chữ xuống dòng khác đi).
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const fit = () => {
      root.style.removeProperty('--seat-h');
      const cards = root.querySelectorAll<HTMLElement>('[data-seat-card]');
      let max = 0;
      cards.forEach((c) => (max = Math.max(max, c.offsetHeight)));
      if (max) root.style.setProperty('--seat-h', `${max}px`);
    };
    fit();
    // Font web tải xong muộn làm chữ đổi bề rộng → đo lại một lần.
    let alive = true;
    void document.fonts?.ready.then(() => alive && fit());
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    window.addEventListener('resize', onResize);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [map]);
  useEffect(() => {
    if (focusTicketId == null) return;
    rootRef.current?.querySelector('[data-focus="true"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusTicketId]);
  const narrow = map.colsPerRow === 3;
  const stops = map.routeStops ?? [];
  const lastSeq = stops.length - 1;
  const card = (seat: TripSeat) => {
    const t = seat.ticketId == null ? undefined : byId.get(seat.ticketId);
    const view = (
      <SeatCard
        key={seat.seatCode}
        seat={seat}
        ticket={t}
        view={seatView(seat, byId)}
        narrow={narrow || seat.floorType === 'sub' || seat.floorType === 'extra'}
        picked={picked.has(seat.seatCode)}
        heldBy={t ? null : (heldBy.get(seat.seatCode) ?? null)}
        focused={t != null && focusKey != null && groupKeyOf(t) === focusKey}
        groupSeats={t ? (groups.get(groupKeyOf(t)) ?? null) : null}
        canCancel={!!t && canCancel(t)}
        onClick={onCardClick}
        onFoot={onCardFoot}
        onCancel={onCardCancel}
      />
    );
    // Ghế nối tuyến (có vé nhưng còn chặng trống, hoặc nhiều vé) — chỉ khi backend đã trả vé theo chặng: thẻ thường (vé đầu)
    // + khối "Nối tuyến" nằm NGOÀI, ngay dưới thẻ (cùng bề ngang) — thẻ ghế giữ đúng kích thước như mọi ghế khác.
    if (!(map.segmented && lastSeq > 0 && !seat.isHidden && isSegmentedSeat(seat, lastSeq))) return view;
    return (
      <div key={seat.seatCode} className={s.seatStack}>
        {view}
        <SeatSegments
          seat={seat}
          stops={stops}
          byId={byId}
          canBook={segment.canBook}
          canTouch={canTouch}
          canCancel={canCancel}
          onOpen={segment.onOpen}
          onCancel={segment.onCancel}
          onTransfer={segment.onTransfer}
          onConnect={segment.onConnect}
          move={segment.move}
        />
      </div>
    );
  };
  const cols = { '--cols': map.colsPerRow } as CSSProperties;
  const subCols = { '--cols': narrow ? 6 : 4 } as CSSProperties;

  return (
    <section ref={rootRef} className={cx(s.zone3, narrow && s.narrow)}>
      <div className={s.floorRow}>
        <div className={s.floorCol}>
          <div className={s.floorTitle}>TẦNG DƯỚI</div>
          <div className={s.seatGrid} style={cols}>
            {down.map(card)}
          </div>
        </div>
        {up.length > 0 && (
          <div className={s.floorCol}>
            <div className={s.floorTitle}>TẦNG TRÊN</div>
            <div className={s.seatGrid} style={cols}>
              {up.map(card)}
            </div>
          </div>
        )}
      </div>

      {(sub.length > 0 || canAddSub) && (
        <div className={s.section}>
          <div className={s.floorTitle}>GHẾ PHỤ</div>
          <div className={s.subGrid} style={subCols}>
            {sub.map(card)}
            {canAddSub && (
              <button type="button" className={s.addTile} title="Thêm ghế phụ (chỉ bán thẳng, không giữ chỗ)" onClick={onAddSub}>
                +
              </button>
            )}
          </div>
        </div>
      )}

      {extra.length > 0 && (
        <div className={s.section}>
          <div className={s.floorTitle}>DANH SÁCH GHẾ DƯ</div>
          <div className={s.subGrid} style={subCols}>
            {extra.map(card)}
          </div>
        </div>
      )}

      {restorable.length > 0 && (
        <div className={s.section}>
          <div className={s.floorTitle}>DANH SÁCH GHẾ HỦY (đặt lại được)</div>
          <div className={s.subGrid} style={subCols}>
            {restorable.map((c) => (
              // Cùng bố cục thẻ ghế lúc còn khách (cancelledSeatCard của bản cũ), nền đỏ nhạt + chân "GHẾ ĐÃ HỦY" / rê chuột "CHUYỂN GHẾ".
              <button
                key={c.id}
                type="button"
                data-seat-card=""
                className={cx(s.seatCard, s.v_cancelled, c.prevStatus === 'sold' && s.v_cancelledSold, pickedCancellation === c.id && s.seatPicked)}
                title={`Lý do hủy: ${c.reason} — bấm để đặt lại vé vào một ghế trống (vé mới, mã mới)`}
                onClick={() => onRestore(c)}
              >
                <span className={s.seatTop}>
                  <span className={s.seatCode}>{c.seatCode}</span>
                  <span className={s.priceTag}>{c.unitPrice ? formatMoney(c.unitPrice) : '—'}</span>
                </span>
                <CancelKindBadge status={c.prevStatus} className={s.cancelKind} />
                <span className={s.seatLine}>
                  Đi: <span className={s.stop}>{shortStop(c.firstStop)}</span>
                </span>
                <span className={s.seatLine}>
                  Đến: <span className={s.stop}>{shortStop(c.lastStop)}</span>
                </span>
                <span className={s.seatLine}>KH: {c.customerName || '—'}</span>
                <span className={s.seatLine}>SĐT: {c.phone || '—'}</span>
                <span className={s.seatNote} title={c.note || undefined}>
                  GC: {c.note || '—'}
                </span>
                <span className={s.footBtn}>
                  <span className={s.footNormal}>GHẾ ĐÃ HỦY</span>
                  <span className={s.footHover}>CHUYỂN GHẾ</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className={s.legend}>
        <span className={s.legendItem} title="Ghế trống — sẵn sàng để đặt.">
          <span className={cx(s.legendDot, s.v_empty)} />
          Trắng — Ghế trống
        </span>
        <span className={s.legendItem} title="Đã đặt — giữ chỗ, chưa thu đủ.">
          <span className={cx(s.legendDot, s.v_hold)} />
          Vàng — Đã đặt
        </span>
        <span className={s.legendItem} title="Đã bán — đã thu đủ, xuất vé.">
          <span className={cx(s.legendDot, s.v_sold)} />
          Đỏ — Đã bán
        </span>
        <span className={s.legendItem} title="Vé khách đặt qua website — cả đã thanh toán lẫn đang chờ thanh toán (rê chuột vào ghế xem hạn giữ chỗ).">
          <span className={cx(s.legendDot, s.legendOnline)} />
          Xanh dương nhạt — Vé online
        </span>
        <span className={s.legendItem} title="Vé đặt hoặc bán qua đại lý (đã tick ô Đại lý).">
          <span className={cx(s.legendDot, s.legendAgent)} />
          Tím — Vé đại lý
        </span>
        <span className={s.legendItem} title="Vé giá 0đ (có lý do).">
          <span className={cx(s.legendDot, s.v_free)} />
          Xám — Ghế free
        </span>
        <span className={s.legendItem} title="Đã lên xe — lơ xe đã quét QR xác nhận.">
          <span className={cx(s.legendDot, s.v_boarded)} />
          Xanh lá — Đã lên xe
        </span>
        <span className={s.legendItem} title="Ghế đang chọn để chuyển / bán / hủy / đặt nhóm (giữ Ctrl khi bấm để chọn riêng 1 ghế trong nhóm).">
          <span className={cx(s.legendDot, s.legendPicked)} />
          Xanh dương — Ghế đang chọn
        </span>
        {map.segmented && (
          <span className={s.legendItem} title="Một ghế bán cho nhiều vé theo chặng không chồng nhau — bấm '+ Nối tuyến' ở chặng trống để đặt thêm.">
            <span className={cx(s.legendDot, s.segLegend)} />
            Nối tuyến — Ghế nhiều chặng
          </span>
        )}
        <span className={s.legendItem} title="Nhân viên khác đang chọn ghế này (giữ tạm tối đa 5 phút) — không chọn được cho tới khi họ bỏ chọn.">
          <span className={cx(s.legendDot, s.seatHeld)} />
          Cam nét đứt — Người khác đang chọn
        </span>
      </div>
    </section>
  );
}
