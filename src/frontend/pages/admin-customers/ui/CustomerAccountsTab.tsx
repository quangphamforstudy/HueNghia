import { useState } from 'react';
import { ACCOUNT_FILTER_OPTIONS, ACCOUNT_STATUS_LABEL, customerQueries } from '@/entities/customer';
import type { AccountFilter, AccountStatus, Customer } from '@/entities/customer';
import { usePermission } from '@/entities/session';
import { ChangePhoneModal, ConfirmAccountModal, LockAccountModal } from '@/features/manage-customer-account';
import { useQuery } from '@/shared/api';
import { formatDateTime, useDebounced, useServerPaged } from '@/shared/lib';
import { ak, cx, FilterField, Note, RowMenu, SectionBlock, StateRows, TableFooter, Toolbar, ToolbarActions } from '@/shared/ui';
import type { RowMenuItem } from '@/shared/ui';
import { CustomerDetailModal } from './CustomerDetailModal';

const PAGE_SIZES = [25, 50, 100];
const BADGE: Record<AccountStatus, string> = { none: ak.badgeOff, active: ak.badgeOn, locked: ak.badgeRed };
type Action = { kind: 'lock' | 'unlock' | 'forceReset' | 'phone'; customer: Customer };

/**
 * Tab "Tài khoản khách": khách đã đăng ký tài khoản đặt vé online (BACKEND_TODO C35). Xem dùng khóa view_customers; khóa / mở khóa, buộc đặt lại mật khẩu
 * và đổi SĐT cần thêm manage_customer_accounts (không có khóa này thì menu chỉ còn "Xem chi tiết").
 */
export function CustomerAccountsTab() {
  const canManage = usePermission('manage_customer_accounts');
  const [search, setSearch] = useState('');
  const [account, setAccount] = useState<AccountFilter>('has');
  const [viewing, setViewing] = useState<Customer | null>(null);
  const [acting, setActing] = useState<Action | null>(null);
  const q = useDebounced(search);
  const ps = useServerPaged(JSON.stringify([q, account]));
  const res = useQuery(customerQueries.customers({ q, sort: 'code', minTrips: 0, account }, ps));
  const items = res.status === 'success' ? res.data.items : [];
  const total = res.status === 'success' ? res.data.total : 0;
  const done = () => {
    setActing(null);
    res.reload();
  };

  const menu = (c: Customer): RowMenuItem[] => [
    { label: 'Xem chi tiết', onClick: () => setViewing(c) },
    ...(canManage
      ? [
          c.account.status === 'locked'
            ? { label: 'Mở khóa tài khoản', onClick: () => setActing({ kind: 'unlock', customer: c }) }
            : { label: 'Khóa tài khoản', danger: true, onClick: () => setActing({ kind: 'lock', customer: c }) },
          { label: 'Buộc đặt lại mật khẩu', onClick: () => setActing({ kind: 'forceReset', customer: c }) },
          { label: 'Đổi số điện thoại', onClick: () => setActing({ kind: 'phone', customer: c }) },
        ]
      : []),
  ];

  return (
    <>
      <Toolbar even>
        <FilterField label="Tìm kiếm" size="search">
          <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Mã KH, tên, số điện thoại..." />
        </FilterField>
        <FilterField label="Tài khoản" size="grow">
          <select value={account} onChange={(e) => setAccount(e.target.value as AccountFilter)}>
            {ACCOUNT_FILTER_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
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
              setAccount('has');
            }}
          >
            Đặt lại
          </button>
        </ToolbarActions>
      </Toolbar>
      <SectionBlock title="Tài khoản khách hàng (đặt vé online)" count={res.status === 'success' ? `${total} tài khoản` : undefined}>
        <table className={cx(ak.table, ak.dense)}>
          <thead>
            <tr>
              <th className={ak.colStt}>STT</th>
              <th className={ak.colCode}>Mã KH</th>
              <th className={ak.colName}>Tên khách hàng</th>
              <th className={ak.colPhone}>Số điện thoại</th>
              <th className={ak.colStatus}>Trạng thái</th>
              <th className={ak.colDate}>Đăng ký lúc</th>
              <th className={ak.colDate}>Đăng nhập gần nhất</th>
              <th className={ak.colName}>Lý do khóa</th>
              <th className={ak.rowActions} aria-label="Thao tác" />
            </tr>
          </thead>
          <tbody>
            <StateRows
              state={res}
              onRetry={res.reload}
              colSpan={9}
              count={items.length}
              empty={
                search.trim()
                  ? 'Không tìm thấy tài khoản nào phù hợp.'
                  : account === 'locked'
                    ? 'Không có tài khoản nào đang bị khóa.'
                    : 'Chưa có khách nào đăng ký tài khoản.'
              }
            >
              {items.map((c, i) => (
                <tr key={c.id}>
                  <td className={ak.colStt}>{(ps.page - 1) * ps.pageSize + i + 1}</td>
                  <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{c.code}</td>
                  <td className={cx(ak.cellStrong, ak.colName)}>{c.fullName || '—'}</td>
                  <td className={cx(ak.mono, ak.colPhone)}>{c.phone}</td>
                  <td className={ak.colStatus}>
                    <span className={cx(ak.badge, BADGE[c.account.status])}>{ACCOUNT_STATUS_LABEL[c.account.status]}</span>
                  </td>
                  <td className={ak.colDate}>{c.account.registeredAt ? formatDateTime(c.account.registeredAt) : '—'}</td>
                  <td className={ak.colDate}>{c.account.lastLoginAt ? formatDateTime(c.account.lastLoginAt) : 'Chưa đăng nhập'}</td>
                  <td className={ak.colName}>{c.account.status === 'locked' ? c.account.lockedReason || '—' : '—'}</td>
                  <td className={ak.rowActions}>
                    <RowMenu label="Thao tác" items={menu(c)} />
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
      <Note>
        Khách đăng ký bằng số điện thoại có Zalo (mã xác thực gửi qua Zalo), đăng nhập bằng mật khẩu. Khóa tài khoản chỉ chặn đăng nhập và đặt vé mới — vé đã
        mua vẫn có hiệu lực. Khách mất số thì dùng "Đổi số điện thoại" sau khi xác minh qua hotline.
      </Note>
      {viewing && <CustomerDetailModal customer={viewing} onClose={() => setViewing(null)} />}
      {acting?.kind === 'lock' && <LockAccountModal customer={acting.customer} onClose={() => setActing(null)} onDone={done} />}
      {acting && (acting.kind === 'unlock' || acting.kind === 'forceReset') && (
        <ConfirmAccountModal kind={acting.kind} customer={acting.customer} onClose={() => setActing(null)} onDone={done} />
      )}
      {acting?.kind === 'phone' && <ChangePhoneModal customer={acting.customer} onClose={() => setActing(null)} onDone={done} />}
    </>
  );
}
