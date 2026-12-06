import { ACCOUNT_STATUS_LABEL, customerQueries } from '@/entities/customer';
import type { Customer, CustomerTicket, CustomerTicketStatus } from '@/entities/customer';
import { useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib';
import { AdminModal, ak, cx, SectionBlock, StateRows } from '@/shared/ui';

/** Backend chỉ trả tối đa chừng này vé gần nhất của một khách (GET /admin/customers/:id). */
const TICKET_CAP = 50;
const dash = (v: string | null | undefined) => v || '—';

const SECTIONS: ReadonlyArray<{ status: CustomerTicketStatus; title: string; empty: string; badge: string }> = [
  { status: 'hold', title: 'Vé đã đặt', empty: 'Khách không có vé đang đặt.', badge: ak.badgeBlue },
  { status: 'sold', title: 'Vé đã bán', empty: 'Khách chưa có vé đã bán.', badge: ak.badgeOn },
  { status: 'cancelled', title: 'Vé đã hủy', empty: 'Khách không có vé đã hủy.', badge: ak.badgeRed },
];

function TicketTable({ tickets, status, empty }: { tickets: CustomerTicket[]; status: CustomerTicketStatus; empty: string }) {
  const rows = tickets.filter((t) => t.status === status);
  return (
    <table className={ak.table}>
      <thead>
        <tr>
          <th className={ak.colStt}>STT</th>
          <th className={ak.colCode}>Mã vé</th>
          <th className={ak.colName}>Phơi xe</th>
          <th className={ak.colDate}>Ngày chạy</th>
          <th className={ak.colName}>Hành trình</th>
          <th className={ak.colText}>Ghế</th>
          <th className={ak.colNumber}>Tiền vé</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr>
            <td colSpan={7} className={ak.cellSub}>
              {empty}
            </td>
          </tr>
        ) : (
          rows.map((t, i) => (
            <tr key={t.ticketId}>
              <td className={ak.colStt}>{i + 1}</td>
              <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{dash(t.ticketNo)}</td>
              <td className={ak.colName}>{dash(t.tripName)}</td>
              <td className={ak.colDate}>{t.departDate ? `${formatDate(t.departDate)}${t.departTime ? ` ${t.departTime}` : ''}` : '—'}</td>
              <td className={ak.colName}>
                {dash(t.firstStop)} → {dash(t.lastStop)}
              </td>
              <td className={ak.colText}>{t.seatCodes.join(', ') || '—'}</td>
              <td className={cx(ak.num, ak.colNumber)}>{t.totalAmount ? formatMoney(t.totalAmount) : '—'}</td>
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}

/** Chi tiết một khách: thông tin chung + vé tách thành đã đặt / đã bán / đã hủy (chỉ xem). */
export function CustomerDetailModal({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const res = useQuery(customerQueries.detail(customer.id));
  const tickets = res.status === 'success' ? res.data.tickets : [];
  return (
    <AdminModal title={`${customer.code} · ${customer.fullName || 'Khách hàng'}`} xwide hideActions onClose={onClose}>
      <p className={ak.cellSub}>
        {customer.phone} · {customer.tripCount} chuyến · Đã bán {customer.soldTicketsCount} vé ({formatMoney(customer.soldAmount)}) · Đã đặt {customer.bookedTicketsCount} vé · Đã hủy {customer.cancelledTicketsCount} vé
      </p>
      <p className={ak.cellSub}>
        Tài khoản online: <b>{ACCOUNT_STATUS_LABEL[customer.account.status]}</b>
        {customer.account.registeredAt ? ` · đăng ký ${formatDateTime(customer.account.registeredAt)}` : ''}
        {customer.account.lastLoginAt ? ` · đăng nhập gần nhất ${formatDateTime(customer.account.lastLoginAt)}` : ''}
        {customer.account.status === 'locked' ? ` · lý do khóa: ${customer.account.lockedReason || '—'}` : ''}
      </p>
      {res.status !== 'success' ? (
        <table className={ak.table}>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={1} count={0} empty="">
              {null}
            </StateRows>
          </tbody>
        </table>
      ) : (
        <>
          {tickets.length >= TICKET_CAP && <p className={ak.fieldHint}>Chỉ hiển thị {TICKET_CAP} vé gần nhất của khách — số liệu ở trên vẫn tính đủ mọi vé.</p>}
          {SECTIONS.map((s) => (
            <SectionBlock key={s.status} title={s.title} count={`${tickets.filter((t) => t.status === s.status).length} vé`}>
              <TicketTable tickets={tickets} status={s.status} empty={s.empty} />
            </SectionBlock>
          ))}
        </>
      )}
    </AdminModal>
  );
}
