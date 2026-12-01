import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { DAILY_EVENT_LABEL, dailyEventTone, MANIFEST_STATUS_LABEL, tripHistoryQueries } from '@/entities/trip-history';
import type { CancelledTrip, Departure, Paged, ReopenEvent, TripHistoryFilters } from '@/entities/trip-history';
import { useQuery } from '@/shared/api';
import type { QueryDef, QueryState } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney, toLocalDateStr, useDebounced, usePaged, useServerPaged } from '@/shared/lib';
import { ak, cx, FilterField, SectionBlock, StateRows, SubTabs, TableFooter, Toolbar, ToolbarActions, DateInput } from '@/shared/ui';

type Tab = 'depart' | 'reopen' | 'daily' | 'cancelled';

const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'depart', label: 'Lịch sử khởi hành xe' },
  { key: 'reopen', label: 'Lịch sử Re-open' },
  { key: 'daily', label: 'Phơi trong ngày' },
  { key: 'cancelled', label: 'Phơi đã hủy' },
];
const PAGE_SIZES = [25, 50, 100];
const NO_FILTERS: TripHistoryFilters = { q: '', from: '', to: '' };
const dash = (v: string | null | undefined) => v || '—';
const countLabel = (q: QueryState<unknown>, text: string) => (q.status === 'success' ? text : undefined);

const Cell = ({ main, sub }: { main: ReactNode; sub?: ReactNode }) => (
  <>
    <div className={ak.cellStrong}>{main}</div>
    {sub ? <div className={ak.cellSub}>{sub}</div> : null}
  </>
);
const dateTimeText = (date: string, time: string) => `${formatDate(date)} ${time}`.trim();

/**
 * Khung một tab danh sách phân trang ở backend (limit / offset): tìm kiếm + khoảng ngày + bảng + chân trang.
 * `query` là truy vấn (khai báo ở entity) của tab; `head` là các <th> sau cột STT; `row` vẽ một dòng.
 */
function ListTab<T>({
  title,
  unit,
  searchPlaceholder,
  dateHint,
  empty,
  cols,
  head,
  query,
  row,
}: {
  title: string;
  unit: string;
  searchPlaceholder: string;
  dateHint: string;
  empty: string;
  /** Số cột của bảng (kể cả STT) cho dòng trạng thái. */
  cols: number;
  head: ReactNode;
  query: (f: TripHistoryFilters, p: { page: number; pageSize: number }) => QueryDef<Paged<T>>;
  row: (item: T, no: number) => ReactNode;
}) {
  const [f, setF] = useState<TripHistoryFilters>(NO_FILTERS);
  const q = useDebounced(f.q);
  const ps = useServerPaged(JSON.stringify([q, f.from, f.to]));
  const res = useQuery(query({ ...f, q }, ps));
  const items = res.status === 'success' ? res.data.items : [];
  const total = res.status === 'success' ? res.data.total : 0;
  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder={searchPlaceholder} />
        </FilterField>
        <FilterField label={`Từ ngày (${dateHint})`} size="date">
          <DateInput value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </FilterField>
        <FilterField label={`Đến ngày (${dateHint})`} size="date">
          <DateInput value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => setF(NO_FILTERS)}>
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title={title} count={countLabel(res, `${total} ${unit}`)}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              {head}
            </tr>
          </thead>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={cols} count={items.length} empty={empty}>
              {items.map((it, i) => row(it, (ps.page - 1) * ps.pageSize + i + 1))}
            </StateRows>
          </tbody>
        </table>
        {total > 0 && (
          <TableFooter page={ps.page} pageSize={ps.pageSize} total={total} pageSizes={PAGE_SIZES} onPage={ps.setPage} onPageSize={ps.setPageSize} />
        )}
      </SectionBlock>
    </>
  );
}

function DepartTab() {
  return (
    <ListTab<Departure>
      title="Lịch sử khởi hành xe"
      unit="lượt khởi hành"
      searchPlaceholder="Tên phơi, biển số, tài xế, phụ xe..."
      dateHint="ngày chạy"
      empty="Chưa có lượt khởi hành nào phù hợp bộ lọc."
      cols={8}
      query={tripHistoryQueries.departures}
      head={
        <>
          <th className={ak.colName}>Tên phơi</th>
          <th className={ak.colCode}>Biển số</th>
          <th className={ak.colName}>Tài xế / Phụ xe</th>
          <th className={ak.colDate}>Giờ khởi hành thật</th>
          <th className={ak.colName}>Người khởi hành</th>
          <th className={ak.colNumber}>Vé / khách (gốc)</th>
          <th className={ak.colStatus}>Trạng thái</th>
        </>
      }
      row={(d, no) => (
        <tr key={d.tripId}>
          <td className={ak.colStt}>{no}</td>
          <td className={ak.colName}>
            <Cell main={d.tripLabel} sub={[d.routeLabel, dateTimeText(d.tripDate, d.departureTime)].filter(Boolean).join(' · ')} />
          </td>
          <td className={cx(ak.mono, ak.colCode)}>{dash(d.plate)}</td>
          <td className={ak.colName}>
            <Cell main={dash(d.driverName)} sub={d.helperName || undefined} />
          </td>
          <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(d.departedAt)}</td>
          <td className={ak.colName}>{dash(d.departedByName)}</td>
          <td className={cx(ak.num, ak.colNumber)}>
            {d.ticketCount} / {d.passengerCount}
          </td>
          <td className={ak.colStatus}>
            <span className={cx(ak.badge, d.status === 'REOPEN' ? ak.badgeRed : d.status === 'DEPARTED' ? ak.badgeBlue : ak.badgeOn)}>
              {MANIFEST_STATUS_LABEL[d.status]}
            </span>
            {d.frozenAt != null && <div className={ak.cellSub}>Đóng băng {formatDateTime(d.frozenAt)}</div>}
          </td>
        </tr>
      )}
    />
  );
}

function ReopenTab() {
  return (
    <ListTab<ReopenEvent>
      title="Lịch sử Re-open"
      unit="lượt Re-open"
      searchPlaceholder="Tên phơi, lý do, người mở..."
      dateHint="ngày mở"
      empty="Chưa có lượt Re-open nào phù hợp bộ lọc."
      cols={9}
      query={tripHistoryQueries.reopens}
      head={
        <>
          <th className={ak.colName}>Tên phơi</th>
          <th className={ak.colNumber}>Lần</th>
          <th className={ak.colName}>Người mở</th>
          <th className={ak.colText}>Lý do</th>
          <th className={ak.colDate}>Giờ mở</th>
          <th className={ak.colDate}>Giờ đóng</th>
          <th className={ak.colStatus}>Trạng thái</th>
          <th className={ak.colNumber}>Vé thêm</th>
        </>
      }
      row={(r, no) => (
        <tr key={r.id}>
          <td className={ak.colStt}>{no}</td>
          <td className={ak.colName}>
            <Cell main={r.tripLabel} />
          </td>
          <td className={cx(ak.num, ak.colNumber)}>{r.seq}</td>
          <td className={ak.colName}>{dash(r.openedByName)}</td>
          <td className={ak.colText}>{dash(r.reason)}</td>
          <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(r.openedAt)}</td>
          <td className={cx(ak.mono, ak.colDate)}>{r.closedAt != null ? formatDateTime(r.closedAt) : '—'}</td>
          <td className={ak.colStatus}>
            <span className={cx(ak.badge, r.status === 'OPEN' ? ak.badgeRed : ak.badgeOn)}>{r.status === 'OPEN' ? 'Đang mở' : 'Đã đóng'}</span>
            {r.closedByName && <div className={ak.cellSub}>Bởi {r.closedByName}</div>}
          </td>
          <td className={cx(ak.num, ak.colNumber)}>
            {r.status === 'OPEN' ? (
              '—'
            ) : (
              <Cell main={`${r.ticketsAdded} vé / ${r.passengersAdded} khách`} sub={r.amountAdded ? formatMoney(r.amountAdded) : undefined} />
            )}
          </td>
        </tr>
      )}
    />
  );
}

function CancelledTab() {
  return (
    <ListTab<CancelledTrip>
      title="Phơi đã hủy"
      unit="phơi"
      searchPlaceholder="Tên phơi, lý do hủy, người hủy..."
      dateHint="ngày chạy"
      empty="Chưa có phơi nào bị hủy phù hợp bộ lọc."
      cols={6}
      query={tripHistoryQueries.cancelled}
      head={
        <>
          <th className={ak.colName}>Tên phơi</th>
          <th className={ak.colDate}>Ngày chạy</th>
          <th className={ak.colText}>Lý do hủy</th>
          <th className={ak.colDate}>Giờ hủy</th>
          <th className={ak.colName}>Người hủy</th>
        </>
      }
      row={(t, no) => (
        <tr key={t.tripId}>
          <td className={ak.colStt}>{no}</td>
          <td className={ak.colName}>
            <Cell main={t.tripLabel} sub={t.routeLabel || undefined} />
          </td>
          <td className={cx(ak.mono, ak.colDate)}>{dateTimeText(t.tripDate, t.departureTime)}</td>
          <td className={ak.colText}>{dash(t.cancelReason)}</td>
          <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(t.cancelledAt)}</td>
          <td className={ak.colName}>{dash(t.cancelledByName)}</td>
        </tr>
      )}
    />
  );
}

/** Tab "Phơi trong ngày": toàn bộ diễn biến của MỘT ngày (tạo, sửa, khởi hành, Re-open, đóng băng, kết ca, hủy), mới nhất trước. */
function DailyTab() {
  const [date, setDate] = useState(() => toLocalDateStr(Date.now()));
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const res = useQuery(tripHistoryQueries.daily(date, q));
  const data = res.status === 'success' ? res.data : null;
  const rows = useMemo(() => [...(data ?? [])].sort((a, b) => b.occurredAt - a.occurredAt), [data]);
  const paged = usePaged(rows, JSON.stringify([date, q]));
  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tên phơi, chi tiết, nhân viên..." />
        </FilterField>
        <FilterField label="Ngày xem" size="date">
          <DateInput value={date} onChange={(e) => setDate(e.target.value)} />
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setDate(toLocalDateStr(Date.now()));
            }}
          >
            Hôm nay
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock
        title={date ? `Toàn bộ diễn biến phơi ngày ${formatDate(date)}` : 'Chọn ngày để xem diễn biến phơi'}
        count={countLabel(res, `${rows.length} sự kiện`)}
      >
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colDate}>Thời gian</th>
              <th className={ak.colName}>Tên phơi</th>
              <th className={ak.colStatus}>Sự kiện</th>
              <th className={ak.colText}>Chi tiết</th>
              <th className={ak.colName}>Nhân viên</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={6} count={rows.length} empty="Không có diễn biến phơi nào trong ngày này.">
              {paged.pageItems.map((e, i) => (
                <tr key={e.id}>
                  <td className={ak.colStt}>{paged.start + i + 1}</td>
                  <td className={cx(ak.mono, ak.colDate)}>{formatDateTime(e.occurredAt)}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{e.tripLabel}</td>
                  <td className={ak.colStatus}>
                    <span
                      className={cx(ak.badge, dailyEventTone(e.event) === 'red' ? ak.badgeRed : dailyEventTone(e.event) === 'on' ? ak.badgeOn : ak.badgeBlue)}
                    >
                      {DAILY_EVENT_LABEL[e.event]}
                    </span>
                  </td>
                  <td className={ak.colText}>{dash(e.detail)}</td>
                  <td className={ak.colName}>{dash(e.userName)}</td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter page={paged.page} pageSize={paged.pageSize} total={paged.total} onPage={paged.setPage} onPageSize={paged.setPageSize} />
      </SectionBlock>
    </>
  );
}

/**
 * Quản lý vận tải > Phòng vé — lịch sử vòng đời phơi, CHỈ ĐỌC (khóa view_trip_history, Plan/ERD_Phoi): lịch sử khởi hành xe, lịch sử Re-open, diễn biến
 * phơi trong ngày, phơi đã hủy. Port từ admin-ticket-office.js của source cũ; số liệu do backend tổng hợp từ trip_manifest, trip_reopen_event, trip, activity_logs.
 */
export function TicketOfficePage() {
  const [tab, setTab] = useState<Tab>('depart');
  return (
    <>
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'depart' && <DepartTab key="depart" />}
      {tab === 'reopen' && <ReopenTab key="reopen" />}
      {tab === 'daily' && <DailyTab key="daily" />}
      {tab === 'cancelled' && <CancelledTab key="cancelled" />}
    </>
  );
}
