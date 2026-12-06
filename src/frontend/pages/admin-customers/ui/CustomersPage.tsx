import { useState } from 'react';
import type { ReactNode } from 'react';
import { customerQueries, LOYAL_MIN_TRIPS } from '@/entities/customer';
import type { Customer, CustomerSort } from '@/entities/customer';
import { useQuery } from '@/shared/api';
import type { QueryState } from '@/shared/api';
import { formatMoney, useDebounced, usePaged, useServerPaged } from '@/shared/lib';
import { ak, cx, FilterField, Note, RowMenu, SectionBlock, StateRows, SubTabs, TableFooter, Toolbar, ToolbarActions, DateInput } from '@/shared/ui';
import { CustomerAccountsTab } from './CustomerAccountsTab';
import { CustomerDetailModal } from './CustomerDetailModal';

type Tab = 'list' | 'frequent' | 'accounts' | 'pickup';

const TABS: ReadonlyArray<{ key: Tab; label: string }> = [
  { key: 'list', label: 'Danh sách khách hàng' },
  { key: 'frequent', label: 'Khách thường xuyên' },
  { key: 'accounts', label: 'Tài khoản khách' },
  { key: 'pickup', label: 'Khu vực hay rước khách' },
];
const PAGE_SIZES = [25, 50, 100];
const dash = (v: string | null | undefined) => v || '—';
const countLabel = (q: QueryState<unknown>, text: string) => (q.status === 'success' ? text : undefined);
const Cell = ({ main, sub }: { main: ReactNode; sub?: ReactNode }) => (
  <>
    <div className={ak.cellStrong}>{main}</div>
    {sub ? <div className={ak.cellSub}>{sub}</div> : null}
  </>
);

/** Tab Danh sách (sắp theo mã KH) và Khách thường xuyên (sắp theo số chuyến giảm dần): cùng một API, khác cột và thứ tự. */
function CustomerListTab({ sort }: { sort: CustomerSort }) {
  const frequent = sort === 'trips';
  const [search, setSearch] = useState('');
  const [viewing, setViewing] = useState<Customer | null>(null);
  const q = useDebounced(search);
  const ps = useServerPaged(JSON.stringify([q, sort]));
  const minTrips = frequent ? LOYAL_MIN_TRIPS : 0;
  const res = useQuery(customerQueries.customers({ q, sort, minTrips, account: 'all' }, ps));
  const items = res.status === 'success' ? res.data.items : [];
  const total = res.status === 'success' ? res.data.total : 0;
  const cols = 11;
  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã KH, tên, số điện thoại..." />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => setSearch('')}>
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock
        title={frequent ? `Khách thường xuyên (từ ${LOYAL_MIN_TRIPS} chuyến, xếp theo số chuyến đã đi)` : 'Danh sách khách hàng'}
        count={countLabel(res, `${total} khách hàng`)}
      >
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã KH</th>
              <th className={ak.colName}>Tên khách hàng</th>
              <th className={ak.colPhone}>Số điện thoại</th>
              {frequent ? (
                <>
                  <th className={ak.colNumber}>Số chuyến</th>
                  <th className={ak.colName}>Tuyến quen thuộc</th>
                </>
              ) : (
                <>
                  <th className={ak.colName}>Điểm đi</th>
                  <th className={ak.colName}>Điểm đến</th>
                </>
              )}
              <th className={ak.colNumber}>Vé đã bán</th>
              <th className={ak.colNumber}>Vé đã đặt</th>
              <th className={ak.colNumber}>Vé đã hủy</th>
              <th className={ak.colNumber}>Tiền vé đã bán</th>
              <th className={ak.rowActions} aria-label="Thao tác" />
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={res}
              onRetry={res.reload}
              colSpan={cols}
              count={items.length}
              empty={
                search.trim()
                  ? 'Không tìm thấy khách hàng nào phù hợp.'
                  : frequent
                    ? `Chưa có khách nào từ ${LOYAL_MIN_TRIPS} chuyến trở lên.`
                    : 'Chưa có khách hàng nào.'
              }
            >
              {items.map((c, i) => (
                <tr key={c.id}>
                  <td className={ak.colStt}>{(ps.page - 1) * ps.pageSize + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{c.code}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{dash(c.fullName)}</td>
                  <td className={cx(ak.mono, ak.colPhone)}>{c.phone}</td>
                  {frequent ? (
                    <>
                      <td className={cx(ak.num, ak.colNumber, ak.cellStrong)}>{c.tripCount}</td>
                      <td className={ak.colName}>
                        {dash(c.firstStop)} → {dash(c.lastStop)}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className={ak.colName}>
                        <Cell main={dash(c.firstStop)} />
                      </td>
                      <td className={ak.colName}>
                        <Cell main={dash(c.lastStop)} />
                      </td>
                    </>
                  )}
                  <td className={cx(ak.num, ak.colNumber)}>{c.soldTicketsCount}</td>
                  <td className={cx(ak.num, ak.colNumber)}>{c.bookedTicketsCount}</td>
                  <td className={cx(ak.num, ak.colNumber)}>{c.cancelledTicketsCount}</td>
                  <td className={cx(ak.num, ak.colNumber)}>{formatMoney(c.soldAmount)}</td>
                  <td className={ak.rowActions}>
                    <RowMenu label="Thao tác" items={[{ label: 'Xem chi tiết', onClick: () => setViewing(c) }]} />
                  </td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        {total > 0 && (
          <TableFooter page={ps.page} pageSize={ps.pageSize} total={total} pageSizes={PAGE_SIZES} onPage={ps.setPage} onPageSize={ps.setPageSize} />
        )}
      </SectionBlock>
      {viewing && <CustomerDetailModal customer={viewing} onClose={() => setViewing(null)} />}
      {frequent && (
        <Note>
          Chỉ liệt kê khách thân thiết (từ {LOYAL_MIN_TRIPS} chuyến trở lên), không liệt kê khách vãng lai. Số chuyến đếm theo vé đã đặt hoặc đã bán của cùng số
          điện thoại.
        </Note>
      )}
    </>
  );
}

/** Khu vực hay rước khách: điểm rước chọn từ danh mục (khớp chính xác) và điểm rước nhân viên gõ tay (chưa khớp danh mục). */
function PickupAreasTab() {
  const [range, setRange] = useState({ from: '', to: '' });
  const res = useQuery(customerQueries.pickupAreas(range.from, range.to));
  const matched = res.status === 'success' ? res.data.matched : [];
  const unmatched = res.status === 'success' ? res.data.unmatched : [];
  const pagedMatched = usePaged(matched, JSON.stringify(range));
  const pagedUnmatched = usePaged(unmatched, JSON.stringify(range));
  return (
    <>
      <Toolbar even>
        <FilterField label="Từ ngày (ngày chạy)" size="date">
          <DateInput value={range.from} max={range.to || undefined} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        </FilterField>
        <FilterField label="Đến ngày (ngày chạy)" size="date">
          <DateInput value={range.to} min={range.from || undefined} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        </FilterField>
        <ToolbarActions>
          <button type="button" className={ak.btn} onClick={() => setRange({ from: '', to: '' })}>
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title="Khu vực hay rước khách (chọn từ danh mục điểm dừng)" count={countLabel(res, `${matched.length} điểm dừng`)}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colName}>Trạm xe</th>
              <th className={ak.colName}>Điểm dừng</th>
              <th className={ak.colNumber}>Số lượt rước</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={4} count={matched.length} empty="Chưa có lượt rước nào chọn từ danh mục điểm dừng.">
              {pagedMatched.pageItems.map((a, i) => (
                <tr key={`${a.stationName}|${a.stopName}`}>
                  <td className={ak.colStt}>{pagedMatched.start + i + 1}</td>
                  <td className={ak.colName}>{dash(a.stationName)}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{a.stopName}</td>
                  <td className={cx(ak.num, ak.colNumber, ak.cellStrong)}>{a.pickups}</td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter
          page={pagedMatched.page}
          pageSize={pagedMatched.pageSize}
          total={pagedMatched.total}
          onPage={pagedMatched.setPage}
          onPageSize={pagedMatched.setPageSize}
        />
      </SectionBlock>
      <SectionBlock title="Chưa khớp danh mục điểm dừng (nhân viên gõ tay)" count={countLabel(res, `${unmatched.length} địa điểm`)}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colText}>Địa điểm nhân viên nhập</th>
              <th className={ak.colNumber}>Số lượt</th>
            </tr>
          </thead>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={3} count={unmatched.length} empty="Không có lượt rước nào gõ tay ngoài danh mục.">
              {pagedUnmatched.pageItems.map((u, i) => (
                <tr key={u.text}>
                  <td className={ak.colStt}>{pagedUnmatched.start + i + 1}</td>
                  <td className={ak.colText}>{u.text}</td>
                  <td className={cx(ak.num, ak.colNumber, ak.cellStrong)}>{u.pickups}</td>
                </tr>
              ))}
            </StateRows>
          </tbody>
        </table>
        <TableFooter
          page={pagedUnmatched.page}
          pageSize={pagedUnmatched.pageSize}
          total={pagedUnmatched.total}
          onPage={pagedUnmatched.setPage}
          onPageSize={pagedUnmatched.setPageSize}
        />
      </SectionBlock>
      <Note>
        Chỉ tính khách được rước (Rước đường, Trung chuyển), không tính khách tự ra trạm. Vé chọn điểm dừng từ gợi ý khi đặt vé được thống kê chính xác theo
        điểm dừng; vé cũ hoặc gõ tay nằm ở bảng "Chưa khớp", thêm điểm dừng ở Trạm xe để các lượt sau được tính.
      </Note>
    </>
  );
}

/**
 * Quản lý vận tải > Khách hàng (khóa view_customers, Plan/ERD_DatVe): danh sách khách (gán theo SĐT chính), khách thường xuyên, tài khoản đặt vé online
 * (khóa / mở / buộc đặt lại mật khẩu / đổi SĐT cần manage_customer_accounts — BACKEND_TODO C35) và khu vực hay rước khách.
 * Port từ admin-customers.js của source cũ; số liệu do backend tổng hợp từ customer + ticket.
 */
export function CustomersPage() {
  const [tab, setTab] = useState<Tab>('list');
  return (
    <>
      <SubTabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'list' && <CustomerListTab key="list" sort="code" />}
      {tab === 'frequent' && <CustomerListTab key="frequent" sort="trips" />}
      {tab === 'accounts' && <CustomerAccountsTab key="accounts" />}
      {tab === 'pickup' && <PickupAreasTab key="pickup" />}
    </>
  );
}
