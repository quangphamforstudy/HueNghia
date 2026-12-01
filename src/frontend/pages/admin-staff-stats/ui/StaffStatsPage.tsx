import { useMemo, useState } from 'react';
import { regionKeysOf, regionLabel, staffQueries } from '@/entities/staff';
import { useQuery } from '@/shared/api';
import { usePaged } from '@/shared/lib';
import type { QueryState } from '@/shared/api';
import { ak, cx, FilterField, SectionBlock, StateRows, SubTabs, TableFooter, Toolbar, ToolbarActions, DateInput } from '@/shared/ui';
import { tripCountsQuery } from '../api/staffStatsApi';
import type { TripFilters } from '../api/staffStatsApi';
import { ShiftClosingsTab } from './ShiftClosingsTab';

type Tab = 'driver' | 'helper' | 'shift';

const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'driver', label: 'Chuyến tài xế' },
  { key: 'helper', label: 'Chuyến phụ xe' },
  { key: 'shift', label: 'Lịch sử kết ca' },
];

type Filters = TripFilters;
const NO_FILTERS: Filters = { from: '', to: '', region: '', station: '' };

const countLabel = (q: QueryState<unknown>, text: string) => (q.status === 'success' ? text : undefined);

function DateFields({ value, onChange }: { value: Filters; onChange: (v: Filters) => void }) {
  return (
    <>
      <FilterField label="Từ ngày" size="date">
        <DateInput value={value.from} onChange={(e) => onChange({ ...value, from: e.target.value })} />
      </FilterField>
      <FilterField label="Đến ngày" size="date">
        <DateInput value={value.to} onChange={(e) => onChange({ ...value, to: e.target.value })} />
      </FilterField>
    </>
  );
}

/** Tab Chuyến tài xế / Chuyến phụ xe. */
function TripsTab({ kind }: { kind: 'driver' | 'helper' }) {
  const [dates, setDates] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState('');
  const stationsQ = useQuery(staffQueries.stations());
  const stations = stationsQ.status === 'success' ? stationsQ.data : [];
  const q = useQuery(tripCountsQuery(kind, dates));

  // Phụ thuộc q.data (giữ tham chiếu tới khi tải lại), không phải q — object mới mỗi lần render làm useMemo vô tác dụng.
  const data = q.status === 'success' ? q.data : null;
  const rows = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return (data ?? [])
      .filter((r) => !kw || `${r.employeeCode} ${r.fullName} ${r.phoneNumber}`.toLowerCase().includes(kw))
      .sort((a, b) => b.lineTrips + b.shuttleLegs - (a.lineTrips + a.shuttleLegs));
  }, [data, search]);
  // Phân trang phía frontend (đổi bộ lọc → về trang 1).
  const paged = usePaged(rows, JSON.stringify([search, dates.from, dates.to, dates.region, dates.station]));

  const isDriver = kind === 'driver';
  const cols = isDriver ? 7 : 5;
  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã NV, tên, SĐT..." />
        </FilterField>
        <FilterField label="Khu vực" size="select">
          <select value={dates.region} onChange={(e) => setDates({ ...dates, region: e.target.value })}>
            <option value="">Tất cả khu vực</option>
            {regionKeysOf(stations).map((r) => (
              <option key={r} value={r}>
                {regionLabel(stations, r)}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Trạm xe" size="select">
          <select value={dates.station} onChange={(e) => setDates({ ...dates, station: e.target.value })}>
            <option value="">Tất cả trạm</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FilterField>
        <DateFields value={dates} onChange={setDates} />
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setDates(NO_FILTERS);
            }}
          >
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock
        title={isDriver ? 'Thống kê chuyến của tài xế' : 'Thống kê chuyến của phụ xe'}
        count={countLabel(q, `${rows.length} ${isDriver ? 'tài xế' : 'phụ xe'}`)}
      >
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã NV</th>
              <th className={ak.colName}>{isDriver ? 'Tên tài xế' : 'Tên phụ xe'}</th>
              <th className={ak.colPhone}>SĐT</th>
              <th className={cx(ak.colNumber, ak.thWrap)}>Số phơi xe đã chạy</th>
              {isDriver && <th className={cx(ak.colNumber, ak.thWrap)}>Số lượt trung chuyển đã nhận</th>}
              {isDriver && <th className={ak.colNumber}>Tổng cộng</th>}
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={q}
              onRetry={q.reload}
              colSpan={cols}
              count={rows.length}
              empty={isDriver ? 'Chưa có dữ liệu chuyến của tài xế.' : 'Chưa có dữ liệu chuyến của phụ xe.'}
            >
              {paged.pageItems.map((r, i) => (
                <tr key={r.employeeId}>
                  <td className={ak.num}>{paged.start + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{r.employeeCode}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{r.fullName}</td>
                  <td className={cx(ak.mono, ak.colPhone)}>{r.phoneNumber || '—'}</td>
                  <td className={cx(ak.num, !isDriver && ak.textRed)}>{r.lineTrips}</td>
                  {isDriver && <td className={ak.num}>{r.shuttleLegs}</td>}
                  {isDriver && <td className={cx(ak.num, ak.textRed)}>{r.lineTrips + r.shuttleLegs}</td>}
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

/** Nhân sự > Thống kê nhân sự: chuyến tài xế (xe tuyến + trung chuyển), chuyến phụ xe (xe tuyến), lịch sử kết ca của mọi nhân viên. Số liệu do backend tổng hợp. */
export function StaffStatsPage() {
  const [tab, setTab] = useState<Tab>('driver');
  return (
    <>
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'driver' && <TripsTab key="driver" kind="driver" />}
      {tab === 'helper' && <TripsTab key="helper" kind="helper" />}
      {tab === 'shift' && <ShiftClosingsTab />}
    </>
  );
}
