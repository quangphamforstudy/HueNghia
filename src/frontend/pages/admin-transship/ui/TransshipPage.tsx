import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePermission } from '@/entities/session';
import {
  bannerLabel,
  EMPTY_FILTERS,
  filterRows,
  hasLiveTicket,
  membersOf,
  mergeGroupRows,
  ticketSheetOf,
  latestBatch,
  LEG_STATUS_LABEL,
  legOf,
  legOfRow,
  rowInTab,
  legTime,
  printedAtOf,
  TAB_LABEL,
  tabCounts,
  withInserts,
  todayStr,
  TRANSSHIP_TABS,
  transshipApi,
  transshipQueries,
} from '@/entities/transship';
import type { DriverVehiclePref, Leg, LegState, ShuttleNotice, TransshipFilters, TransshipRow, TransshipTab } from '@/entities/transship';
import { networkQueries } from '@/entities/network';
import { allLoaded, dataOr, useQuery } from '@/shared/api';
import { printTransshipTickets } from '@/features/ticket-sale';
import { ROUTES } from '@/shared/config';
import { formatDateTime, usePaged, useUrlKeyword } from '@/shared/lib';
import {
  ak,
  BulkBar,
  ConfirmModal,
  cx,
  EDIT_ICON,
  FilterField,
  QueryNotice,
  SearchSelect,
  SectionBlock,
  showToast,
  StateRows,
  SubTabs,
  TableFooter,
  Toolbar,
  ToolbarActions,
  DateInput,
} from '@/shared/ui';
import type { ConfirmRequest } from '@/shared/ui';
import { AssignModal } from './AssignModal';
import { NoteModal, PickupModal, PrintRuocModal, targetOf, UpdateModal } from './Modals';
import { NoticeRow } from './NoticeRow';
import { TimeRangeField } from './TimeRangeField';
import s from './TransshipPage.module.css';

const COLS = 12;
/** Độ rộng cột theo nội dung (tổng ≈ phần bảng ở màn 1440px): STT, SL, ô tick hẹp; Hành trình / Khách / Trung chuyển / Phòng vé rộng nhất. Thứ tự: STT, Khách, Hành trình, SL, Tên phơi, Vị trí, Ghi chú, Thời gian, In lúc, Trung chuyển, Phòng vé, ô tick. */
const COL_WIDTHS = [36, 146, 156, 38, 168, 62, 80, 84, 84, 128, 132, 38];
const NOT_READY = 'Chưa tải xong danh sách trạm, tài xế, xe — vui lòng đợi hoặc bấm Thử lại.';

type Dialog =
  | { kind: 'assign'; row: TransshipRow }
  | { kind: 'update'; rows: TransshipRow[]; leg: Leg }
  | { kind: 'driverNote' | 'officeNote'; row: TransshipRow; leg: Leg }
  | { kind: 'pickup' }
  | { kind: 'pickupDetail'; row: TransshipRow }
  | { kind: 'print' };

/** Ô ngày / giờ: ngày dòng trên, giờ dòng dưới — như cột "Đăng nhập" ở Tài khoản. */
function DateTimeCell({ at }: { at: number | null }) {
  const [date = '—', time = ''] = formatDateTime(at).split(' ');
  return (
    <div className={cx(ak.mono, s.dt)}>
      <div>{date}</div>
      {time && <div className={ak.cellSub}>{time}</div>}
    </div>
  );
}

function Route({ r, tab }: { r: TransshipRow; tab: TransshipTab }) {
  const from = (
    <div className={cx(s.routeRow, s.routeFrom)}>
      <svg className={s.routeIcon} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="12" cy="12" r="5" />
      </svg>
      <div className={s.routeText}>
        {r.fromPlace || '—'}
        {r.pickupAddress && <div className={s.routeSub}>Đón: {r.pickupAddress}</div>}
      </div>
    </div>
  );
  const to = (
    <div className={cx(s.routeRow, s.routeTo)}>
      <svg
        className={s.routeIcon}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
      <div className={s.routeText}>
        {r.toPlace || '—'}
        {r.dropoffAddress && <div className={s.routeSub}>Trả: {r.dropoffAddress}</div>}
      </div>
    </div>
  );
  // Tab "Trung chuyển đón" chỉ hiện điểm đón, tab "Trung chuyển trả" chỉ hiện điểm trả (như bản cũ).
  return (
    <div className={s.route}>
      {tab !== 'dropoff' && from}
      {tab !== 'dropoff' && tab !== 'pickup' && <div className={s.routeConnector} />}
      {tab !== 'pickup' && to}
    </div>
  );
}

function DriverCell({ r, leg, editable, onClick }: { r: TransshipRow; leg: Leg; editable: boolean; onClick: () => void }) {
  const l: LegState = legOf(r, leg);
  const t = legTime(r, leg);
  // Một trạng thái duy nhất: chưa gán tài xế mà đã in vé thì hiện "Đã in vé"; đã gán tài xế (Đang trung chuyển / Đã đón / Đã trả) thì trạng thái tài xế thắng.
  const printed = l.status === 'waiting' && l.ticketPrintedAt != null;
  const hint = [
    `${printed ? 'Đã in vé' : LEG_STATUS_LABEL[leg][l.status]}${t != null ? ` lúc ${formatDateTime(t)}` : ''}`,
    [l.plate, l.vehicleTypeName].filter(Boolean).join(' · ') && `Xe: ${[l.plate, l.vehicleTypeName].filter(Boolean).join(' · ')}`,
    l.driverNoteEdit ? `Ghi chú sửa lúc ${formatDateTime(l.driverNoteEdit.at)}${l.driverNoteEdit.by ? ` bởi ${l.driverNoteEdit.by}` : ''}` : '',
    editable ? 'Bấm để ghi / sửa ghi chú trung chuyển' : '',
  ]
    .filter(Boolean)
    .join(' — ');
  const inner = (
    <>
      <span className={cx(s.driverName, !l.driverName && s.driverEmpty)}>{l.driverName || 'Chưa phân tài xế'}</span>
      <span className={cx(s.statusTag, printed ? s.st_printed : s[`st_${l.status}`])}>{printed ? 'Đã in vé' : LEG_STATUS_LABEL[leg][l.status]}</span>
      {l.driverNote ? <span className={s.driverSub}>{l.driverNote}</span> : editable && EDIT_ICON}
    </>
  );
  return editable ? (
    <button type="button" className={s.tcCell} title={hint} onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className={s.tcCell} title={hint}>
      {inner}
    </div>
  );
}

/**
 * Quản lý vận tải > Trung chuyển — port tab "Trung chuyển" của TicketStaff gộp 2 vai trò (điều hành + phòng vé), dữ liệu theo
 * Plan/ERD_Trungchuyen: 4 tab (Tất cả / Trung chuyển đón / Rước liền / Trung chuyển trả), chọn nhiều dòng → thanh nổi
 * Hủy / Chỉ định (CHỈ khách Rước liền) / In vé trung chuyển / Gán tài xế (gán KHÔNG in vé); ô Trung chuyển (tài xế + trạng thái chặng TỰ cập nhật) và ô Phòng vé
 * (ghi chú) bấm được; nút Giờ rước, Rước liền; dòng khách Rước liền có nút "Chi tiết" (mở lại form Rước liền để xem / sửa khách còn chờ).
 * Đầu trang: một dòng giờ rước mới nhất (TC-20 dạng 3) + bảng thông báo ghi chú Phòng vé cho người có transship_assign (TC-20 dạng 1).
 * Không có chức năng hủy khách chờ (TC-10).
 * Mọi thao tác kiểm khóa riêng (ma trận ERD): view_transship (xem + ghi chú Phòng vé), transship_pickup, sell_ticket, transship_assign, print_transship_list.
 */
/** Thời gian đánh dấu (nhấp nháy) dòng vừa nhảy tới từ thông báo Phòng vé. */
const FOCUS_MS = 15_000;

export function TransshipAdminPage() {
  const canPickup = usePermission('transship_pickup');
  const canAssign = usePermission('transship_assign');
  const canSell = usePermission('sell_ticket');
  const canPrint = usePermission('print_transship_list');
  const canPrintTicket = usePermission('print_transship_ticket');
  const navigate = useNavigate();
  /** Tên phơi của vé → mở phơi của vé ở màn Đặt vé, cuộn tới và nháy viền đánh dấu vé (?focus=, không mở panel). */
  const goToTicket = (r: TransshipRow) =>
    r.tripId != null && r.ticketId != null && navigate(`${ROUTES.booking}?trip=${r.tripId}&date=${r.departDate}&focus=${r.ticketId}`);

  const [tab, setTab] = useState<TransshipTab>('all');
  const [filters, setFilters] = useState<TransshipFilters>(EMPTY_FILTERS);
  // Mặc định hôm nay (mở trang chỉ thấy khách trong ngày); '' = Tất cả ngày (người dùng tự xóa ô ngày).
  const [date, setDate] = useState(() => todayStr());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const setF = <K extends keyof TransshipFilters>(k: K, v: TransshipFilters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  // Ô tìm kiếm trên thanh trên khu Đặt vé (?q=) lọc luôn danh sách này (tên / SĐT / ghế / mã vé, bỏ qua ngày như ô Tìm kiếm của trang).
  useUrlKeyword((q) => setF('search', q));

  // Đang gõ tìm kiếm thì bỏ qua ngày (TC-13): tải tất cả ngày, lọc ngày ở frontend khi xóa ô tìm.
  const loadDate = filters.search.trim() ? '' : date;
  const rowsQ = useQuery(transshipQueries.rows(loadDate));
  const bannerQ = useQuery(transshipQueries.printBanner());
  // Thông báo Phòng vé (TC-20 dạng 1): chỉ người có transship_assign, chỉ hiện xen trong danh sách ở tab Tất cả.
  const noticesQ = useQuery(transshipQueries.notices(canAssign));
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const optionsQ = useQuery(transshipQueries.options());
  // Nạp sẵn danh sách trạm vào bộ đệm: in vé sau Chỉ định xe (printTickets) đọc số tổng đài của trạm đi / đến từ đây.
  useQuery(networkQueries.stations());
  // Xe đã Gán cho tài xế: giữ bản mới nhất ở đây để lần mở form sau không phải tải lại cả danh sách chọn.
  const [prefs, setPrefs] = useState<DriverVehiclePref[] | null>(null);
  const base = dataOr(optionsQ, { drivers: [], vehicles: [], stations: [], driverVehicles: [] });
  const options = { ...base, driverVehicles: prefs ?? base.driverVehicles };
  const ready = allLoaded(optionsQ);
  const fetched = dataOr(rowsQ, []);
  // Vé nhóm (mỗi ghế một vé) giống hệt nhau về khách / hành trình / tài xế / trạng thái / giờ in / ghi chú gộp MỘT dòng; thao tác vẫn áp cho từng vé (membersOf).
  const all = useMemo(() => mergeGroupRows(fetched), [fetched]);

  const list = useMemo(() => filterRows(all, tab, filters, date), [all, tab, filters, date]);
  const counts = useMemo(() => tabCounts(all, date), [all, date]);
  // Dòng đang đánh dấu: thông báo trỏ tới một vé, dòng hiển thị có thể là dòng gộp chứa vé đó.
  const focusRowKey = focusKey ? (list.find((r) => membersOf(r).some((m) => m.key === focusKey))?.key ?? null) : null;
  const banner = bannerQ.status === 'success' && bannerQ.data ? latestBatch([bannerQ.data]) : null;
  // Chỉ giữ lựa chọn của dòng còn hiển thị.
  const chosen = list.filter((r) => picked.has(r.key));
  // Phân trang như các trang khác; đổi tab / bộ lọc / ngày thì về trang 1. Chọn nhiều dòng giữ qua các trang, ô "Chọn tất cả" chỉ chọn trang đang xem.
  const paged = usePaged(list, JSON.stringify([tab, filters, date]));
  const items = withInserts(
    list,
    tab === 'all' && canAssign ? dataOr(noticesQ, [] as ShuttleNotice[]) : [],
    banner,
    paged.start,
    paged.start + paged.pageItems.length,
  );
  const allOn = paged.pageItems.length > 0 && paged.pageItems.every((r) => picked.has(r.key));
  const stationNames = options.stations.map((x) => x.name);

  const reload = () => {
    rowsQ.reload();
    bannerQ.reload();
    noticesQ.reload();
  };
  const done = () => {
    setDialog(null);
    setPicked(new Set());
    reload();
  };
  const open = (d: Dialog) => (ready ? setDialog(d) : showToast(NOT_READY, 'warning'));
  const toggle = (key: string, on: boolean) =>
    setPicked((p) => {
      const next = new Set(p);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const reset = () => {
    setFilters(EMPTY_FILTERS);
    setDate(todayStr());
    setPicked(new Set());
  };

  /** Nhảy tới dòng của thông báo (TC-20): bỏ lọc, sang tab của chặng rồi cuộn tới dòng. */
  const jumpTo = (rowKey: string, noticeLeg: Leg): boolean => {
    const nextTab: TransshipTab = noticeLeg === 'dropoff' ? 'dropoff' : 'all';
    // Dòng đã tải mà tab đích không hiện (khách trung chuyển chưa in vé / vé trả chưa bán) → báo rõ, không nhảy vào chỗ trống.
    const target = all.find((r) => membersOf(r).some((m) => m.key === rowKey));
    if (target && !rowInTab(target, nextTab)) {
      showToast(
        noticeLeg === 'dropoff' ? 'Khách này chưa bán vé nên chưa hiện trong danh sách.' : 'Khách này chưa in vé trung chuyển nên chưa hiện trong danh sách.',
        'warning',
      );
      return false;
    }
    setFilters(EMPTY_FILTERS);
    setDate('');
    setPicked(new Set());
    setTab(nextTab);
    setFocusKey(rowKey);
    return true;
  };
  useEffect(() => {
    if (!focusKey) return;
    const idx = list.findIndex((r) => membersOf(r).some((m) => m.key === focusKey));
    const page = idx < 0 ? paged.page : Math.floor(idx / paged.pageSize) + 1;
    if (page !== paged.page) return paged.setPage(page); // dòng ở trang khác → sang trang đó rồi mới cuộn
    if (focusRowKey) document.getElementById(`ts-${focusRowKey}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, list, paged.page, paged.pageSize]);
  // Đánh dấu dòng vừa nhảy tới trong FOCUS_MS; đếm riêng theo focusKey để danh sách tải lại không đặt lại bộ đếm.
  useEffect(() => {
    if (!focusKey) return;
    const t = window.setTimeout(() => setFocusKey(null), FOCUS_MS);
    return () => window.clearTimeout(t);
  }, [focusKey]);

  const dismissNotice = async (n: ShuttleNotice) => {
    await transshipApi.dismissNotice(n.id);
    noticesQ.reload();
  };
  const goNotice = async (n: ShuttleNotice) => {
    if (!jumpTo(n.rowKey, n.leg)) return; // không nhảy được thì giữ thông báo, không đóng
    try {
      await dismissNotice(n);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Không đóng được thông báo.', 'error');
    }
  };
  const askDismiss = (n: ShuttleNotice) =>
    setConfirm({
      title: 'Đóng thông báo',
      message: `Xóa thông báo ghi chú của khách ${n.phone || '—'}? Người khác vẫn còn thấy thông báo này.`,
      confirmLabel: 'Xóa thông báo',
      run: () => dismissNotice(n),
    });

  /* ---- thao tác trên các dòng đã chọn ---- */
  // Chỉ khách Rước liền (pickup_request) mới cần chỉ định xe; vé Trung chuyển thường đã có phơi / ghế từ lúc đặt vé — đổi thì làm ở màn Đặt vé.
  const isWalkIn = (r: TransshipRow) => r.pickupRequestId != null;
  const assign = () => {
    if (chosen.length !== 1) return showToast('Chọn đúng 1 khách để chỉ định.', 'warning');
    if (!isWalkIn(chosen[0])) return showToast('Chỉ khách Rước liền mới cần chỉ định xe — vé Trung chuyển đổi phơi / ghế ở màn Đặt vé.', 'warning');
    openAssign(chosen[0]);
  };
  // Chỉ khách Rước liền mới chỉ định / đổi chỉ định xe (= bán vé → sell_ticket). Vé Trung chuyển thường không chỉ định ở trang này.
  const canAssignRow = (r: TransshipRow) => isWalkIn(r) && canSell;
  const openAssign = (r: TransshipRow) => {
    if (!isWalkIn(r)) return showToast('Chỉ khách Rước liền mới cần chỉ định xe — vé Trung chuyển đổi phơi / ghế ở màn Đặt vé.', 'warning');
    if (!canAssignRow(r)) return showToast('Cần quyền Bán vé (sell_ticket) để chỉ định / đổi ghế.', 'warning');
    if (r.ticketStatus === 'cancelled') return showToast('Vé này đã hủy — không chỉ định lại được.', 'warning');
    open({ kind: 'assign', row: r });
  };
  const update = () => {
    if (!canAssign) return showToast('Cần quyền điều hành trung chuyển (transship_assign) để gán tài xế.', 'warning');
    if (!chosen.length) return showToast('Chọn ít nhất 1 khách.', 'warning');
    // Chặng trả chỉ có khi đã có vé (CHECK leg = dropoff → ticket_id NOT NULL); khách chờ chưa có vé thì chưa gán được ở tab trả.
    // Dòng gộp → gán cho từng vé của nó.
    // Tab Tất cả có thể lẫn khách chặng đón và chặng trả; mỗi lần gán chỉ cho một chặng.
    const legs = new Set(chosen.map((r) => legOfRow(r, tab)));
    if (legs.size > 1) return showToast('Đang chọn cả khách chặng đón và chặng trả — chọn cùng một chặng để gán tài xế.', 'warning');
    open({ kind: 'update', rows: chosen.flatMap(membersOf), leg: legOfRow(chosen[0], tab) });
  };
  const printRuoc = () => {
    if (!canPrint) return showToast('Cần quyền Giờ rước (print_transship_list).', 'warning');
    open({ kind: 'print' });
  };

  /**
   * In vé trung chuyển các khách đã chọn, theo chặng của từng dòng (dòng ở chặng trả in vé trả, còn lại in vé đón) — tách khỏi Gán tài xế nên in trước được.
   * In được rồi mới ghi giờ "In lúc" (chỉ chặng đón; in lại thì ghi giờ mới). Trình duyệt chặn cửa sổ in → không ghi giờ. Giữ lựa chọn để Gán tài xế tiếp.
   */
  const printTickets = async () => {
    if (!canPrintTicket) return showToast('Cần quyền In vé trung chuyển (print_transship_ticket).', 'warning');
    // Dòng gộp → in từng vé của nó (mỗi vé một tờ, đúng mã vé / ghế).
    const tickets = chosen.flatMap((row) => membersOf(row).map((r) => ({ r, leg: legOfRow(row, tab) })));
    const printable = tickets.flatMap(({ r, leg }) => {
      const sheet = ticketSheetOf(r, leg);
      return sheet ? [{ r, leg, sheet }] : [];
    });
    if (!printable.length) return showToast('Không có khách nào in được vé (vé đã hủy hoặc chưa có vé ở chặng trả).', 'warning');
    if (!printTransshipTickets(printable.map((x) => x.sheet)))
      return showToast('Trình duyệt chặn cửa sổ in vé trung chuyển — hãy cho phép cửa sổ bật lên cho trang này.', 'warning');
    if (printable.length < tickets.length) showToast(`${tickets.length - printable.length} vé không in được (vé đã hủy hoặc chưa có vé).`, 'warning');
    try {
      await transshipApi.markTicketsPrinted(printable.map((x) => targetOf(x.r, x.leg)));
      rowsQ.reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Đã in nhưng không ghi được giờ In lúc.', 'error');
    }
  };

  const savePrint = async (labelTime: string) => {
    await transshipApi.savePrintBatch(labelTime);
    showToast(`Đã ghi giờ rước ${labelTime}.`);
    setDialog(null);
    bannerQ.reload();
  };

  const dismissBanner = async (id: number) => {
    try {
      await transshipApi.dismissPrintBatch(id);
      bannerQ.reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Không ẩn được giờ In rước.', 'error');
    }
  };

  const renderRow = (r: TransshipRow, idx: number) => {
    const on = picked.has(r.key);
    const leg = legOfRow(r, tab);
    const lg = legOf(r, leg);
    return (
      <tr
        key={r.key}
        id={`ts-${r.key}`}
        className={cx(on && ak.selectedRow, focusRowKey === r.key && s.focused)}
        // Bấm bất kỳ thao tác nào trên dòng đang đánh dấu (tick, ô Trung chuyển, Phòng vé, mã ghế...) thì tắt đánh dấu sớm.
        onClickCapture={focusRowKey === r.key ? () => setFocusKey(null) : undefined}
      >
        <td className={ak.colStt} style={{ fontWeight: 700, color: 'var(--text-sub)' }}>
          {idx + 1}
        </td>
        <td>
          <div className={s.pax}>
            {r.pickupRequestId == null && <span className={s.typeChip}>Trung chuyển</span>}
            {membersOf(r).length > 1 && (
              <span className={s.typeChip} title={`Vé nhóm: ${membersOf(r).map((m) => m.ticketNo).join(', ')} — thao tác áp cho từng vé`}>
                {membersOf(r).length} vé
              </span>
            )}
            <span className={s.paxName}>KH: {r.customerName || '—'}</span>
            <span className={s.paxPhone}>SĐT: {r.phone || '—'}</span>
            {r.phoneExtra.length > 0 && <span className={s.paxPhone}>Phụ: {r.phoneExtra.join(', ')}</span>}
            {isWalkIn(r) && (
              <button
                type="button"
                className={cx(s.linkBtn, s.detailBtn)}
                aria-label={`Chi tiết khách rước liền ${r.customerName || r.phone || r.key}`}
                title={
                  r.ticketId != null && (printedAtOf(r, 'pickup') != null || r.ticketStatus === 'cancelled')
                    ? 'Xem thông tin vé của khách Rước liền (vé trung chuyển đã in / vé đã hủy — sửa ở màn Đặt vé)'
                    : r.ticketId != null && canPickup
                      ? 'Xem / sửa thông tin khách Rước liền (đã chỉ định xe, chưa in vé — không đổi số khách / trạm)'
                      : canPickup
                      ? 'Xem / sửa thông tin khách Rước liền'
                      : 'Xem thông tin khách Rước liền (cần quyền transship_pickup để sửa)'
                }
                onClick={() => open({ kind: 'pickupDetail', row: r })}
              >
                Chi tiết
              </button>
            )}
          </div>
        </td>
        <td>
          <Route r={r} tab={tab} />
        </td>
        <td className="center" style={{ fontWeight: 700 }}>
          {r.guestCount}
        </td>
        <td>
          {r.tripId != null && hasLiveTicket(r) && r.tripName ? (
            <button
              type="button"
              className={s.tripLink}
              title={`Mở phơi ${r.departTime} ${r.tripName} và đánh dấu vé ${membersOf(r).map((m) => m.ticketNo).join(', ')}`.replace(/\s+/g, ' ')}
              onClick={() => goToTicket(r)}
            >
              <span className={s.tripName}>{r.tripName}</span>
              {r.departTime && <span className={s.tripTime}>{r.departTime}</span>}
            </button>
          ) : (
            <span className={s.seatNone}>—</span>
          )}
        </td>
        <td className={cx('center', s.seatCol)}>{hasLiveTicket(r) && r.seatCodes.length ? r.seatCodes.join(', ') : <span className={s.seatNone}>—</span>}</td>
        <td>{r.note || '—'}</td>
        <td className={cx(s.dtCol, ak.colDate)}>
          <DateTimeCell at={r.createdAt} />
        </td>
        <td className={cx(s.dtCol, ak.colDate)}>
          <DateTimeCell at={printedAtOf(r, tab)} />
        </td>
        <td className="center">
          <DriverCell r={r} leg={leg} editable={canAssign} onClick={() => open({ kind: 'driverNote', row: r, leg })} />
        </td>
        <td className="center">
          <button
            type="button"
            className={cx(s.noteCell, lg.officeNote && s.hasNote)}
            title={
              lg.officeNoteEdit
                ? `Sửa lúc ${formatDateTime(lg.officeNoteEdit.at)}${lg.officeNoteEdit.by ? ` bởi ${lg.officeNoteEdit.by}` : ''}`
                : 'Ghi / sửa ghi chú phòng vé'
            }
            onClick={() => open({ kind: 'officeNote', row: r, leg })}
          >
            {lg.officeNote ? <span className={s.noteText}>{lg.officeNote}</span> : EDIT_ICON}
          </button>
        </td>
        <td className={ak.colCheck}>
          <input type="checkbox" aria-label={`Chọn ${r.customerName || r.key}`} checked={on} onChange={(e) => toggle(r.key, e.target.checked)} />
        </td>
      </tr>
    );
  };

  return (
    <div className={cx(chosen.length > 0 && s.withBar)}>
      <div className={s.tabsBar}>
        <SubTabs
          tabs={TRANSSHIP_TABS.map((k) => ({ key: k, label: `${TAB_LABEL[k]} (${counts[k]})` }))}
          value={tab}
          onChange={(k) => {
            setTab(k);
            setPicked(new Set());
          }}
        />
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={printRuoc}
            title={canPrint ? 'Ghi giờ rước hiện ở đầu trang' : 'Cần quyền Giờ rước (print_transship_list)'}
          >
            Giờ rước
          </button>
          <button
            type="button"
            className={cx(ak.btn, ak.btnPrimary)}
            disabled={!canPickup}
            title={canPickup ? undefined : 'Cần quyền nhập khách Rước liền (transship_pickup)'}
            onClick={() => open({ kind: 'pickup' })}
          >
            Rước liền
          </button>
        </ToolbarActions>
      </div>
      <Toolbar even>
        <FilterField label="Tìm kiếm">
          <input type="text" value={filters.search} onChange={(e) => setF('search', e.target.value)} placeholder="Tên, SĐT, số ghế..." />
        </FilterField>
        <FilterField label="Ngày">
          <DateInput value={date} onChange={(e) => setDate(e.target.value)} title="Để trống = tất cả ngày" />
        </FilterField>
        <FilterField label="Trạm đi">
          <SearchSelect
            value={filters.fromPlace}
            onChange={(v) => setF('fromPlace', v)}
            options={[{ value: '', label: 'Tất cả trạm đi' }, ...stationNames.map((x) => ({ value: x, label: x }))]}
          />
        </FilterField>
        <FilterField label="Trạm đến">
          <SearchSelect
            value={filters.toPlace}
            onChange={(v) => setF('toPlace', v)}
            options={[{ value: '', label: 'Tất cả trạm đến' }, ...stationNames.map((x) => ({ value: x, label: x }))]}
          />
        </FilterField>
        <FilterField label="Khung giờ">
          <TimeRangeField
            from={filters.timeFrom}
            to={filters.timeTo}
            onChange={(from, to) => setFilters((f) => ({ ...f, timeFrom: from, timeTo: to }))}
          />
        </FilterField>
        <FilterField label="Trạng thái">
          <SearchSelect<TransshipFilters['assigned']>
            value={filters.assigned}
            onChange={(v) => setF('assigned', v)}
            options={[
              { value: '', label: 'Tất cả trạng thái' },
              { value: 'pending', label: 'Chưa chỉ định' },
              { value: 'assigned', label: 'Đã chỉ định' },
            ]}
          />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={reset} title="Xóa mọi bộ lọc, ngày về hôm nay">
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>

      <QueryNotice
        queries={[
          { label: 'tài xế, xe và trạm', state: optionsQ, reload: optionsQ.reload },
          { label: 'giờ In rước', state: bannerQ, reload: bannerQ.reload },
          ...(canAssign ? [{ label: 'thông báo Phòng vé', state: noticesQ, reload: noticesQ.reload }] : []),
        ]}
      />

      <SectionBlock>
        <table className={cx(ak.table, s.grid)}>
          <colgroup>
            {COL_WIDTHS.map((w, i) => (
              <col key={i} style={{ width: w }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th>Khách hàng</th>
              <th>Hành trình</th>
              <th>SL</th>
              <th>Tên phơi</th>
              <th>Vị trí</th>
              <th>Ghi chú</th>
              <th>Thời gian</th>
              <th>In lúc</th>
              <th>Trung chuyển</th>
              <th>Phòng vé</th>
              <th className={ak.colCheck}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả"
                  checked={allOn}
                  disabled={!paged.pageItems.length}
                  onChange={(e) =>
                    setPicked((prev) => {
                      const next = new Set(prev);
                      paged.pageItems.forEach((r) => (e.target.checked ? next.add(r.key) : next.delete(r.key)));
                      return next;
                    })
                  }
                />
              </th>
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={rowsQ}
              onRetry={rowsQ.reload}
              colSpan={COLS}
              count={list.length}
              empty="Không có hành khách nào phù hợp với điều kiện lọc hiện tại."
            >
              {items.map((it) =>
                it.type === 'row' ? (
                  renderRow(it.row, paged.start + paged.pageItems.indexOf(it.row))
                ) : it.type === 'stamp' ? (
                  <tr key={`d${it.batch.id}`} className={s.bannerRow}>
                    <td colSpan={COLS}>
                      <span className={s.bannerText}>{bannerLabel(it.batch.labelTime)}</span>
                      {canPrint && (
                        <button
                          type="button"
                          className={s.bannerClose}
                          aria-label="Ẩn giờ In rước"
                          title="Ẩn giờ In rước (ẩn với mọi người)"
                          onClick={() => void dismissBanner(it.batch.id)}
                        >
                          &times;
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  <NoticeRow
                    key={`n${it.notice.id}`}
                    notice={it.notice}
                    colSpan={COLS}
                    onGo={() => void goNotice(it.notice)}
                    onClose={() => askDismiss(it.notice)}
                  />
                ),
              )}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>

      {chosen.length > 0 && (
        <BulkBar hint={`Đã chọn ${chosen.length} khách`}>
          <button type="button" className={ak.btn} onClick={() => setPicked(new Set())}>
            Hủy
          </button>
          {chosen.some(isWalkIn) && (
            <button
              type="button"
              className={ak.btn}
              onClick={assign}
              title={chosen.length === 1 ? 'Chỉ định phơi + ghế cho khách Rước liền này' : 'Chọn đúng 1 khách Rước liền để chỉ định'}
            >
              Chỉ định
            </button>
          )}
          <button
            type="button"
            className={ak.btn}
            onClick={() => void printTickets()}
            title={
              canPrintTicket
                ? `In vé trung chuyển ${chosen.every((r) => legOfRow(r, tab) === 'dropoff') ? 'chặng trả' : chosen.every((r) => legOfRow(r, tab) === 'pickup') ? 'chặng đón' : 'chặng đón / trả'} cho khách đã chọn (in trước khi gán tài xế cũng được)`
                : 'Cần quyền In vé trung chuyển (print_transship_ticket)'
            }
          >
            In vé trung chuyển
          </button>
          <button
            type="button"
            className={cx(ak.btn, ak.btnPrimary)}
            onClick={update}
            title={canAssign ? 'Gán / đổi / bỏ tài xế và xe (trạng thái tự cập nhật)' : 'Cần quyền điều hành trung chuyển (transship_assign)'}
          >
            Gán tài xế
          </button>
        </BulkBar>
      )}

      {confirm && <ConfirmModal request={confirm} onClose={() => setConfirm(null)} />}
      {dialog?.kind === 'assign' && <AssignModal row={dialog.row} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'update' && (
        <UpdateModal rows={dialog.rows} leg={dialog.leg} options={options} onPrefsChange={setPrefs} onClose={() => setDialog(null)} onSaved={done} />
      )}
      {dialog?.kind === 'pickup' && <PickupModal options={options} onClose={() => setDialog(null)} onSaved={done} />}
      {dialog?.kind === 'pickupDetail' && (
        <PickupModal
          options={options}
          row={dialog.row}
          canEdit={canPickup}
          onOpenTicket={hasLiveTicket(dialog.row) && dialog.row.tripId != null ? () => goToTicket(dialog.row) : undefined}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      )}
      {dialog?.kind === 'print' && <PrintRuocModal onClose={() => setDialog(null)} onConfirm={savePrint} />}

      {dialog?.kind === 'driverNote' && (
        <NoteModal
          title="Ghi chú trung chuyển"
          label="Ghi chú (tài xế / điều phối)"
          placeholder="VD: đã liên hệ khách, hẹn đón đúng giờ..."
          initial={legOf(dialog.row, dialog.leg).driverNote}
          save={async (note) => {
            // Dòng gộp: các vé đang cùng ghi chú → ghi cho từng vé.
            for (const m of membersOf(dialog.row)) await transshipApi.setDriverNote(targetOf(m, dialog.leg), note);
          }}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      )}
      {dialog?.kind === 'officeNote' && (
        <NoteModal
          title="Ghi chú phòng vé"
          label="Ghi chú trạng thái đón khách"
          placeholder="VD: khách yêu cầu gọi trước 10 phút..."
          initial={legOf(dialog.row, dialog.leg).officeNote}
          save={async (note) => {
            for (const m of membersOf(dialog.row)) await transshipApi.setOfficeNote(targetOf(m, dialog.leg), note);
          }}
          onClose={() => setDialog(null)}
          onSaved={done}
        />
      )}
    </div>
  );
}
