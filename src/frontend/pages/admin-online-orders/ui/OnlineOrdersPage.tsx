import { useState } from 'react';
import { needsAttention, ORDER_STATUS, ORDER_STATUSES, onlineOrderQueries } from '@/entities/online-order';
import type { OnlineOrder, OnlineOrderStatus } from '@/entities/online-order';
import { useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney, useDebounced, useServerPaged } from '@/shared/lib';
import { ak, cx, FilterField, Note, RowMenu, SectionBlock, StateRows, TableFooter, Toolbar, ToolbarActions } from '@/shared/ui';
import { OnlineOrderDetailModal } from './OnlineOrderDetailModal';
import { OrderStatusBadge } from './OrderStatusBadge';

const PAGE_SIZES = [20, 50, 100];
const dash = (v: string | null | undefined) => v || '—';

/**
 * Vận hành vé > Đơn thanh toán online — CHỈ ĐỌC (khóa view_online_orders): đơn khách đặt qua website, trạng thái thanh toán, các lần thử, hoàn tiền.
 * Lọc và phân trang phía server (GET /admin/online-orders). Đơn "Cần hoàn tiền" được tô đậm để nhân viên không bỏ sót.
 */
export function OnlineOrdersPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<OnlineOrderStatus | ''>('');
  const [viewing, setViewing] = useState<OnlineOrder | null>(null);
  const q = useDebounced(search);
  const ps = useServerPaged(JSON.stringify([q, status]), 20);
  const res = useQuery(onlineOrderQueries.list({ status, q }, ps));
  const items = res.status === 'success' ? res.data.items : [];
  const total = res.status === 'success' ? res.data.total : 0;
  const cols = 9;
  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã đơn, mã vé, tên, số điện thoại..." />
        </FilterField>
        <FilterField label="Trạng thái" size="grow">
          <select value={status} onChange={(e) => setStatus(e.target.value as OnlineOrderStatus | '')}>
            <option value="">Tất cả trạng thái</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS[s].label}
              </option>
            ))}
          </select>
        </FilterField>
        <ToolbarActions>
          <button
            type="button"
            className={ak.btn}
            onClick={() => {
              setSearch('');
              setStatus('');
            }}
          >
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title="Đơn thanh toán online" count={res.status === 'success' ? `${total} đơn` : undefined}>
        <table className={ak.table}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã đơn</th>
              <th className={ak.colName}>Khách hàng</th>
              <th className={ak.colName}>Phơi xe</th>
              <th className={ak.colNumber}>Số vé</th>
              <th className={ak.colNumber}>Tổng tiền</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.colDate}>Tạo lúc</th>
              <th className={ak.rowActions} aria-label="Thao tác" />
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={res}
              onRetry={res.reload}
              colSpan={cols}
              count={items.length}
              empty={search.trim() || status ? 'Không có đơn nào phù hợp.' : 'Chưa có đơn thanh toán online nào.'}
            >
              {items.map((o, i) => (
                <tr key={o.id}>
                  <td className={ak.colStt}>{(ps.page - 1) * ps.pageSize + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{o.orderCode}</td>
                  <td className={ak.colName}>
                    <div className={ak.cellStrong}>{dash(o.contactName)}</div>
                    <div className={ak.cellSub}>{dash(o.contactPhone)}</div>
                  </td>
                  <td className={ak.colName}>
                    <div className={ak.cellStrong}>{dash(o.tripName)}</div>
                    <div className={ak.cellSub}>
                      {o.departDate ? formatDate(o.departDate) : '—'} {o.departTime}
                    </div>
                  </td>
                  <td className={cx(ak.num, ak.colNumber)}>{o.ticketCount}</td>
                  <td className={cx(ak.num, ak.colNumber, ak.cellStrong)}>{formatMoney(o.totalAmount)}</td>
                  <td className={ak.colStatus}>
                    <OrderStatusBadge status={o.status} />
                    {needsAttention(o.status) && <div className={ak.cellSub}>Tiền đã về, cần hoàn khách</div>}
                    {o.status === 'awaiting_payment' && o.holdExpiresAt != null && <div className={ak.cellSub}>Giữ đến {formatDateTime(o.holdExpiresAt)}</div>}
                    {o.cancelReason && o.status !== 'paid' && <div className={ak.cellSub}>{o.cancelReason}</div>}
                  </td>
                  <td className={ak.colDate}>{o.createdAt != null ? formatDateTime(o.createdAt) : '—'}</td>
                  <td className={ak.rowActions}>
                    <RowMenu label="Thao tác" items={[{ label: 'Xem chi tiết', onClick: () => setViewing(o) }]} />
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
      {viewing && <OnlineOrderDetailModal order={viewing} onClose={() => setViewing(null)} />}
      <Note>
        Đơn do khách đặt qua website, giữ chỗ 15 phút. Thanh toán qua VNPAY, hoặc nhân viên thu tiền tại quầy ở màn Đặt vé (đơn tự chuyển "Đã thanh toán"). Đơn
        "Cần hoàn tiền" là tiền VNPAY về sau khi đơn đã đóng hoặc thu trùng; hệ thống tự gửi yêu cầu hoàn, xem tiến độ ở chi tiết đơn.
      </Note>
    </>
  );
}
