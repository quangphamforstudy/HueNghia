import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePermission } from '@/entities/session';
import { bookedByLabel, CANCEL_KIND_OPTIONS, CancelKindBadge, HOUR_SLOTS, noteWithReason, PaxRoute, soldByLabel, ticketApi, ticketQueries } from '@/entities/ticket';
import type { CancelKind, HistoryFilterOptions, HistoryQuery, HistoryRow, HourSlot } from '@/entities/ticket';
import { dataOr, defineQuery, useQuery } from '@/shared/api';
import { DEFAULT_PAGE_SIZE, formatDate, formatDateTime, formatMoney, usePersistedState, useUrlKeyword } from '@/shared/lib';
import { RebookModal } from '@/features/ticket-sale';
import type { BookingPerms } from '@/features/ticket-sale';
import { ROUTES } from '@/shared/config';
import { ak, cx, showToast, TableFooter, DateInput } from '@/shared/ui';
import { CLOSE, GRID } from '@/shared/ui/icons';
import s from './HistoryPage.module.css';

const HOUR_LABEL: Record<HourSlot, string> = {
  morning: 'Sáng (00:00 - 12:00)',
  afternoon: 'Chiều (12:00 - 18:00)',
  evening: 'Tối (18:00 - 24:00)',
};
const EMPTY_FILTERS: HistoryFilterOptions = { directions: [], routes: [], staff: [], stations: [] };
/** Bản lưu khi tải lại trang chỉ dùng được nếu còn đủ kiểu của HistoryQuery (bản cũ / bị sửa → bỏ, dùng bộ lọc trống). */
const isHistoryQuery = (v: unknown): v is HistoryQuery => {
  const o = v as Partial<HistoryQuery> | null;
  return typeof o === 'object' && o !== null && typeof o.q === 'string' && typeof o.date === 'string' && typeof o.kind === 'string' && Number.isInteger(o.page) && Number.isInteger(o.pageSize);
};
const BLANK: HistoryQuery = { q: '', date: '', directionId: null, routeId: null, hour: '', staffId: '', stationId: null, kind: '', page: 1, pageSize: DEFAULT_PAGE_SIZE };
const num = (v: string) => (v ? Number(v) : null);
const opt = (v: number | null) => (v == null ? '' : String(v));

const REBOOK = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="1 4 1 10 7 10" />
    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
  </svg>
);

type Trip = { tripId: number; tripName: string; routeLabel: string; departDate: string; departTime: string };

/** Tên phơi bấm được → mở phơi đó ở màn Quản lý vé (goToTripFromHistory của bản cũ). Chỉ hiện tên; giờ chạy / ngày đi ở cột riêng. */
function TripLink({ r, title, onOpen }: { r: Trip; title?: string; onOpen: () => void }) {
  return (
    <button type="button" className={s.tripLink} title={title ?? 'Mở phơi xe'} onClick={onOpen}>
      {r.tripName || r.routeLabel || '—'}
    </button>
  );
}

/** Ô ngày / giờ như cột "Đăng nhập" ở Tài khoản: ngày một dòng (mono), giờ xuống dòng dưới nhỏ, xám. */
function DateTimeCell({ date, time }: { date: string; time: string }) {
  return (
    <div className={ak.mono}>
      <div>{date || '—'}</div>
      {time && <div className={ak.cellSub}>{time}</div>}
    </div>
  );
}
const departCell = (r: Trip) => <DateTimeCell date={formatDate(r.departDate)} time={r.departTime} />;
const actedCell = (at: number | null) => {
  const [date = '—', time = ''] = formatDateTime(at).split(' ');
  return <DateTimeCell date={date} time={time} />;
};

/**
 * Thẻ người đặt (vàng) / người bán (đỏ) hiện MÃ nhân viên (getStaffCode của bản cũ), tên + trạm ở tooltip; vé còn giữ chỗ chưa có người bán thì "—" (B34).
 * Vé đặt qua website (channel = online): cả cột người đặt lẫn người bán (khi đã bán) hiện tag xanh ngọc "Online" thay cho nhân viên (ERD_ThanhToanOnline R12).
 */
function StaffTags({ r }: { r: HistoryRow }) {
  const booked = bookedByLabel(r);
  const sold = soldByLabel(r);
  return (
    <div className={s.staffStack}>
      <span
        className={cx(s.staffTag, booked.online ? s.staffOnline : s.staffBook)}
        title={booked.online ? 'Vé đặt online qua website' : `Người đặt: ${r.bookedByName || '—'}${r.bookedStationName ? ` • ${r.bookedStationName}` : ''}`}
      >
        {booked.text || '—'}
      </span>
      {sold.text ? (
        <span className={cx(s.staffTag, sold.online ? s.staffOnline : s.staffSell)} title={sold.online ? 'Vé đặt online, thanh toán qua website' : `Người bán: ${r.soldByName || '—'}`}>
          {sold.text}
        </span>
      ) : (
        <span className={cx(s.staffTag, s.staffEmpty)}>—</span>
      )}
    </div>
  );
}

/** Ô lọc dạng select (nhãn trên, ô dưới — cùng kiểu thanh chức năng các bảng ở trang Quản lý vé). */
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
  options: Array<[string, string]>;
  all: string;
}) {
  const id = useId();
  return (
    <div className={s.tf}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{all}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </div>
  );
}

function SearchField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className={s.tf}>
      <label htmlFor={id}>Tìm kiếm</label>
      <input id={id} type="search" value={value} placeholder="Tên, SĐT, mã vé..." onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
function DateField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  return (
    <div className={s.tf}>
      <label htmlFor={id}>Ngày đi</label>
      <DateInput id={id} value={value} onChange={(e) => onChange(e.target.value)} title="Để trống = tất cả ngày" />
    </div>
  );
}

/**
 * Tab "Lịch sử" trên thanh trên (historyView + renderPassengerHistoryTable / renderPhCancelledTable của bản cũ) = lịch sử đặt / bán vé
 * của nhân viên (B34): mỗi vé còn hiệu lực một dòng (bản chụp cuối ở ticket_history, C22). Lọc, phân trang ở backend; backend giới hạn
 * theo trạm của người xem. Nút "Ghế hủy" đổi sang danh sách ghế hủy của mọi phơi. Nút "Đặt lại" (B22) mở modal Đặt lại vé.
 * Route riêng /dat-ve/lich-su trong khung màn Đặt vé (widgets/booking-layout).
 */
export function HistoryPage() {
  const canSell = usePermission('sell_ticket');
  const perms: BookingPerms = { canBook: usePermission('book_ticket') || canSell, canSell, changePrice: usePermission('change_price') };
  const navigate = useNavigate();
  /** Tên phơi bấm được → trang Quản lý vé mở đúng phơi (và vé, nếu có) — goToTripFromHistory của bản cũ. */
  const onOpenTrip = (tripId: number, departDate: string, ticketId: number | null) =>
    navigate(`${ROUTES.booking}?trip=${tripId}&date=${departDate}${ticketId != null ? `&ticket=${ticketId}` : ''}`);
  // Bộ lọc + trang + tab (Vé / Vé hủy) giữ lại khi tải lại trang (F5).
  const [f, setF] = usePersistedState<HistoryQuery>('query', BLANK, isHistoryQuery);
  const [qInput, setQInput] = useState(f.q);
  // Ô tìm kiếm trên thanh trên (?q=) lọc luôn trang này — đồng bộ vào ô tìm kiếm của trang.
  useUrlKeyword(setQInput);
  const [cancelled, setCancelled] = usePersistedState('cancelled', false, (v): v is boolean => typeof v === 'boolean');
  const [rebook, setRebook] = useState<HistoryRow | null>(null);

  // Gõ tìm kiếm: chờ người dùng ngừng gõ một chút rồi mới gọi backend.
  useEffect(() => {
    const id = window.setTimeout(() => setF((x) => (x.q === qInput ? x : { ...x, q: qInput, page: 1 })), 300);
    return () => window.clearTimeout(id);
  }, [qInput, setF]);

  const filtersQ = useQuery(ticketQueries.historyFilters());
  const opts = dataOr(filtersQ, EMPTY_FILTERS);
  // Khoá gồm chế độ + bộ lọc (kể cả trang); staleTime 0: mỗi lần mở đều tải lại, vẫn hiện ngay bản đã xem. Kết quả mang theo chế độ để không vẽ nhầm kiểu dòng.
  const listQ = useQuery(
    defineQuery({
      queryKey: ['ticket', 'historyPage', cancelled, f],
      queryFn: async ({ signal }) =>
        cancelled
          ? { mode: 'cancelled' as const, page: await ticketApi.listHistoryCancellations(f, signal) }
          : { mode: 'history' as const, page: await ticketApi.listHistory(f, signal) },
      staleTime: 0,
    }),
  );
  const data = listQ.status === 'success' && (listQ.data.mode === 'cancelled') === cancelled ? listQ.data : null;

  const upd = (patch: Partial<HistoryQuery>) => setF((x) => ({ ...x, ...patch, page: 1 }));
  const reset = () => {
    setQInput('');
    setF((x) => ({ ...BLANK, pageSize: x.pageSize }));
  };
  const routes = opts.routes.filter((r) => f.directionId == null || r.directionId === f.directionId);

  const HEAD = cancelled
    ? ['STT', 'Giờ chạy', 'Tên phơi', 'Mã vé', 'Loại vé', 'Họ và tên', 'SĐT', 'Hành trình', 'SL', 'Vị trí', 'Số tiền', 'Nguyên nhân', 'Nhân viên', 'Thời gian']
    : ['STT', 'Giờ chạy', 'Tên phơi', 'Hành khách', 'SĐT', 'Hành trình', 'SL', 'Vị trí', 'Giá vé', 'Ghi chú', 'Mã NV', 'Thời gian', ''];
  const start = (f.page - 1) * f.pageSize;

  let body: ReactNode;
  if (listQ.status === 'error') {
    body = (
      <tr>
        <td colSpan={HEAD.length} className={s.emptyCell}>
          {listQ.message}{' '}
          <button type="button" className={s.linkBtn} onClick={listQ.reload}>
            Thử lại
          </button>
        </td>
      </tr>
    );
  } else if (!data) {
    body = (
      <tr>
        <td colSpan={HEAD.length} className={s.emptyCell}>
          Đang tải lịch sử...
        </td>
      </tr>
    );
  } else if (!data.page.items.length) {
    body = (
      <tr>
        <td colSpan={HEAD.length} className={s.emptyCell}>
          <div className={s.historyEmpty}>
            {GRID}
            {cancelled ? 'Không có ghế hủy phù hợp với bộ lọc hiện tại.' : 'Không có lịch sử phù hợp với bộ lọc hiện tại.'}
          </div>
        </td>
      </tr>
    );
  } else if (data.mode === 'cancelled') {
    body = data.page.items.map((c, i) => (
      <tr key={c.id}>
        <td className={cx(s.center, s.muted)}>{start + i + 1}</td>
        <td className={s.dtCol}>{departCell(c)}</td>
        <td>
          <TripLink r={c} onOpen={() => onOpenTrip(c.tripId, c.departDate, null)} />
        </td>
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
        <td className={s.dtCol}>{actedCell(c.cancelledAt)}</td>
      </tr>
    ));
  } else {
    body = data.page.items.map((r, i) => {
      const note = noteWithReason({ note: r.note, unitPrice: r.totalAmount, zeroPriceReason: r.zeroPriceReason });
      const tip = `Biển số xe: ${r.plate || '—'} • Loại xe: ${r.vehicleTypeName || '—'} • Tài xế: ${r.driverName || '—'} • Phụ xe: ${r.helperName || '—'}`;
      return (
        <tr key={r.ticketId}>
          <td className={cx(s.center, s.muted)}>{start + i + 1}</td>
          <td className={s.dtCol}>{departCell(r)}</td>
          <td>
            <TripLink r={r} title={tip} onOpen={() => onOpenTrip(r.tripId, r.departDate, r.ticketId)} />
          </td>
          <td className={s.strong} title={r.customerName}>
            {r.customerName || '—'}
          </td>
          <td className={s.nowrap} title={r.phoneExtra.length ? `SĐT khác: ${r.phoneExtra.join(', ')}` : undefined}>
            {r.phone || '—'}
          </td>
          <td>
            <PaxRoute t={r} />
          </td>
          <td className={s.center}>{r.seatCount || '—'}</td>
          <td className={s.center} title={r.subSeatCount ? `Có ${r.subSeatCount} ghế phụ` : undefined}>
            {r.seatCodes.join(', ') || '—'}
          </td>
          <td className={s.right}>{r.totalAmount ? formatMoney(r.totalAmount) : 'Miễn phí'}</td>
          <td title={note}>{note ? <span className={s.noteClamp}>{note}</span> : <span className={s.muted}>—</span>}</td>
          <td>
            <StaffTags r={r} />
          </td>
          <td className={s.dtCol}>{actedCell(r.actedAt)}</td>
          <td className={s.center}>
            {perms.canBook && (
              <button type="button" className={s.rebookBtn} title="Đặt lại vé" aria-label={`Đặt lại vé ${r.ticketNos.join(', ')}`} onClick={() => setRebook(r)}>
                {REBOOK}
              </button>
            )}
          </td>
        </tr>
      );
    });
  }

  return (
    <div className={s.historyView}>
      <section className={s.tableView}>
        <div className={s.tableToolbar}>
          <SearchField value={qInput} onChange={setQInput} />
          <DateField value={f.date} onChange={(date) => upd({ date })} />
          <Select
            label="Hướng đi"
            value={opt(f.directionId)}
            onChange={(v) => upd({ directionId: num(v), routeId: null })}
            options={opts.directions.map((d): [string, string] => [String(d.id), d.label])}
            all="Tất cả hướng"
          />
          <Select
            label="Tuyến đường"
            value={opt(f.routeId)}
            onChange={(v) => upd({ routeId: num(v) })}
            options={routes.map((r): [string, string] => [String(r.id), r.label])}
            all="Tất cả tuyến"
          />
          <Select
            label="Khung giờ"
            value={f.hour}
            onChange={(v) => upd({ hour: v as HourSlot | '' })}
            options={HOUR_SLOTS.map((h): [string, string] => [h, HOUR_LABEL[h]])}
            all="Tất cả khung giờ"
          />
          <Select
            label="Nhân viên"
            value={f.staffId}
            onChange={(staffId) => upd({ staffId })}
            options={opts.staff.map((x): [string, string] => [x.id, x.code ? `${x.code} - ${x.name}` : x.name])}
            all="Tất cả nhân viên"
          />
          <Select
            label="Trạm"
            value={opt(f.stationId)}
            onChange={(v) => upd({ stationId: num(v) })}
            options={opts.stations.map((x): [string, string] => [String(x.id), x.name])}
            all="Tất cả trạm"
          />
          {cancelled && (
            <Select
              label="Loại vé"
              value={f.kind}
              onChange={(v) => upd({ kind: v as CancelKind })}
              options={CANCEL_KIND_OPTIONS}
              all="Tất cả loại vé"
            />
          )}
          <button type="button" className={s.clearBtn} onClick={reset}>
            Bỏ lọc
          </button>
          <button
            type="button"
            className={cx(s.pbtn, cancelled ? s.pbtnDanger : s.pbtnOutline)}
            aria-pressed={cancelled}
            onClick={() => {
              setCancelled((v) => !v);
              setF((x) => ({ ...x, page: 1 }));
            }}
          >
            {CLOSE}
            Ghế hủy
          </button>
        </div>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                {HEAD.map((h, i) => (
                  <th key={`${h}-${i}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>{body}</tbody>
          </table>
        </div>
        <TableFooter
          page={f.page}
          pageSize={f.pageSize}
          total={data ? data.page.total : 0}
          onPage={(page) => setF((x) => ({ ...x, page }))}
          onPageSize={(pageSize) => setF((x) => ({ ...x, pageSize, page: 1 }))}
        />
      </section>
      {rebook && (
        <RebookModal
          row={rebook}
          perms={perms}
          onClose={() => setRebook(null)}
          onDone={(msg) => {
            setRebook(null);
            showToast(msg);
            listQ.reload();
          }}
        />
      )}
    </div>
  );
}
