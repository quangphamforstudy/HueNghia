import { useId, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { CANCEL_KIND_OPTIONS, CancelKindBadge, GUEST_TYPES, isRestorable, mergePaxRows, mergeReprints, mergeSubOrder, moveId, noteWithReason, PAX_SORTS, PaxRoute, paxRows, phonesOf, savedPaxOrder, sortPaxRows, ticketApi } from '@/entities/ticket';
import type { CancelKind, GuestType, PaxRow, PaxSort, SeatCancellation, SeatMap, Ticket, TicketReprint } from '@/entities/ticket';
import { describeError, useExclusiveAction } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney, usePaged } from '@/shared/lib';
import { ak, cx, showToast, TableFooter } from '@/shared/ui';
import { printRoadsideTickets, printTable, roadsideSheetOf } from '@/features/ticket-sale';
import { GRID, PRINT } from '@/shared/ui/icons';
import s from './BookingPage.module.css';

const GUEST_CLASS: Record<GuestType, string> = { 'Khách trạm': s.guest_tt, 'Trung chuyển': s.guest_tc, 'Rước đường': s.guest_rd };

type PaidFilter = '' | 'paid' | 'debt';
const paidMatch = (t: Ticket, f: PaidFilter) => !f || (f === 'paid' ? t.remainingAmount === 0 : t.remainingAmount > 0);
const uniq = (list: string[]) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
const tripLine = (m: SeatMap) =>
  `${m.trip.departTime} - ${m.trip.routeLabel || m.trip.name} • ${formatDate(m.trip.departDate)}${m.trip.plate ? ` • ${m.trip.plate}` : ''}`;

/** Dòng lộ trình in trên đầu danh sách: các trạm theo thứ tự đi (chưa có lộ trình thì dùng tên tuyến). */
const routeIntro = (m: SeatMap) => [`Lộ trình: ${m.routeStops.length ? m.routeStops.map((x) => x.name).join(' → ') : m.trip.routeLabel || m.trip.name}`];

/** Ô lọc dạng select của thanh chức năng (nhãn trên, ô dưới — cùng cao 36px với các nút cạnh bên). */
function Select({
  label,
  value,
  onChange,
  options,
  all,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: ReadonlyArray<string | readonly [string, string]>;
  /** Nhãn của lựa chọn "tất cả" (value rỗng); bỏ trống = không có lựa chọn này (vd ô Sắp xếp). */
  all?: string;
}) {
  const id = useId();
  return (
    <div className={s.tf}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {all != null && <option value="">{all}</option>}
        {options.map((o) => {
          const [v, l] = typeof o === 'string' ? [o, o] : o;
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
    </div>
  );
}
const PAID_OPTIONS: Array<[string, string]> = [
  ['paid', 'Đã thu đủ'],
  ['debt', 'Còn nợ'],
];
function PaidSelect({ value, onChange }: { value: PaidFilter; onChange: (v: PaidFilter) => void }) {
  return <Select label="Thanh toán" value={value} onChange={(v) => onChange(v as PaidFilter)} options={PAID_OPTIONS} all="Tất cả" />;
}
function ClearBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={s.clearBtn} onClick={onClick}>
      Bỏ lọc
    </button>
  );
}
function PrintBtn({ onClick, label = 'In danh sách', title }: { onClick: () => void; label?: string; title?: string }) {
  return (
    <button type="button" className={cx(s.pbtn, s.pbtnOutline)} onClick={onClick} title={title}>
      {PRINT}
      {label}
    </button>
  );
}
interface PagedView {
  page: number;
  pageSize: number;
  total: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
}
function Pager({ paged }: { paged: PagedView }) {
  return <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />;
}

const idOf = (r: PaxRow) => r.ticket.id;

/**
 * Sắp xếp + kéo thả cho tab Hành khách / Rước đường. Tay nắm ⋮⋮ LUÔN có ở đầu dòng: đang xếp theo kiểu nào cũng kéo được — kéo thì lấy
 * thứ tự đang hiển thị làm gốc, đổi chỗ, lưu lên server (ticket.pax_order) và chuyển sang "Thứ tự đã kéo thả". Mở tab: phơi đã có thứ tự
 * kéo thả thì hiện thứ tự đó, chưa có thì theo vị trí ghế. Thứ tự lưu cho MỌI vé của phơi — tab Rước đường chỉ đổi chỗ giữa các vé rước
 * đường với nhau (mergeSubOrder), vé khác giữ nguyên vị trí, nên hai tab luôn khớp nhau. `tab` = vé của tab đang xem (chưa lọc).
 */
function usePaxSort(map: SeatMap, tab: readonly PaxRow[], canReorder: boolean) {
  const full = useMemo(() => paxRows(map), [map]);
  const stops = map.routeStops;
  const [sort, setSort] = useState<PaxSort>(() => (savedPaxOrder(full) ? 'manual' : 'seat'));
  // Thứ tự vừa kéo — hiện ngay trong lúc lưu và cho tới khi sơ đồ ghế tải lại (khi đó pax_order đã có trong dữ liệu).
  const [draft, setDraft] = useState<{ map: SeatMap; ids: number[] } | null>(null);
  const { busy, run } = useExclusiveAction();
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const armed = useRef(false); // chỉ cho kéo khi bấm vào tay nắm ⋮⋮ (kéo chỗ khác của dòng = bôi chọn chữ như thường)

  const saved = savedPaxOrder(full);
  const manualIds = (draft?.map === map ? draft.ids : null) ?? saved ?? full.map(idOf);
  /** Thứ tự đang hiển thị của mọi vé phơi — gốc để đổi chỗ khi kéo. */
  const shown = sortPaxRows(full, sort, stops, manualIds).map(idOf);
  const canDrag = canReorder && !busy;

  const save = (next: number[]) => {
    setDraft({ map, ids: next });
    void run(async () => {
      try {
        await ticketApi.setPaxOrder(map.trip.id, next);
      } catch (e) {
        setDraft(null);
        showToast(`Không lưu được thứ tự: ${describeError(e)}`, 'error');
      }
    });
  };
  const move = (from: number, to: number) => {
    const inTab = new Set(tab.map(idOf));
    save(
      mergeSubOrder(
        shown,
        moveId(
          shown.filter((id) => inTab.has(id)),
          from,
          to,
        ),
      ),
    );
    setSort('manual');
  };
  const end = () => {
    armed.current = false;
    setDragId(null);
    setOverId(null);
  };
  /** Thuộc tính kéo thả gắn lên <tr> của vé `id`. */
  const rowDrag = (id: number) => ({
    draggable: canDrag,
    onDragStart: (e: DragEvent) => {
      if (!armed.current) return e.preventDefault();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(id));
      setDragId(id);
    },
    onDragOver: (e: DragEvent) => {
      if (dragId == null || dragId === id) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (overId !== id) setOverId(id);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      if (dragId != null && dragId !== id) move(dragId, id);
      end();
    },
    onDragEnd: end,
    dragClass: cx(dragId === id && s.dragging, overId === id && dragId != null && (shown.indexOf(dragId) < shown.indexOf(id) ? s.dropBelow : s.dropAbove)),
  });
  /** Ô tay nắm ⋮⋮ đầu dòng; bấm vào không mở vé. Không có quyền thì chỉ hiện mờ, không kéo được. */
  const handle = (
    <td
      className={cx(s.dragCell, canDrag && s.dragCellOn)}
      title={canDrag ? 'Giữ và kéo để đổi thứ tự' : undefined}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={() => (armed.current = canDrag)}
      onMouseUp={() => (armed.current = false)}
    >
      <span aria-hidden="true">⋮⋮</span>
    </td>
  );
  const toolbar = (
    <>
      <Select label="Sắp xếp theo" value={sort} onChange={(v) => setSort(v as PaxSort)} options={PAX_SORTS} />
      {busy && <span className={s.toolbarHint}>Đang lưu thứ tự…</span>}
      {sort === 'manual' && canReorder && (saved || draft?.map === map) && (
        <button type="button" className={s.clearBtn} onClick={() => save(full.map(idOf))} disabled={busy}>
          Về thứ tự ghế
        </button>
      )}
    </>
  );
  return { sort, // Sắp rồi GỘP các vé nhóm cùng thông tin thành một dòng (mergePaxRows); thứ tự kéo thả vẫn theo từng vé.
    sorted: (rows: readonly PaxRow[]) => mergePaxRows(sortPaxRows(rows, sort, stops, manualIds)), rowDrag, handle, toolbar };
}

/** Tab "Hành khách" — mỗi vé một dòng (B14); các vé NHÓM cùng thông tin gộp một dòng "Linh — A1, A2, A3" (mergePaxRows). */
export function PassengerTable({ map, canReorder, onOpen }: { map: SeatMap; canReorder: boolean; onOpen: (t: Ticket) => void }) {
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [paid, setPaid] = useState<PaidFilter>('');
  const [guest, setGuest] = useState('');
  const all = useMemo(() => paxRows(map), [map]);
  const ps = usePaxSort(map, all, canReorder);
  const rows = ps.sorted(
    all.filter((r) => (!first || r.ticket.firstStop === first) && (!last || r.ticket.lastStop === last) && paidMatch(r.ticket, paid) && (!guest || r.ticket.guestType === guest)),
  );
  const paged = usePaged(rows, JSON.stringify([map.trip.id, first, last, paid, guest, ps.sort]));
  const cells = (r: PaxRow) => [
    r.ticket.customerName || '—',
    phonesOf(r.ticket).join(', ') || '—',
    r.ticket.guestType,
    `${r.ticket.firstStop || '—'} → ${r.ticket.lastStop || '—'}`,
    r.seatCodes.length,
    r.seatCodes.join(', '),
    formatMoney(Math.min(r.ticket.paidAmount, r.ticket.totalAmount)),
    formatMoney(r.ticket.remainingAmount),
    r.ticket.hasLuggage ? r.ticket.luggageNote || 'Có' : '',
    noteWithReason(r.ticket),
  ];
  const HEAD = ['STT', 'Họ và tên', 'SĐT', 'Loại khách', 'Hành trình', 'SL', 'Vị trí', 'Đã thu', 'Còn nợ', 'Baga', 'Ghi chú'];
  return (
    <section className={s.tableView}>
      <div className={s.tableToolbar}>
        <Select label="Loại khách" value={guest} onChange={setGuest} options={GUEST_TYPES} all="Tất cả loại khách" />
        <Select label="Trạm đi" value={first} onChange={setFirst} options={uniq(all.map((r) => r.ticket.firstStop))} all="Tất cả trạm đi" />
        <Select label="Trạm đến" value={last} onChange={setLast} options={uniq(all.map((r) => r.ticket.lastStop))} all="Tất cả trạm đến" />
        <PaidSelect value={paid} onChange={setPaid} />
        <ClearBtn
          onClick={() => {
            setFirst('');
            setLast('');
            setPaid('');
            setGuest('');
          }}
        />
        {ps.toolbar}
        <div className={s.toolbarEnd}>
          <PrintBtn
            onClick={() =>
              printTable(
                'Danh sách hành khách',
                tripLine(map),
                HEAD,
                rows.map((r, i) => [i + 1, ...cells(r)]),
                routeIntro(map),
              )
            }
          />
        </div>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th className={s.dragCell} aria-label="Kéo đổi thứ tự" />
              {HEAD.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.pageItems.length ? (
              paged.pageItems.map((r, i) => {
                const c = cells(r);
                const { dragClass, ...drag } = ps.rowDrag(r.ticket.id);
                return (
                  <tr key={r.ticket.id} className={cx(s.clickRow, dragClass)} onClick={() => onOpen(r.ticket)} title="Mở thông tin vé" {...drag}>
                    {ps.handle}
                    <td className={s.center}>{paged.start + i + 1}</td>
                    <td className={s.strong}>{c[0]}</td>
                    <td>{c[1]}</td>
                    <td className={s.center}>
                      <span className={cx(s.guestTag, GUEST_CLASS[r.ticket.guestType])}>{r.ticket.guestType}</span>
                    </td>
                    <td>
                      <PaxRoute t={r.ticket} />
                    </td>
                    <td className={s.center}>{c[4]}</td>
                    <td className={s.center}>{c[5]}</td>
                    <td className={cx(s.right, s.green)}>{c[6]}</td>
                    <td className={cx(s.right, r.ticket.remainingAmount > 0 && s.red)}>{c[7]}</td>
                    <td>{c[8]}</td>
                    <td>{c[9]}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={HEAD.length + 1} className={s.emptyCell}>
                  {all.length ? 'Không có hành khách phù hợp bộ lọc.' : 'Phơi chưa có hành khách.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager paged={paged} />
    </section>
  );
}

/**
 * Tab "Rước đường" — báo cáo đọc từ vé guest_type = Rước đường (B32): mỗi vé một dòng, SL = số ghế.
 * Cột ô chọn (cuối bảng, như trang Trung chuyển): chọn khách → thanh thao tác dưới bảng có "In vé rước đường" (mỗi khách một tờ, y mẫu vé
 * trung chuyển, chọn bao nhiêu in bấy nhiêu). "In danh sách": có chọn MỘT PHẦN thì chỉ in các khách đã chọn; không chọn hoặc chọn hết thì in
 * cả danh sách đang lọc. Ô chọn ở đầu bảng chỉ chọn các dòng của trang đang xem; lựa chọn giữ qua các trang, đổi phơi thì bỏ.
 */
export function RoadsideTable({ map, canReorder, onOpen }: { map: SeatMap; canReorder: boolean; onOpen: (t: Ticket) => void }) {
  const [picked, setPicked] = useState<{ tripId: number; ids: ReadonlySet<number> }>({ tripId: map.trip.id, ids: new Set() });
  const pickedIds = picked.tripId === map.trip.id ? picked.ids : new Set<number>();
  const setPickedIds = (f: (ids: Set<number>) => void) =>
    setPicked(() => {
      const next = new Set(pickedIds);
      f(next);
      return { tripId: map.trip.id, ids: next };
    });
  const [pick, setPick] = useState('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [paid, setPaid] = useState<PaidFilter>('');
  const all = useMemo(() => paxRows(map).filter((r) => r.ticket.guestType === 'Rước đường'), [map]);
  const ps = usePaxSort(map, all, canReorder);
  const rows = ps.sorted(
    all.filter(
      (r) =>
        (!pick || r.ticket.pickupAddress === pick) &&
        (!first || r.ticket.firstStop === first) &&
        (!last || r.ticket.lastStop === last) &&
        paidMatch(r.ticket, paid),
    ),
  );
  const paged = usePaged(rows, JSON.stringify([map.trip.id, pick, first, last, paid, ps.sort]));
  // Chỉ tính các khách đã chọn còn nằm trong danh sách đang lọc (theo thứ tự đang hiển thị).
  const chosen = rows.filter((r) => pickedIds.has(r.ticket.id));
  const partial = chosen.length > 0 && chosen.length < rows.length;
  const pageAllOn = paged.pageItems.length > 0 && paged.pageItems.every((r) => pickedIds.has(r.ticket.id));
  const HEAD = ['STT', 'Họ và tên', 'SĐT', 'Trạm đi', 'Trạm đến', 'Điểm rước', 'SL', 'Số ghế', 'Thành tiền', 'Trạng thái', 'Ghi chú'];
  const printList = () => {
    const list = partial ? chosen : rows;
    if (
      !printTable(
        partial ? `Danh sách khách rước đường (đã chọn ${chosen.length}/${rows.length})` : 'Danh sách khách rước đường',
        tripLine(map),
        HEAD,
        list.map((r, i) => [i + 1, ...cells(r)]),
        routeIntro(map),
      )
    )
      showToast('Trình duyệt chặn cửa sổ in — hãy cho phép cửa sổ bật lên cho trang này.', 'warning');
  };
  const printTicketsOfChosen = () => {
    if (!chosen.length) return showToast('Chọn ít nhất 1 khách để in vé rước đường.', 'warning');
    if (!printRoadsideTickets(chosen.map((r) => roadsideSheetOf(map.trip, r.ticket, r.seatCodes.length))))
      showToast('Trình duyệt chặn cửa sổ in vé — hãy cho phép cửa sổ bật lên cho trang này.', 'warning');
  };
  const cells = (r: PaxRow) => [
    r.ticket.customerName || 'Chưa rõ',
    r.ticket.phone || 'Chưa rõ',
    r.ticket.firstStop,
    r.ticket.lastStop,
    r.ticket.pickupAddress,
    r.seatCodes.length,
    r.seatCodes.join(', '),
    formatMoney(r.ticket.totalAmount),
    r.ticket.remainingAmount === 0 ? 'Đã thu' : `Còn nợ ${formatMoney(r.ticket.remainingAmount)}`,
    noteWithReason(r.ticket),
  ];
  return (
    <section className={s.tableView}>
      <div className={s.tableToolbar}>
        <Select label="Điểm rước" value={pick} onChange={setPick} options={uniq(all.map((r) => r.ticket.pickupAddress))} all="Tất cả điểm rước" />
        <Select label="Trạm đi" value={first} onChange={setFirst} options={uniq(all.map((r) => r.ticket.firstStop))} all="Tất cả trạm đi" />
        <Select label="Trạm đến" value={last} onChange={setLast} options={uniq(all.map((r) => r.ticket.lastStop))} all="Tất cả trạm đến" />
        <PaidSelect value={paid} onChange={setPaid} />
        <ClearBtn
          onClick={() => {
            setPick('');
            setFirst('');
            setLast('');
            setPaid('');
          }}
        />
        {ps.toolbar}
        <div className={s.toolbarEnd}>
          <PrintBtn
            onClick={printList}
            label={partial ? `In danh sách (${chosen.length} khách đã chọn)` : 'In danh sách'}
            title={partial ? 'In các khách đã chọn' : 'In toàn bộ danh sách đang lọc'}
          />
        </div>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th className={s.dragCell} aria-label="Kéo đổi thứ tự" />
              {HEAD.map((h) => (
                <th key={h}>{h}</th>
              ))}
              <th className={s.checkCell}>
                <input
                  type="checkbox"
                  aria-label="Chọn tất cả khách trong trang"
                  checked={pageAllOn}
                  disabled={!paged.pageItems.length}
                  onChange={(e) => setPickedIds((ids) => paged.pageItems.forEach((r) => (e.target.checked ? ids.add(r.ticket.id) : ids.delete(r.ticket.id))))}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {paged.pageItems.length ? (
              paged.pageItems.map((r, i) => {
                const c = cells(r);
                const { dragClass, ...drag } = ps.rowDrag(r.ticket.id);
                const on = pickedIds.has(r.ticket.id);
                return (
                  <tr key={r.ticket.id} className={cx(s.clickRow, dragClass, on && s.pickedRow)} onClick={() => onOpen(r.ticket)} {...drag}>
                    {ps.handle}
                    <td className={s.center}>{paged.start + i + 1}</td>
                    <td className={s.strong}>{c[0]}</td>
                    <td>{c[1]}</td>
                    <td>{c[2]}</td>
                    <td>{c[3]}</td>
                    <td>{c[4]}</td>
                    <td className={s.center}>{c[5]}</td>
                    <td className={s.center}>{c[6]}</td>
                    <td className={s.right}>{c[7]}</td>
                    <td className={cx(s.center, r.ticket.remainingAmount === 0 ? s.green : s.red)}>{c[8]}</td>
                    <td>{c[9]}</td>
                    <td className={s.checkCell} onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${r.ticket.customerName || r.ticket.ticketNo}`}
                        checked={on}
                        onChange={(e) => setPickedIds((ids) => (e.target.checked ? ids.add(r.ticket.id) : ids.delete(r.ticket.id)))}
                      />
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={HEAD.length + 2} className={s.emptyCell}>
                  {all.length ? 'Không có khách phù hợp bộ lọc.' : 'Phơi chưa có khách rước đường.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager paged={paged} />
      {chosen.length > 0 && (
        <div className={s.sticky} role="region" aria-label="Thao tác khách rước đường đã chọn">
          <span className={s.stickyHint}>
            Đã chọn {chosen.length} khách ({chosen.reduce((n, r) => n + r.seatCodes.length, 0)} ghế)
          </span>
          <button type="button" className={cx(s.pbtn, s.pbtnOutline)} onClick={() => setPickedIds((ids) => ids.clear())}>
            Bỏ chọn
          </button>
          <button type="button" className={cx(s.pbtn, s.pbtnPrimary)} onClick={printTicketsOfChosen}>
            {PRINT}
            In vé rước đường ({chosen.length})
          </button>
        </div>
      )}
    </section>
  );
}

/** Ô ngày / giờ hai dòng (ngày trên, giờ nhỏ dưới) — như cột Thời gian của trang Lịch sử. */
function DateTimeCell({ at }: { at: number | null }) {
  const [date = '—', time = ''] = formatDateTime(at).split(' ');
  return (
    <div className={ak.mono}>
      <div>{date || '—'}</div>
      {time && <div className={ak.cellSub}>{time}</div>}
    </div>
  );
}

/**
 * Tab "Ghế hủy" — mọi dòng seat_cancellation của phơi, mới hủy trước. Trình bày giống trang Ghế hủy bên Lịch sử (cùng thứ tự cột, màu,
 * Hành trình dạng PaxRoute, Thời gian hai dòng, Nhân viên = mã NV), bỏ Giờ chạy / Tên phơi (cùng một phơi), thêm cột nút "Đặt lại":
 * dòng đặt lại được MỘT lần (vé đã bán chỉ người có quyền hủy vé đã bán).
 */
export function CancelledTable({
  map,
  canRestore,
  canRestoreSold,
  onRestore,
}: {
  map: SeatMap;
  canRestore: boolean;
  canRestoreSold: boolean;
  onRestore: (c: SeatCancellation) => void;
}) {
  const [kind, setKind] = useState<CancelKind>('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const rows = useMemo(
    () =>
      map.cancellations
        .filter((c) => (!kind || c.prevStatus === kind) && (!first || c.firstStop === first) && (!last || c.lastStop === last))
        .sort((a, b) => (b.cancelledAt ?? 0) - (a.cancelledAt ?? 0)),
    [map, kind, first, last],
  );
  const paged = usePaged(rows, `${map.trip.id}|${kind}|${first}|${last}`);
  const HEAD = ['STT', 'Mã vé', 'Loại vé', 'Họ và tên', 'SĐT', 'Hành trình', 'SL', 'Vị trí', 'Số tiền', 'Nguyên nhân', 'Nhân viên', 'Thời gian', ''];
  return (
    <section className={s.tableView}>
      <div className={s.tableToolbar}>
        <Select label="Trạm đi" value={first} onChange={setFirst} options={uniq(map.cancellations.map((c) => c.firstStop))} all="Tất cả trạm đi" />
        <Select label="Trạm đến" value={last} onChange={setLast} options={uniq(map.cancellations.map((c) => c.lastStop))} all="Tất cả trạm đến" />
        <Select label="Loại vé" value={kind} onChange={(v) => setKind(v as CancelKind)} options={CANCEL_KIND_OPTIONS} all="Tất cả loại vé" />
        <ClearBtn
          onClick={() => {
            setKind('');
            setFirst('');
            setLast('');
          }}
        />
        <div className={s.toolbarEnd}>
          <PrintBtn
            onClick={() =>
              printTable(
                'Danh sách ghế hủy',
                tripLine(map),
                HEAD.slice(0, -1),
                rows.map((c, i) => [
                  i + 1,
                  c.ticketNo || '—',
                  c.prevStatus === 'sold' ? 'Đã bán' : c.prevStatus === 'hold' ? 'Đã đặt' : '—',
                  c.customerName || '—',
                  c.phone || '—',
                  [`${c.firstStop || '—'} → ${c.lastStop || '—'}`, c.pickupAddress && `Đón: ${c.pickupAddress}`, c.dropoffAddress && `TC: ${c.dropoffAddress}`]
                    .filter(Boolean)
                    .join(' • '),
                  1,
                  c.seatCode,
                  c.unitPrice ? formatMoney(c.unitPrice) : '—',
                  c.reason || 'Không có lý do',
                  c.cancelledByCode || c.cancelledByName || '—',
                  formatDateTime(c.cancelledAt),
                ]),
              )
            }
          />
        </div>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              {HEAD.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.pageItems.length ? (
              paged.pageItems.map((c, i) => (
                <tr key={c.id}>
                  <td className={cx(s.center, s.muted)}>{paged.start + i + 1}</td>
                  <td className={cx(s.center, s.nowrap)}>{c.ticketNo || '—'}</td>
                  <td className={s.center}>
                    <CancelKindBadge status={c.prevStatus} />
                  </td>
                  <td className={s.strong}>{c.customerName || '—'}</td>
                  <td className={s.nowrap}>{c.phone || '—'}</td>
                  <td>
                    <PaxRoute t={c} />
                  </td>
                  <td className={s.center}>1</td>
                  <td className={cx(s.center, s.red)}>{c.seatCode}</td>
                  <td className={cx(s.right, s.strong)}>{c.unitPrice ? formatMoney(c.unitPrice) : '—'}</td>
                  <td className={s.red}>{c.reason || 'Không có lý do'}</td>
                  <td className={s.center} title={c.cancelledByName || undefined}>
                    {c.cancelledByCode || c.cancelledByName || '—'}
                  </td>
                  <td className={s.dtCol}>
                    <DateTimeCell at={c.cancelledAt} />
                  </td>
                  <td className={cx(s.center, s.nowrap)}>
                    {c.restoredTicketNo ? (
                      <span className={s.muted} title={`Đã đặt lại thành vé ${c.restoredTicketNo}`}>
                        Đã đặt lại
                      </span>
                    ) : isRestorable(c, canRestoreSold) && canRestore ? (
                      <button type="button" className={s.rowBtn} onClick={() => onRestore(c)}>
                        Đặt lại
                      </button>
                    ) : (
                      <span className={s.muted} title={c.prevStatus === 'sold' && !c.restoredTicketNo ? 'Vé đã bán: cần quyền Hủy vé đã bán để đặt lại.' : undefined}>
                        —
                      </span>
                    )}
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={HEAD.length} className={s.emptyCell}>
                  <div className={s.historyEmpty}>
                    {GRID}
                    {kind || first || last ? 'Không có ghế hủy phù hợp với bộ lọc.' : 'Phơi chưa có ghế hủy.'}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager paged={paged} />
    </section>
  );
}

/**
 * Tab "In lại vé" — mỗi LẦN in lại vé đã bán một dòng, mới nhất trước; lý do do người in nhập (bắt buộc). Backend ghi mỗi vé một dòng (ticket_reprint) nên
 * các vé của cùng một lần bấm được gom lại (mergeReprints): in lại 3 ghế hiện một dòng "A1, A2, A3".
 */
export function ReprintTable({ map }: { map: SeatMap }) {
  const rows = useMemo(() => mergeReprints(map.reprints), [map.reprints]);
  const paged = usePaged(rows, String(map.trip.id));
  const HEAD = ['STT', 'Thời gian in', 'Mã vé', 'Vị trí', 'Họ và tên', 'SĐT', 'Chặng đi', 'Lý do in lại', 'Người in'];
  const cells = (r: TicketReprint) => [
    formatDateTime(r.printedAt),
    r.ticketNo,
    r.seatCodes.join(', '),
    r.customerName || '—',
    r.phone || '—',
    `${r.firstStop || '—'} → ${r.lastStop || '—'}`,
    r.reason || '—',
    r.printedByCode || r.printedByName || '—',
  ];
  return (
    <section className={s.tableView}>
      <div className={s.tableToolbar}>
        <span className={s.toolbarHint}>Các lần in lại vé đã bán của phơi — mỗi lần in lại phải nhập lý do.</span>
        <div className={s.toolbarEnd}>
          <PrintBtn
            onClick={() =>
              printTable(
                'Danh sách in lại vé',
                tripLine(map),
                HEAD,
                rows.map((r, i) => [i + 1, ...cells(r)]),
              )
            }
          />
        </div>
      </div>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              {HEAD.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paged.pageItems.length ? (
              paged.pageItems.map((r, i) => {
                const c = cells(r);
                return (
                  <tr key={r.id}>
                    <td className={s.center}>{paged.start + i + 1}</td>
                    <td className={s.center}>{c[0]}</td>
                    <td className={s.center}>{c[1]}</td>
                    <td className={cx(s.center, s.strong)}>{c[2]}</td>
                    <td>{c[3]}</td>
                    <td>{c[4]}</td>
                    <td>{c[5]}</td>
                    <td>{c[6]}</td>
                    <td className={s.center} title={r.printedByName || undefined}>
                      {c[7]}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={HEAD.length} className={s.emptyCell}>
                  Phơi chưa có lần in lại vé nào.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager paged={paged} />
    </section>
  );
}
