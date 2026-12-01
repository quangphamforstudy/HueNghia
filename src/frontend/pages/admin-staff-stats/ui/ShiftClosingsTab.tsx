import { useMemo, useState } from 'react';
import { closingQueries } from '@/entities/closing';
import type { StaffShiftFilters } from '@/entities/closing';
import { staffQueries } from '@/entities/staff';
import { useQuery } from '@/shared/api';
import { formatDateTime, usePaged } from '@/shared/lib';
import { ak, cx, DateInput, FilterField, SectionBlock, StateRows, TableFooter, Toolbar, ToolbarActions } from '@/shared/ui';

const NO_FILTERS: StaffShiftFilters = { from: '', to: '', stationId: '', typeCode: '' };
const MAX_ROWS = 500;
/** Lựa chọn "Admin" ở ô Loại nhân viên: gửi `type_code=admin`, backend lọc kết ca của admin gốc (không thuộc loại nhân viên nào). */
const ADMIN_TYPE = 'admin';
const COLS = 11;

const amount = (n: number) => n.toLocaleString('vi-VN');
const signed = (n: number) => (n > 0 ? `+${amount(n)}` : amount(n));

function Stamp({ at }: { at: number | null }) {
  if (at == null) return <>—</>;
  const [date = '—', time = ''] = formatDateTime(at).split(' ');
  return (
    <>
      <div>{date}</div>
      <div className={ak.cellSub}>{time}</div>
    </>
  );
}

/** Tab Lịch sử kết ca của mọi nhân viên (tổng đài, phòng vé...). */
export function ShiftClosingsTab() {
  const [filters, setFilters] = useState<StaffShiftFilters>(NO_FILTERS);
  const [search, setSearch] = useState('');
  const stationsQ = useQuery(staffQueries.stations());
  const typesQ = useQuery(staffQueries.employeeTypes());
  const stations = stationsQ.status === 'success' ? stationsQ.data : [];
  const types = typesQ.status === 'success' ? typesQ.data : [];
  const q = useQuery(closingQueries.staffShiftClosings(filters));

  const data = q.status === 'success' ? q.data : null;
  const rows = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return (data ?? []).filter((r) => !kw || `${r.employeeCode} ${r.userName}`.toLowerCase().includes(kw));
  }, [data, search]);
  const paged = usePaged(rows, JSON.stringify([search, filters]));

  const set = (patch: Partial<StaffShiftFilters>) => setFilters({ ...filters, ...patch });
  const capped = data != null && data.length >= MAX_ROWS;

  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã NV, tên nhân viên..." />
        </FilterField>
        <FilterField label="Loại nhân viên" size="select">
          <select value={filters.typeCode} onChange={(e) => set({ typeCode: e.target.value })}>
            <option value="">Tất cả loại</option>
            <option value={ADMIN_TYPE}>Admin</option>
            {types.map((t) => (
              <option key={t.id} value={t.code}>
                {t.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Trạm xe" size="select">
          <select value={filters.stationId} onChange={(e) => set({ stationId: e.target.value })}>
            <option value="">Tất cả trạm</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Từ ngày" size="date">
          <DateInput value={filters.from} onChange={(e) => set({ from: e.target.value })} />
        </FilterField>
        <FilterField label="Đến ngày" size="date">
          <DateInput value={filters.to} onChange={(e) => set({ to: e.target.value })} />
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setFilters(NO_FILTERS);
            }}
          >
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title="Lịch sử kết ca của nhân viên (đơn vị: đồng)" count={q.status === 'success' ? `${rows.length} lần kết ca${capped ? ` (tối đa ${MAX_ROWS})` : ''}` : undefined}>
        <table className={cx(ak.table, ak.dense)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th>Nhân viên</th>
              <th>Loại NV</th>
              <th>Trạm</th>
              <th>Vào ca lúc</th>
              <th>Kết lúc</th>
              <th>Bán/đặt</th>
              <th>Tiền mặt</th>
              <th>Chuyển khoản</th>
              <th>Phải nộp</th>
              <th>Chênh lệch</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={q} onRetry={q.reload} colSpan={COLS} count={rows.length} empty="Chưa có lần kết ca nào.">
              {paged.pageItems.map((r, i) => (
                <tr key={r.id} title={r.note || undefined}>
                  <td className={ak.num}>{paged.start + i + 1}</td>
                  <td className={cx(ak.center, ak.nowrap)}>
                    <div className={ak.cellStrong}>{r.userName || '—'}</div>
                    <div className={cx(ak.mono, ak.cellSub)}>{r.employeeCode || '—'}</div>
                    {r.closedOnBehalfByName && <div className={ak.cellSub}>Kết thay: {r.closedOnBehalfByName}</div>}
                  </td>
                  <td className={cx(ak.center, ak.nowrap)}>{r.employeeTypeName || 'Admin'}</td>
                  <td className={cx(ak.center, ak.nowrap)}>{r.stationName || '—'}</td>
                  <td className={cx(ak.center, ak.nowrap)}>
                    <Stamp at={r.periodFrom} />
                  </td>
                  <td className={cx(ak.center, ak.nowrap)}>
                    <Stamp at={r.closedAt} />
                    {r.isLegacy && <div className={ak.cellSub}>Bản ghi cũ</div>}
                  </td>
                  <td className={cx(ak.center, ak.mono, ak.nowrap)}>
                    {r.soldTicketCount} / {r.bookedTicketCount}
                  </td>
                  <td className={cx(ak.center, ak.mono, ak.nowrap)}>{amount(r.cashAmount)}</td>
                  <td className={cx(ak.center, ak.mono, ak.nowrap)}>{amount(r.transferAmount)}</td>
                  <td className={cx(ak.center, ak.mono, ak.nowrap)}>{amount(r.payableAmount)}</td>
                  <td className={cx(ak.center, ak.mono, ak.nowrap, r.diffAmount !== 0 && ak.textRed)}>{r.diffAmount === 0 ? 'Khớp' : signed(r.diffAmount)}</td>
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
