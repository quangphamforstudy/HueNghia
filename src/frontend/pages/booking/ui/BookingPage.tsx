import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePermission } from '@/entities/session';
import {
  groupKeyOf,
  combineTickets,
  boardableItems,
  groupMates,
  holdGroupMates,
  isOnlinePending,
  paxMergeKey,
  NO_ADV_FILTER,
  NO_TRIP_LIST_VIEW,
  planCancel,
  seatCompare,
  seatFreeFor,
  segmentFor,
  segmentWithin,
  seatHasTicket,
  seatLabel,
  seatQrText,
  shuttleWarnings,
  seatHeldByOther,
  visibleTrips,
  ticketApi,
  ticketMap,
  ticketQueries,
  transferScope,
} from '@/entities/ticket';
import type { BookingTrip, PayMethod, SeatCancellation, SeatMap, Segment, Ticket, TripAdvFilter, TripListView, TripSeat } from '@/entities/ticket';
import { networkQueries } from '@/entities/network';
import { dataOr, describeError, useQuery, useServerEventsHealthy, UserFacingError } from '@/shared/api';
import { formatMoney, isNumberOrNull, isString, toLocalDateStr, useNow, usePersistedState } from '@/shared/lib';
import { ConfirmModal, cx, showToast } from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { printSoldTickets, printTickets, SellPaymentModal } from '@/features/ticket-sale';
import type { BookingPerms } from '@/features/ticket-sale';
import { useSeatHold } from '../model/useSeatHold';
import { BookingPanel } from './BookingPanel';
import { CHECK, CHEVRON_LEFT, CLOSE, GRID, GROUP_ADD, PLUS, PRINT, SWAP } from '@/shared/ui/icons';
import { CancelModal, ReprintModal, TransferModal } from './Modals';
import { SeatMapView } from './SeatMapView';
import { CancelledTable, PassengerTable, ReprintTable, RoadsideTable } from './Tables';
import { TransshipTables, transshipRows } from './TransshipTables';
import { TripHeader } from './TripHeader';
import { TripList } from './TripList';
import s from './BookingPage.module.css';

/** Tải lại ngầm danh sách phơi + sơ đồ ghế: SSE khỏe thì thưa (chỉ dự phòng), SSE hỏng / im lặng thì dày để các máy vẫn đồng bộ trong tối đa 3 giây. */
const BACKUP_REFRESH_MS = 30_000;
const FALLBACK_REFRESH_MS = 3_000;
const TAB_KEYS = ['seatmap', 'passengers', 'transship', 'roadside', 'cancelled', 'reprints'] as const;
type Tab = (typeof TAB_KEYS)[number];
const isTab = (v: unknown): v is Tab => (TAB_KEYS as readonly unknown[]).includes(v);

/**
 * Lượt chọn ghế trên sơ đồ (multiSelectMode / selectionMode của bản cũ):
 *  - transfer: bấm ghế có vé → chọn ghế nguồn (cùng phơi), rồi chọn ghế trống làm đích (được sang phơi khác ở Zone 1).
 *    Ghế thuộc vé nhiều ghế / nhóm vé (group_ticket_id): bấm 1 ghế là chọn (hoặc bỏ chọn) CẢ nhóm; giữ Ctrl / Cmd khi bấm để chọn riêng 1 ghế.
 *    Thanh nổi: Bán vé (nguồn toàn hold) / In lại vé (toàn sold) / Hủy vé / Chuyển ghế / Đặt thêm cho nhóm.
 *  - group: bấm ghế trống → chọn thêm ghế trống → "Đặt vé nhóm" (1 vé nhiều ghế).
 *  - restore: chọn 1 dòng ghế hủy (vé đặt; vé đã bán cần quyền hủy vé đã bán) → chọn 1 ghế trống (phơi bất kỳ) → "Đặt lại vé".
 */
type Selection =
  // ticketId: nối tuyến — chuyển ĐÚNG vé này khỏi ghế nguồn có nhiều vé theo chặng (null = vé của ghế như trước).
  // dstShared: các ghế đích (thuộc dstCodes) là ghế ĐÃ CÓ VÉ, vé chuyển ghép vào chặng còn trống của nó (nối tuyến) — kèm mã vé nguồn đã ghép với ghế đó.
  | { mode: 'transfer'; srcMap: SeatMap; srcCodes: string[]; dstTripId: number; dstCodes: string[]; ticketId?: number | null; dstShared?: Array<{ code: string; ticketId: number }> }
  | { mode: 'group'; tripId: number; codes: string[] }
  | { mode: 'restore'; srcMap: SeatMap; cancellation: SeatCancellation; dstTripId: number; dstCodes: string[] };

const narrowScreen = () => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 1024px)').matches;
const toggle = (list: string[], code: string) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code]);
/** Bấm `code` (thuộc nhóm `codes`): đang chọn thì bỏ cả nhóm, chưa chọn thì thêm cả nhóm. */
const toggleAll = (list: string[], codes: string[], code: string) =>
  list.includes(code) ? list.filter((c) => !codes.includes(c)) : [...list, ...codes.filter((c) => !list.includes(c))];
const seatsOfTicket = (map: SeatMap, t: Ticket) => map.seats.filter((x) => seatHasTicket(x, t.id));
/** Ghế trống đang được NGƯỜI KHÁC chọn (seat_holds còn hạn) — không cho chọn / đặt trùng. */
const heldByOther = (map: SeatMap, code: string) => seatHeldByOther(map, code);

/**
 * Vận hành vé > Đặt vé, trang "Quản lý vé" (/dat-ve, trong khung toàn màn hình widgets/booking-layout như ticketstaff.html bản cũ) —
 * màn đặt / bán vé của nhân viên phòng vé, port từ tab "Quản lý vé" của ticketstaff.html (source cũ), dữ liệu theo Plan/ERD_DatVe giai đoạn 1.
 * Mở thẳng một phơi / vé bằng /dat-ve?trip=&date=[&ticket=] (ô tìm khách, trang Lịch sử, nút "Bán vé" trên thẻ phơi) hoặc
 * [&focus=] (mã ghế ở trang Trung chuyển): cuộn tới các ghế của vé và nháy viền đánh dấu, KHÔNG mở panel.
 */
export function BookingPage() {
  const canSell = usePermission('sell_ticket');
  const canBook = usePermission('book_ticket') || canSell;
  const changePrice = usePermission('change_price');
  const canCancelSold = usePermission('cancel_sold_ticket');
  const canPrintTransship = usePermission('print_transship_ticket');
  const perms: BookingPerms = { canBook, canSell, changePrice };
  const [params, setParams] = useSearchParams();

  // Ngày / phơi / tab đang xem giữ lại khi tải lại trang (F5); phơi không còn trong danh sách của ngày thì tự chọn phơi đầu (xem bên dưới).
  const [date, setDate] = usePersistedState('date', () => toLocalDateStr(Date.now()), isString);
  const [tripId, setTripId] = usePersistedState<number | null>('trip', null, isNumberOrNull);
  const [tab, setTab] = usePersistedState<Tab>('tab', 'seatmap', isTab);
  // Màn hẹp (≤ 1024px) Zone 1 là ngăn trượt đè lên sơ đồ ghế → mặc định thu lại, chọn phơi xong tự thu.
  const [zone1Hidden, setZone1Hidden] = useState(narrowScreen);
  const [sel, setSel] = useState<Selection | null>(null);
  const [panel, setPanel] = useState<{ seats: TripSeat[]; ticket: Ticket | null; segment?: Segment; scope?: 'all' | 'one' } | null>(null);
  const [cancelCodes, setCancelCodes] = useState<string[] | null>(null);
  // Nối tuyến: hủy ĐÚNG vé này trên ghế có nhiều vé theo chặng (null = vé của ghế như trước).
  const [cancelTicket, setCancelTicket] = useState<number | null>(null);
  // Ghế của vé ĐÃ BÁN đang chờ nhập lý do in lại (null = hộp đóng).
  const [reprintCodes, setReprintCodes] = useState<string[] | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [sellBar, setSellBar] = useState<Ticket[] | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [pendingOpen, setPendingOpen] = useState<number | null>(null);
  const [pendingFocus, setPendingFocus] = useState<number | null>(null);
  /** Vé đang được đánh dấu (nháy viền) sau khi mở từ ?focus= — tự tắt sau vài giây hoặc khi bấm ghế. */
  const [focusId, setFocusId] = useState<number | null>(null);
  const [adv, setAdv] = useState<TripAdvFilter>(NO_ADV_FILTER);
  // Hướng / tuyến / khung giờ của Zone 1 (state ở trang để việc chọn phơi bám đúng danh sách ĐANG HIỆN, kể cả sau khi lọc).
  const [view, setView] = useState<TripListView>(NO_TRIP_LIST_VIEW);

  // Khoá theo ngày + bộ lọc nên dữ liệu luôn đúng ngày đang chọn (đổi ngày → dữ liệu của ngày đó, hoặc "đang tải" nếu chưa từng xem).
  // Hai ô điểm trung chuyển của Bộ lọc nâng cao lọc ở máy chủ (cần dữ liệu vé); trạm đi / đến lọc ngay trong TripList.
  // Realtime: luồng SSE chung của app (useServerEvents, mở ở RequireAuth) tải lại danh sách phơi + sơ đồ ghế khi máy khác đổi. Tải lại ngầm mỗi
  // Tải lại ngầm khi tab đang hiện: 30 giây khi luồng SSE khỏe (chỉ dự phòng), 3 giây khi SSE hỏng / im lặng quá lâu (proxy, tunnel đệm hoặc chặn
  // luồng) — máy khác thấy thay đổi trong tối đa 3 giây mà không tốn tải khi SSE chạy bình thường. Cùng khi quay lại tab.
  const refreshMs = useServerEventsHealthy() ? BACKUP_REFRESH_MS : FALLBACK_REFRESH_MS;
  const tripsQ = useQuery({ ...ticketQueries.trips(date, adv), refetchOnFocus: true, refetchInterval: refreshMs });
  const filtersQ = useQuery(ticketQueries.historyFilters()); // hướng / tuyến của Admin cho bộ lọc Zone 1
  const mapQ = useQuery({ ...ticketQueries.seatMap(tripId), refetchInterval: refreshMs });
  const agentsQ = useQuery(ticketQueries.agents());
  const settingsQ = useQuery(ticketQueries.settings());
  const stopsQ = useQuery(ticketQueries.stopOptions());
  // Nạp sẵn danh sách trạm vào bộ đệm: In lại vé (printTickets) đọc số tổng đài của trạm đi / đến từ đây, không chờ tải lúc in.
  useQuery(networkQueries.stations());
  const trips = dataOr(tripsQ, [] as BookingTrip[]);
  const map = mapQ.status === 'success' ? mapQ.data : null;
  const settings = dataOr(settingsQ, { requirePhone: true, requireName: false });
  const byId = useMemo(() => (map ? ticketMap(map.tickets) : new Map<number, Ticket>()), [map]);

  // Phơi ĐANG HIỆN ở Zone 1 = đã lọc (hướng / tuyến / giờ / trạm đi, đến) và sắp xếp: phơi còn bán sớm nhất đứng đầu; đã khởi hành / đã hủy / quá giờ
  // 2 tiếng xếp cuối. Tính ở trang để Zone 1 và Zone 2, 3 cùng một nguồn.
  const now = useNow();
  const shown = useMemo(() => visibleTrips(trips, view, adv, now), [trips, view, adv, now]);

  // Tải xong danh sách phơi mà phơi đang chọn KHÔNG còn trong danh sách đang hiện (đổi ngày, hoặc bộ lọc loại nó) → chọn phơi ĐẦU danh sách đang hiện;
  // không còn phơi nào → bỏ chọn (Zone 2, 3 trống, không giữ phơi đã mở trước đó). Làm ngay lúc render (không cần effect + một lượt vẽ với phơi cũ).
  // Chờ bản MỚI (hết fetching): bản đệm cũ có thể chưa có phơi vừa tạo mà ?trip= trỏ tới.
  if (tripsQ.status === 'success' && !tripsQ.fetching && !(tripId != null && shown.some((t) => t.id === tripId))) {
    const next = shown[0]?.id ?? null;
    if (next !== tripId) setTripId(next);
  }

  // /dat-ve?trip=&date=[&ticket=][&focus=] → mở sơ đồ ghế của phơi đó (và panel / đánh dấu vé khi sơ đồ tải xong) rồi xoá tham số.
  // Cần effect: xoá tham số là ĐIỀU HƯỚNG (đổi URL) — không làm được trong lúc render.
  useEffect(() => {
    const id = Number(params.get('trip'));
    const d = params.get('date');
    if (!id || !d) return;
    setTab(params.get('tab') === 'transship' ? 'transship' : 'seatmap');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- nhận tham số URL rồi xoá chúng (điều hướng) trong cùng một bước
    setSel(null);
    setDate(d);
    setTripId(id);
    // Mở thẳng một phơi cụ thể: bỏ bộ lọc Zone 1 để phơi đó không bị lọc mất rồi bị thay bằng phơi khác.
    setAdv(NO_ADV_FILTER);
    setView(NO_TRIP_LIST_VIEW);
    setPendingOpen(Number(params.get('ticket')) || null);
    setPendingFocus(Number(params.get('focus')) || null);
    setParams({}, { replace: true });
  }, [params, setParams, setTab, setDate, setTripId]);

  // Có ?ticket= (ô tìm kiếm / trang Lịch sử) → mở panel của vé khi sơ đồ ĐÚNG phơi đó đã tải bản MỚI (sơ đồ phơi khác / bản đệm cũ thì chờ:
  // bản cũ có thể chưa có vé vừa đặt, hoặc thông tin vé đã đổi).
  // Làm ngay lúc render khi đủ điều kiện (không cần effect).
  const mapFresh = !!map && map.trip.id === tripId && !mapQ.fetching;
  if (pendingOpen != null && map && mapFresh) {
    const t = byId.get(pendingOpen);
    setPendingOpen(null);
    if (t) setPanel({ seats: seatsOfTicket(map, t), ticket: t });
  }

  // Có ?focus= (mã ghế ở trang Trung chuyển) → đánh dấu vé khi sơ đồ ĐÚNG phơi đã tải bản mới; vé không còn trên phơi (đã hủy / chuyển) thì báo.
  // Cần effect: nhánh báo lỗi hiện toast (tác động ra ngoài component) — không làm được trong lúc render.
  useEffect(() => {
    if (pendingFocus == null || !mapFresh) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- chạy một lần khi sơ đồ về, đi cùng toast báo vé không còn trên phơi
    setPendingFocus(null);
    if (byId.has(pendingFocus)) setFocusId(pendingFocus);
    else showToast('Vé này không còn trên phơi (đã hủy hoặc đã chuyển).', 'warning');
  }, [pendingFocus, byId, mapFresh]);
  useEffect(() => {
    if (focusId == null) return;
    const timer = window.setTimeout(() => setFocusId(null), 8000);
    return () => window.clearTimeout(timer);
  }, [focusId]);

  // Esc bỏ lượt chọn ghế (khi không có panel / modal).
  useEffect(() => {
    if (!sel || panel || cancelCodes || transferOpen || sellBar || confirm) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSel(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sel, panel, cancelCodes, transferOpen, sellBar, confirm]);

  const reloadAll = () => {
    mapQ.reload();
    tripsQ.reload();
  };
  // Realtime: máy khác đổi sơ đồ ghế phơi đang xem (đặt / bán / hủy / giữ ghế…) → tải lại SƠ ĐỒ ngay, không cần bấm. Danh sách phơi (Zone 1)
  // không tải lại theo từng sự kiện (giữ / nhả ghế dồn dập) — nó theo kịp nhờ tải lại ngầm 60 giây, khi quay lại tab và sau mỗi thao tác ghi của máy này.

  const afterWrite = (msg: string) => {
    showToast(msg);
    setSel(null);
    setPanel(null);
    setCancelCodes(null);
    setCancelTicket(null);
    setReprintCodes(null);
    setTransferOpen(false);
    setSellBar(null);
    reloadAll();
  };

  // ERD_KetPhoi P1 / dat-ve C13: trong Re-open, sửa / hủy / chuyển / hoàn vé ĐÃ BÁN cần edit_after_departure; assign_depart_reopen chỉ bán thêm vé mới.
  const editAfterDeparture = usePermission('edit_after_departure');
  const soldOk = (trip: BookingTrip) => canSell && (trip.status !== 'reopened' || editAfterDeparture);
  const canTouch = (trip: BookingTrip, t: Ticket) => !trip.sellLocked && (t.status === 'sold' ? soldOk(trip) : canBook);
  const canCancel = (trip: BookingTrip, t: Ticket) => canTouch(trip, t) && !isOnlinePending(t) && (t.status !== 'sold' || canCancelSold);
  const onlineHoldMsg = () => showToast('Vé khách đặt online đang chờ thanh toán — chỉ bán được, chưa sửa / hủy / chuyển. Đợi khách trả tiền hoặc hết hạn giữ chỗ.', 'warning');
  const lockedMsg = (trip: BookingTrip) =>
    showToast(trip.status === 'cancelled' ? 'Phơi đã hủy — không thao tác vé.' : 'Phơi đã khởi hành, chưa Re-open — không thao tác vé.', 'warning');

  /* ---------- chọn ghế ---------- */

  /** Mã ghế của cả nhóm chứa vé `t` (cùng vé hoặc cùng group_ticket_id), chỉ vé người dùng được thao tác, theo thứ tự ghế. */
  const groupCodesOf = (m: SeatMap, t: Ticket) => {
    const ids = new Set(
      groupMates(m.tickets, t)
        .filter((x) => canTouch(m.trip, x))
        .map((x) => x.id),
    );
    return m.seats
      .filter((x) => x.tickets.some((st) => ids.has(st.ticketId)))
      .map((x) => x.seatCode)
      .sort(seatCompare);
  };

  /** Ghế trống người khác đang chọn → báo và chặn (true = đã chặn). */
  const blockHeld = (m: SeatMap, code: string) => {
    const h = heldByOther(m, code);
    if (h) showToast(`Ghế ${code} đang được ${h.byName || 'người khác'} chọn — chọn ghế khác.`, 'warning');
    return !!h;
  };

  const onSeat = (seat: TripSeat, single = false) => {
    setFocusId(null);
    if (!map) return;
    const { trip } = map;
    const t = seat.ticketId == null ? undefined : byId.get(seat.ticketId);
    const code = seat.seatCode;
    // Ghế trống người khác đang chọn: chỉ cho BỎ chọn (nếu lỡ đang nằm trong lượt chọn của mình), không cho chọn thêm.
    const mineNow =
      sel?.mode === 'group' ? sel.tripId === trip.id && sel.codes.includes(code) : !!sel && sel.dstTripId === trip.id && sel.dstCodes.includes(code);
    if (!t && !mineNow && blockHeld(map, code)) return;
    if (!sel) {
      if (trip.sellLocked) return lockedMsg(trip);
      if (t) {
        if (!canTouch(trip, t))
          return showToast(
            'Bạn không có quyền thao tác vé này (vé đã bán cần quyền Bán vé; trong Re-open cần thêm quyền sửa vé sau khi xe khởi hành).',
            'warning',
          );
        // Ghế nối tuyến (nhiều vé): bấm thân thẻ = chọn ĐÚNG vé đầu của ghế này (gửi kèm ticket_id), không kéo theo nhóm.
        if (seat.tickets.length > 1) {
          setSel({ mode: 'transfer', srcMap: map, srcCodes: [code], dstTripId: trip.id, dstCodes: [], ticketId: t.id });
          return showToast(`Đã chọn vé ${t.ticketNo} (ghế ${seatLabel(seat)}). Chọn ghế trống (hoặc "Chuyển vào đây" ở khối Nối tuyến của ghế đã có vé) để chuyển — có thể sang phơi khác.`);
        }
        const codes = single ? [code] : groupCodesOf(map, t);
        setSel({ mode: 'transfer', srcMap: map, srcCodes: codes, dstTripId: trip.id, dstCodes: [] });
        return showToast(
          codes.length > 1
            ? `Đã chọn cả nhóm ${codes.length} ghế: ${codes.join(', ')} (giữ Ctrl khi bấm để chọn riêng 1 ghế). Chọn ghế trống để chuyển — có thể sang phơi khác.`
            : `Đã chọn ghế ${seatLabel(seat)}. Chọn thêm ghế, chọn ghế trống để chuyển (có thể sang phơi khác ở danh sách bên trái).`,
        );
      }
      if (!canBook) return showToast('Bạn không có quyền đặt vé.', 'warning');
      setSel({ mode: 'group', tripId: trip.id, codes: [code] });
      return showToast(`Đã chọn ghế ${seatLabel(seat)} — chọn thêm ghế trống để đặt vé nhóm, hoặc bấm "ĐẶT VÉ" trên thẻ ghế.`);
    }
    if (sel.mode === 'group') {
      if (t) return showToast('Đang đặt vé nhóm — chỉ chọn ghế trống.', 'warning');
      if (trip.id !== sel.tripId) return setSel({ mode: 'group', tripId: trip.id, codes: [code] });
      const codes = toggle(sel.codes, code);
      return setSel(codes.length ? { ...sel, codes } : null);
    }
    if (t) {
      if (sel.mode === 'restore') return showToast('Chọn một ghế TRỐNG để đặt lại vé hủy.', 'warning');
      if (sel.mode === 'transfer' && sel.ticketId != null) return showToast('Đang chuyển một vé của ghế nối tuyến — chọn ghế trống làm đích, hoặc bấm "Chuyển vào đây" ở khối Nối tuyến của ghế đã có vé.', 'warning');
      if (trip.id !== sel.srcMap.trip.id) return showToast('Quay lại phơi ban đầu để chọn thêm ghế nguồn.', 'warning');
      if (!canTouch(trip, t)) return showToast('Bạn không có quyền thao tác vé này.', 'warning');
      const srcCodes = single ? toggle(sel.srcCodes, code) : toggleAll(sel.srcCodes, groupCodesOf(map, t), code);
      return setSel(srcCodes.length || sel.dstCodes.length ? { ...sel, srcMap: map, srcCodes } : null);
    }
    if (trip.sellLocked) return lockedMsg(trip);
    if (sel.mode === 'restore') return setSel({ ...sel, dstTripId: trip.id, dstCodes: sel.dstTripId === trip.id && sel.dstCodes[0] === code ? [] : [code] });
    const dstCodes = sel.dstTripId === trip.id ? toggle(sel.dstCodes, code) : [code];
    const dstShared = sel.dstTripId === trip.id ? (sel.dstShared ?? []).filter((x) => dstCodes.includes(x.code)) : [];
    setSel(dstCodes.length || sel.srcCodes.length ? { ...sel, dstTripId: trip.id, dstCodes, dstShared } : null);
  };

  const onFoot = (seat: TripSeat) => {
    setFocusId(null);
    if (!map) return;
    const t = seat.ticketId == null ? undefined : byId.get(seat.ticketId);
    if (t) return setPanel({ seats: seatsOfTicket(map, t), ticket: t });
    if (map.trip.sellLocked) return lockedMsg(map.trip);
    if (!canBook) return showToast('Bạn không có quyền đặt vé.', 'warning');
    const group = sel?.mode === 'group' && sel.tripId === map.trip.id && sel.codes.includes(seat.seatCode) ? sel.codes : [seat.seatCode];
    const taken = group.find((c) => heldByOther(map, c));
    if (taken) return void blockHeld(map, taken);
    setPanel({ seats: map.seats.filter((x) => group.includes(x.seatCode)), ticket: null });
  };

  const onPickTrip = (t: BookingTrip) => {
    if (sel?.mode === 'group') setSel(null);
    setTripId(t.id);
    if (narrowScreen()) setZone1Hidden(true);
  };

  /**
   * Thanh thao tác ghế chỉ có ở tab Sơ đồ ghế: rời sang tab khác của CÙNG phơi thì bỏ lượt chọn (thanh biến mất, quay lại không còn ghế chọn).
   * Chuyển sang phơi khác vẫn giữ lượt chọn (chọn ghế đích khi chuyển ghế / đặt lại vé sang phơi khác).
   */
  const pickTab = (k: Tab) => {
    setTab(k);
    if (k !== 'seatmap') setSel(null);
  };

  const startRestore = (c: SeatCancellation) => {
    if (!map) return;
    if (map.trip.sellLocked) return lockedMsg(map.trip);
    if (!canBook) return showToast('Bạn không có quyền đặt vé.', 'warning');
    if (c.prevStatus === 'sold' && !canCancelSold) return showToast('Đặt lại vé đã bán cần quyền Hủy vé đã bán.', 'warning');
    setSel({ mode: 'restore', srcMap: map, cancellation: c, dstTripId: map.trip.id, dstCodes: [] });
    setTab('seatmap');
    showToast(`Đã chọn vé hủy ghế ${c.seatCode} (${c.customerName || 'khách'}). Chọn 1 ghế trống — có thể ở phơi khác.`);
  };

  /*
   * Giữ tạm ghế TRỐNG đang chọn để máy khác thấy "<tên> đang chọn": panel đặt vé mới đang mở > ghế đặt vé nhóm > ghế đích (chuyển ghế /
   * đặt lại vé hủy, có thể ở phơi khác). Bỏ chọn / đổi lượt / rời trang thì hook tự nhả.
   */
  useSeatHold(
    panel && !panel.ticket && !panel.segment && map
      ? { tripId: map.trip.id, codes: panel.seats.map((x) => x.seatCode) }
      : sel?.mode === 'group'
        ? { tripId: sel.tripId, codes: sel.codes }
        : sel
          ? // Ghế đích ĐÃ CÓ VÉ (ghép nối tuyến) không giữ tạm được — backend từ chối giữ ghế có vé.
            { tripId: sel.dstTripId, codes: sel.mode === 'transfer' ? sel.dstCodes.filter((c) => !(sel.dstShared ?? []).some((x) => x.code === c)) : sel.dstCodes }
          : null,
  );

  /* ---------- thanh nổi ---------- */

  const picked = new Set<string>();
  if (map && sel) {
    const id = map.trip.id;
    if (sel.mode === 'group' && sel.tripId === id) sel.codes.forEach((c) => picked.add(c));
    if (sel.mode !== 'group') {
      if (sel.mode === 'transfer' && sel.srcMap.trip.id === id) sel.srcCodes.forEach((c) => picked.add(c));
      // Ghế đích ghép nối tuyến (đã có vé) không tô như ghế đang chọn: dòng "Chuyển vào đây" trong khối Nối tuyến của nó mới sáng.
      if (sel.dstTripId === id) sel.dstCodes.filter((c) => sel.mode !== 'transfer' || !(sel.dstShared ?? []).some((x) => x.code === c)).forEach((c) => picked.add(c));
    }
  }

  /** Vé nguồn của lượt chuyển (theo dữ liệu MỚI nhất nếu đang xem đúng phơi nguồn). */
  const srcTickets = (): Ticket[] => {
    if (sel?.mode !== 'transfer') return [];
    const src = map && map.trip.id === sel.srcMap.trip.id ? map : sel.srcMap;
    const tm = ticketMap(src.tickets);
    if (sel.ticketId != null) return [tm.get(sel.ticketId)].filter((x): x is Ticket => !!x);
    const ids = new Set(sel.srcCodes.map((c) => src.seats.find((x) => x.seatCode === c)?.ticketId).filter((x): x is number => x != null));
    return [...ids].map((id) => tm.get(id)).filter((x): x is Ticket => !!x);
  };

  /** Vé nguồn thứ `i` của lượt chuyển — khớp với ghế đích thứ `i` (backend ghép ghế nguồn và ghế đích theo đúng thứ tự chọn). */
  const movedTicketAt = (i: number): Ticket | undefined => {
    if (sel?.mode !== 'transfer') return undefined;
    const src = map && map.trip.id === sel.srcMap.trip.id ? map : sel.srcMap;
    const tm = ticketMap(src.tickets);
    if (sel.ticketId != null) return tm.get(sel.ticketId);
    const code = sel.srcCodes[i];
    const seat = code == null ? undefined : src.seats.find((x) => x.seatCode === code);
    return seat?.ticketId == null ? undefined : tm.get(seat.ticketId);
  };
  /** Chặng của vé nguồn thứ `i` trên lộ trình phơi ĐANG XEM (phơi đích có thể khác phơi nguồn); null = không xác định được (thiếu mã trạm / trạm ngoài lộ trình). */
  const movedSegment = (i: number): Segment | null => {
    const t = movedTicketAt(i);
    return map && t ? segmentFor(map.routeStops, t.fromStationId, t.toStationId) : null;
  };
  /** Chỉ số ghế đích kế tiếp ở phơi đang xem (đổi phơi đích thì chọn lại từ đầu). */
  const nextDstIndex = () => (sel?.mode === 'transfer' && map && sel.dstTripId === map.trip.id ? sel.dstCodes.length : 0);
  /** Ghế đã có vé có nhận được vé nguồn thứ `i` không: không phải chính ghế nguồn và chặng của vé không chồng vé nào trên ghế. */
  const seatTakesMoved = (seat: TripSeat, i: number): boolean => {
    if (!map || sel?.mode !== 'transfer') return false;
    if (sel.srcMap.trip.id === map.trip.id && sel.srcCodes.includes(seat.seatCode)) return false;
    return seatFreeFor(seat, movedSegment(i), map.routeStops.length - 1, null);
  };
  /** Bấm "Chuyển vào đây" ở khối Nối tuyến: chọn / bỏ ghế đã có vé làm ghế đích (ghép nối tuyến vào chặng còn trống của nó). */
  const pickSharedDst = (seat: TripSeat) => {
    if (!map || sel?.mode !== 'transfer') return;
    if (map.trip.sellLocked) return lockedMsg(map.trip);
    const code = seat.seatCode;
    const sameTrip = sel.dstTripId === map.trip.id;
    const cur = sameTrip ? sel.dstCodes : [];
    const shared = sameTrip ? (sel.dstShared ?? []) : [];
    if (cur.includes(code)) return setSel({ ...sel, dstCodes: cur.filter((c) => c !== code), dstShared: shared.filter((x) => x.code !== code) });
    const i = cur.length;
    const t = movedTicketAt(i);
    if (!t) return showToast(`Đã chọn đủ ${sel.srcCodes.length} ghế đích — bỏ bớt một ghế đích nếu muốn đổi.`, 'warning');
    if (!seatTakesMoved(seat, i))
      return showToast(`Ghế ${seatLabel(seat)} đã có vé trùng chặng của vé ${t.ticketNo} (${t.firstStop} → ${t.lastStop}) — chọn ghế hoặc chặng khác.`, 'warning');
    setSel({ ...sel, dstTripId: map.trip.id, dstCodes: [...cur, code], dstShared: [...shared, { code, ticketId: t.id }] });
  };
  /** Các nút "Chuyển vào đây" trong khối Nối tuyến — chỉ khi đang chuyển vé và đã chọn ít nhất một vé nguồn. */
  const moveCtl =
    sel?.mode === 'transfer' && sel.srcCodes.length > 0 && map
      ? {
          picked: (seat: TripSeat) => sel.dstTripId === map.trip.id && (sel.dstShared ?? []).some((x) => x.code === seat.seatCode),
          fits: (seat: TripSeat, free: Segment) => {
            if (sel.dstTripId === map.trip.id && (sel.dstShared ?? []).some((x) => x.code === seat.seatCode)) return true; // đã chọn: giữ nút để bỏ chọn
            const i = nextDstIndex();
            const seg = movedSegment(i);
            return !!seg && segmentWithin(seg, free) && seatTakesMoved(seat, i);
          },
          onPick: pickSharedDst,
        }
      : null;

  const bar = () => {
    if (!sel || !map) return null;
    const onSrcTrip = sel.mode !== 'group' && sel.srcMap.trip.id === map.trip.id;
    let hint = '';
    const buttons: ReactNode[] = [];
    const btn = (key: string, label: string, icon: ReactNode, cls: string, onClick: () => void, disabled = false) =>
      buttons.push(
        <button key={key} type="button" className={cx(s.pbtn, cls)} onClick={onClick} disabled={disabled}>
          {icon}
          {label}
        </button>,
      );
    if (sel.mode === 'group') {
      hint = `Ghế trống đã chọn: ${sel.codes.join(', ')}`;
      btn('group', sel.codes.length > 1 ? `Đặt vé nhóm (${sel.codes.length} ghế)` : 'Đặt vé', PLUS, s.pbtnPrimary, () => {
        if (map.trip.id !== sel.tripId) return setSel(null);
        setPanel({ seats: map.seats.filter((x) => sel.codes.includes(x.seatCode)), ticket: null });
      });
    } else if (sel.mode === 'restore') {
      const c = sel.cancellation;
      hint = `Đặt lại vé hủy: ghế ${c.seatCode} — ${c.customerName || 'Khách'} (${c.phone || '—'})${sel.dstCodes.length ? ` → ghế ${sel.dstCodes[0]}${sel.dstTripId !== sel.srcMap.trip.id ? ' (phơi khác)' : ''}` : ''}`;
      btn('restore', 'Đặt lại vé', SWAP, s.pbtnPrimary, () => {
        const dst = sel.dstCodes[0];
        if (!dst) return showToast('Chọn 1 ghế trống để đặt lại vé.', 'warning');
        setConfirm({
          title: 'Đặt lại vé hủy',
          message: `Tạo vé ĐẶT (giữ chỗ) MỚI ở ghế ${dst} cho ${c.customerName || 'khách'} — mã vé mới, không mang theo tiền cọc cũ (cần cọc thì thu lại).`,
          confirmLabel: 'Đặt lại vé',
          run: async () => {
            const r = await ticketApi.restoreCancelled(c.id, sel.dstTripId, dst);
            afterWrite(`Đã đặt lại vé ${r.ticketNo} ở ghế ${dst}.`);
          },
        });
      });
    } else {
      const tks = srcTickets();
      hint = `Ghế đã chọn: ${sel.srcCodes.join(', ') || '—'}${sel.dstCodes.length ? ` | Ghế đích: ${sel.dstCodes.join(', ')}${sel.dstTripId !== sel.srcMap.trip.id ? ' (phơi khác)' : ''}` : ''}`;
      // Bán: chỉ các vé ĐANG ĐẶT trong lượt chọn — nhóm lẫn vé đã bán (vd chọn 1 ghế → cả nhóm) vẫn bán được phần còn lại, vé đã bán bỏ qua.
      const holdTks = tks.filter((t) => t.status === 'hold');
      if (onSrcTrip && holdTks.length && canSell)
        btn('sell', 'Bán vé', CHECK, s.pbtnSell, () =>
          map?.trip.vehicleId == null ? showToast('Phơi chưa có xe — chỉ định xe trước khi bán vé.', 'warning') : setSellBar(holdTks),
        );
      if (onSrcTrip && tks.length && tks.every((t) => t.status === 'sold')) btn('print', 'In lại vé', PRINT, s.pbtnSell, () => setReprintCodes(sel.srcCodes));
      // Xác nhận đã lên xe thủ công (không cần quét QR): nhân viên bán vé, chỉ vé đã bán chưa lên xe trong lượt chọn.
      const boardable = onSrcTrip && canSell && map.trip.status !== 'cancelled' ? boardableItems(map.seats, tks, sel.srcCodes) : [];
      if (boardable.length)
        btn('board', `Xác nhận đã lên xe (${boardable.length})`, CHECK, s.pbtnSell, () =>
          setConfirm({
            title: 'Xác nhận đã lên xe',
            message: `Xác nhận ${boardable.length} ghế đã lên xe: ${boardable.map((x) => x.seatCode).join(', ')}. Ghế sẽ chuyển sang màu đã lên xe như khi quét QR.`,
            confirmLabel: 'Xác nhận',
            run: async () => {
              await ticketApi.confirmBoarding(map.trip.id, boardable);
              afterWrite(`Đã xác nhận ${boardable.length} ghế lên xe.`);
            },
          }),
        );
      if (onSrcTrip && sel.srcCodes.length && !tks.some(isOnlinePending) && (canCancelSold || tks.every((t) => t.status !== 'sold')))
        btn('cancel', 'Hủy vé', CLOSE, s.pbtnDanger, () => {
          setCancelCodes(sel.srcCodes);
          setCancelTicket(sel.ticketId ?? null);
        });
      if (sel.srcCodes.length)
        btn('transfer', 'Chuyển ghế', SWAP, s.pbtnPrimary, () => {
          if (tks.some(isOnlinePending)) return onlineHoldMsg();
          if (sel.dstCodes.length !== sel.srcCodes.length)
            return showToast(`Chọn đúng ${sel.srcCodes.length} ghế đích (ghế trống, hoặc chặng trống của ghế đã có vé) — đang chọn ${sel.dstCodes.length}.`, 'warning');
          // Ghế đích ghép nối tuyến được ghép với vé nguồn nào lúc chọn; đổi ghế nguồn / bỏ bớt ghế đích sau đó làm lệch cặp → chọn lại.
          const stale = (sel.dstShared ?? []).find((x) => movedTicketAt(sel.dstCodes.indexOf(x.code))?.id !== x.ticketId);
          if (stale) return showToast(`Ghế đích ${stale.code} đã chọn cho vé khác — bỏ chọn rồi chọn lại ghế đích theo thứ tự ghế nguồn.`, 'warning');
          setTransferOpen(true);
        });
      // Đặt thêm cho nhóm: nguồn thuộc ĐÚNG 1 nhóm (1 vé hoặc các vé cùng group_ticket_id — B8), đích là ghế trống cùng phơi;
      // vé đầu của nhóm làm vé mẫu (backend gom vé mới vào nhóm của nó).
      if (tks.length > 0 && new Set(tks.map(groupKeyOf)).size === 1 && canBook && sel.dstCodes.length > 0 && sel.dstTripId === sel.srcMap.trip.id)
        btn('groupAdd', 'Đặt thêm cho nhóm', GROUP_ADD, s.pbtnOutline, () => {
          const src = tks[0];
          setConfirm({
            title: 'Đặt thêm cho nhóm',
            message: `Tạo vé ĐẶT MỚI cho ghế ${sel.dstCodes.join(', ')}, chép thông tin khách / chặng / giá / đại lý từ vé ${src.ticketNo} và gom cùng nhóm. Chưa thu tiền vé mới.`,
            confirmLabel: 'Đặt thêm',
            run: async () => {
              // Mỗi ghế thêm vào là một vé riêng (A1, A2 + thêm A3 → A3 là vé riêng cùng nhóm, gộp một dòng khi cùng thông tin).
              const r = await ticketApi.addToGroupPerSeat(src.id, sel.dstCodes);
              afterWrite(`Đã đặt thêm ${sel.dstCodes.length} vé cho nhóm (${r.ticketNo}).`);
            },
          });
        });
    }
    return (
      <div className={s.sticky} role="region" aria-label="Thao tác ghế đã chọn">
        <span className={s.stickyHint}>{hint}</span>
        <button type="button" className={cx(s.pbtn, s.pbtnOutline)} onClick={() => setSel(null)}>
          Hủy
        </button>
        {buttons}
      </div>
    );
  };

  /* ---------- bán từ thanh nổi (bán một phần → tách vé, B21) ---------- */

  const sellFromBar = async (method: PayMethod) => {
    if (!map || sel?.mode !== 'transfer' || !sellBar) return;
    const printed: Array<{ seatCode: string; ticket: Ticket; soldTicketId: number }> = [];
    for (const t of sellBar) {
      const codes = sel.srcCodes.filter((c) => t.seatCodes.includes(c));
      const r = await ticketApi.sellTicket(t.id, codes, method, null);
      codes.forEach((seatCode) => printed.push({ seatCode, soldTicketId: r.ticketId, ticket: { ...t, ticketNo: r.ticketNo, status: 'sold' } }));
    }
    await printSoldTickets(map.trip, printed, method);
    afterWrite(`Đã bán ${printed.length} ghế.`);
  };
  const sellBarDue = () => {
    if (sel?.mode !== 'transfer' || !sellBar) return 0;
    return sellBar.reduce((a, t) => {
      const n = sel.srcCodes.filter((c) => t.seatCodes.includes(c)).length;
      const share =
        n === t.seatCodes.length ? Math.max(0, t.paidAmount) : Math.floor((Math.min(t.depositAmount, Math.max(0, t.paidAmount)) * n) / t.seatCodes.length);
      return a + Math.max(0, t.unitPrice * n - share);
    }, 0);
  };

  /* ---------- render ---------- */

  // Kế hoạch hủy (vé nào hủy cả, vé nào tách) cho hộp Hủy ghế — tính một lần khi mở hộp, không tính lại ở mỗi lần render.
  const cancelPlan = useMemo(
    () => (cancelCodes && map ? planCancel(map.tickets, map.seats, cancelCodes, cancelTicket) : null),
    [cancelCodes, cancelTicket, map],
  );
  const ts = map ? transshipRows(map) : null;
  const tsCount = (rows: Array<{ seatCodes: string[] }>) => rows.reduce((n, r) => n + r.seatCodes.length, 0);
  const counts = map
    ? {
        // Mỗi vé trên mỗi ghế một khách (ghế nối tuyến có nhiều vé).
        pax: map.seats.reduce((n, x) => n + x.tickets.length, 0),
        roadside: map.tickets.filter((t) => t.guestType === 'Rước đường').reduce((a, t) => a + t.seatCodes.length, 0),
        cancelled: map.cancellations.length,
        // Số trên mọi tab đếm GHẾ (không phải số dòng sau khi gộp): In lại vé = tổng số ghế đã in lại.
        reprints: map.reprints.reduce((n, r) => n + r.seatCodes.length, 0),
      }
    : { pax: 0, roadside: 0, cancelled: 0, reprints: 0 };
  const TABS: Array<[Tab, string, number | string | null]> = [
    ['seatmap', 'Sơ đồ ghế', null],
    ['passengers', 'Hành khách', counts.pax],
    ['transship', 'Trung chuyển', ts ? `${tsCount(ts.pickup)} | ${tsCount(ts.dropoff)}` : null],
    ['roadside', 'Rước đường', counts.roadside],
    ['cancelled', 'Ghế hủy', counts.cancelled],
    ['reprints', 'In lại vé', counts.reprints],
  ];
  /** Panel sửa thông tin của MỌI vé đang đặt cùng nhóm (chế độ "Tất cả"): ghế của các vé + vé cộng dồn (vé đầu làm gốc). */
  const allPanel = (m: SeatMap, mates: Ticket[]) => ({
    seats: m.seats.filter((x) => mates.some((t) => seatHasTicket(x, t.id))),
    ticket: combineTickets(mates),
    scope: 'all' as const,
  });
  /**
   * Mở vé từ các bảng: vé nhóm mà mọi vé đang đặt cùng nhóm có CÙNG thông tin (đúng một dòng gộp) → chế độ "Tất cả" (sửa chung, đổi sang từng ghế được);
   * ngược lại sửa riêng vé đó (đổi sang ghế khác / "Tất cả" bằng các nút trên đầu form).
   */
  const openTicket = (t: Ticket) => {
    if (!map) return;
    const mates = holdGroupMates(map.tickets, t);
    if (t.status === 'hold' && mates.length > 1 && new Set(mates.map(paxMergeKey)).size === 1) setPanel(allPanel(map, mates));
    else setPanel({ seats: seatsOfTicket(map, t), ticket: t, scope: 'one' });
  };

  return (
    // Modal / panel đặt fixed nên nằm chung khối gốc; zone1Hidden thu Zone 1 (nút mũi tên cạnh danh sách phơi).
    <div className={cx(s.main, zone1Hidden && s.zone1Hidden)}>
      <TripList
        date={date}
        onDate={setDate}
        trips={trips}
        shown={shown}
        view={view}
        onView={setView}
        catalog={filtersQ.status === 'success' ? filtersQ.data : null}
        loading={tripsQ.status === 'loading'}
        error={tripsQ.status === 'error' ? tripsQ.message : null}
        onRetry={tripsQ.reload}
        selectedId={tripId}
        onSelect={onPickTrip}
        adv={adv}
        onAdv={setAdv}
        stops={dataOr(stopsQ, [])}
      />
      <button
        type="button"
        className={s.z1Toggle}
        aria-label={zone1Hidden ? 'Hiện danh sách phơi' : 'Ẩn danh sách phơi'}
        title={zone1Hidden ? 'Hiện danh sách phơi' : 'Ẩn danh sách phơi'}
        onClick={() => setZone1Hidden((v) => !v)}
      >
        {CHEVRON_LEFT}
      </button>

      <div className={s.rightCol}>
        {tripId == null ? (
          <div className={s.blank}>
            {GRID}
            {tripsQ.status === 'loading' ? 'Đang tải phơi xe...' : 'Chọn một phơi xe ở danh sách bên trái để xem sơ đồ ghế.'}
          </div>
        ) : mapQ.status === 'loading' && !map ? (
          <div className={s.blank}>Đang tải sơ đồ ghế...</div>
        ) : mapQ.status === 'error' ? (
          <div className={s.blank}>
            {mapQ.message}
            <button type="button" className={cx(s.pbtn, s.pbtnOutline)} onClick={mapQ.reload}>
              Thử lại
            </button>
          </div>
        ) : (
          map && (
            <>
              <TripHeader map={map} onChanged={reloadAll} />
              <nav className={s.tabs} role="tablist" aria-label="Nội dung phơi">
                {TABS.map(([k, label, n]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    className={cx(s.tab, tab === k && s.tabOn)}
                    title={n != null ? 'Số trong ngoặc là số ghế' : undefined}
                    onClick={() => pickTab(k)}
                  >
                    {label} {n != null && <span className={s.cnt}>({n})</span>}
                  </button>
                ))}
              </nav>
              {tab === 'seatmap' && (
                <SeatMapView
                  map={map}
                  picked={picked}
                  pickedCancellation={sel?.mode === 'restore' && sel.srcMap.trip.id === map.trip.id ? sel.cancellation.id : null}
                  focusTicketId={focusId}
                  canTouch={(t) => canTouch(map.trip, t)}
                  canCancel={(t) => canCancel(map.trip, t)}
                  canRestoreSold={canCancelSold}
                  onSeat={onSeat}
                  onFoot={onFoot}
                  onCancel={(seat) => {
                    setCancelCodes([seat.seatCode]);
                    // Ghế nối tuyến: nút Hủy trên thân thẻ = hủy vé đầu của ghế (gửi kèm ticket_id cho rõ).
                    setCancelTicket(seat.tickets.length > 1 ? seat.ticketId : null);
                  }}
                  segment={{
                    canBook: canBook && !map.trip.sellLocked,
                    onOpen: (_seat, t) => setPanel({ seats: seatsOfTicket(map, t), ticket: t }),
                    onCancel: (seat, t) => {
                      if (map.trip.sellLocked) return lockedMsg(map.trip);
                      if (isOnlinePending(t)) return onlineHoldMsg();
                      setCancelCodes([seat.seatCode]);
                      setCancelTicket(t.id);
                    },
                    onTransfer: (seat, t) => {
                      if (map.trip.sellLocked) return lockedMsg(map.trip);
                      if (isOnlinePending(t)) return onlineHoldMsg();
                      setSel({ mode: 'transfer', srcMap: map, srcCodes: [seat.seatCode], dstTripId: map.trip.id, dstCodes: [], ticketId: t.id });
                      showToast(`Đã chọn vé ${t.ticketNo} (ghế ${seatLabel(seat)}). Chọn ghế trống để chuyển — có thể sang phơi khác.`);
                    },
                    onConnect: (seat, seg) => {
                      if (map.trip.sellLocked) return lockedMsg(map.trip);
                      if (!canBook) return showToast('Bạn không có quyền đặt vé.', 'warning');
                      setSel(null);
                      setPanel({ seats: [seat], ticket: null, segment: seg });
                    },
                    move: moveCtl,
                  }}
                  canAddSub={!map.trip.sellLocked && canBook}
                  onAddSub={() =>
                    void ticketApi
                      .addSubSeat(map.trip.id)
                      .then((code) => afterWrite(`Đã thêm ghế phụ ${code}.`))
                      .catch((e: unknown) => showToast(describeError(e), 'error'))
                  }
                  onRestore={startRestore}
                />
              )}
              {tab === 'passengers' && <PassengerTable map={map} canReorder={canBook} onOpen={openTicket} />}
              {tab === 'transship' && <TransshipTables map={map} canPrintTickets={canPrintTransship} onPrinted={mapQ.reload} />}
              {tab === 'roadside' && <RoadsideTable map={map} canReorder={canBook} onOpen={openTicket} />}
              {tab === 'cancelled' && <CancelledTable map={map} canRestore={canBook && !map.trip.sellLocked} canRestoreSold={canCancelSold} onRestore={startRestore} />}
              {tab === 'reprints' && <ReprintTable map={map} />}
              {tab === 'seatmap' && bar()}
            </>
          )
        )}
      </div>

      {panel && map && (
        <BookingPanel
          key={`${panel.ticket?.id ?? 'new'}:${panel.scope ?? 'one'}`}
          map={map}
          seats={panel.seats}
          ticket={panel.ticket}
          mates={panel.ticket?.status === 'hold' ? holdGroupMates(map.tickets, panel.ticket) : []}
          scope={panel.scope ?? 'one'}
          segment={panel.segment ?? null}
          agents={dataOr(agentsQ, [])}
          stops={dataOr(stopsQ, [])}
          settings={settings}
          perms={perms}
          onClose={() => setPanel(null)}
          onDone={afterWrite}
          onReprint={setReprintCodes}
        />
      )}
      {reprintCodes && map && (
        <ReprintModal
          codes={reprintCodes}
          ticketNos={[...new Set(reprintCodes.map((c) => byId.get(map.seats.find((x) => x.seatCode === c)?.ticketId ?? -1)?.ticketNo ?? ''))].filter(Boolean)}
          onClose={() => setReprintCodes(null)}
          onConfirm={async (reason) => {
            const rows = reprintCodes
              .map((c) => ({ seatCode: c, ticket: byId.get(map.seats.find((x) => x.seatCode === c)?.ticketId ?? -1) as Ticket }))
              .filter((r) => r.ticket?.status === 'sold')
              .map((r) => ({ ...r, qrText: seatQrText(map.seats, r.seatCode, r.ticket.id) }));
            if (!rows.length) throw new UserFacingError('Ghế đã chọn không còn vé đã bán.');
            // In trước (còn trong lần bấm — trình duyệt không chặn cửa sổ), in được mới ghi lý do.
            if (!printTickets(map.trip, rows)) throw new UserFacingError('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi bấm lại.');
            try {
              await ticketApi.logReprint(
                map.trip.id,
                rows.map((r) => r.seatCode),
                reason,
              );
              afterWrite(`Đã in lại ${rows.length} vé.`);
            } catch (e) {
              setReprintCodes(null);
              setPanel(null);
              showToast(`Đã in vé nhưng chưa lưu được lý do: ${describeError(e)}`, 'error');
            }
          }}
        />
      )}
      {cancelCodes && map && cancelPlan && (
        <CancelModal
          codes={cancelCodes}
          plan={cancelPlan}
          warnings={shuttleWarnings(cancelPlan.tickets.map((t) => ({ ticket: t.ticket, whole: t.whole })))}
          canRefund={cancelPlan.hasSold ? soldOk(map.trip) : canBook}
          onClose={() => {
            setCancelCodes(null);
            setCancelTicket(null);
          }}
          onConfirm={async (reason, refund) => {
            await ticketApi.cancelSeats(map.trip.id, cancelCodes, reason, refund, cancelTicket);
            afterWrite(`Đã hủy ${cancelCodes.length} ghế${refund ? `, hoàn ${formatMoney(refund.amount)}` : ''}.`);
          }}
        />
      )}
      {transferOpen && sel?.mode === 'transfer' && (
        <TransferModal
          lines={[
            `Ghế nguồn: ${sel.srcCodes.join(', ')} (${sel.srcMap.trip.departTime} ${sel.srcMap.trip.name})`,
            `Ghế đích: ${sel.dstCodes.join(', ')} (${trips.find((t) => t.id === sel.dstTripId)?.name ?? (sel.dstTripId === sel.srcMap.trip.id ? 'cùng phơi' : `phơi #${sel.dstTripId}`)})`,
            ...((sel.dstShared ?? []).length
              ? [`Ghép nối tuyến vào ghế ${(sel.dstShared ?? []).map((x) => x.code).join(', ')}: ghế vẫn giữ vé hiện có, vé chuyển chỉ nhận chặng còn trống.`]
              : []),
          ]}
          warnings={shuttleWarnings(
            srcTickets()
              .map((t) => ({ ticket: t, moved: sel.srcCodes.filter((c) => t.seatCodes.includes(c)).length }))
              .filter((x) => x.moved > 0 && x.moved < x.ticket.seatCodes.length)
              .map((x) => ({ ticket: x.ticket, whole: false })),
          )}
          onClose={() => setTransferOpen(false)}
          onConfirm={async () => {
            await ticketApi.transferSeats(
              sel.srcMap.trip.id,
              sel.srcCodes,
              sel.dstTripId,
              sel.dstCodes,
              sel.ticketId ?? null,
              transferScope(sel.srcMap, sel.srcCodes, sel.ticketId ?? null),
            );
            afterWrite(`Đã chuyển ${sel.srcCodes.length} ghế sang ${sel.dstCodes.join(', ')}. Nhớ in lại vé cho khách.`);
          }}
        />
      )}
      {sellBar && sel?.mode === 'transfer' && (
        <SellPaymentModal
          lines={sellBar.map(
            (t) =>
              `Vé ${t.ticketNo}: ghế ${sel.srcCodes.filter((c) => t.seatCodes.includes(c)).join(', ')}${sel.srcCodes.filter((c) => t.seatCodes.includes(c)).length < t.seatCodes.length ? ' (tách vé mới)' : ''}`,
          )}
          due={sellBarDue()}
          onClose={() => setSellBar(null)}
          onConfirm={sellFromBar}
        />
      )}
      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
    </div>
  );
}
