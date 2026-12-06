import { dispositionLabel, onlineOrderQueries, refundOriginLabel, refundStatusLabel, txnStatusLabel } from '@/entities/online-order';
import type { OnlineOrder, OnlineOrderDetail } from '@/entities/online-order';
import { useQuery } from '@/shared/api';
import { formatDate, formatDateTime, formatMoney } from '@/shared/lib';
import { AdminModal, ak, cx, SectionBlock, StateRows } from '@/shared/ui';
import { OrderStatusBadge } from './OrderStatusBadge';

const dash = (v: string | null | undefined) => v || '—';
const at = (ms: number | null) => (ms == null ? '—' : formatDateTime(ms));

function Info({ d }: { d: OnlineOrderDetail }) {
  const route = [
    d.pickupName,
    d.shuttlePickupName && `TC đón: ${d.shuttlePickupName}`,
    d.shuttleDropoffName && `TC trả: ${d.shuttleDropoffName}`,
    d.dropoffName,
  ].filter(Boolean);
  return (
    <>
      <p className={ak.cellSub}>
        {dash(d.contactName)} · {dash(d.contactPhone)}
        {d.contactEmail ? ` · ${d.contactEmail}` : ''} · IP {dash(d.clientIp)}
      </p>
      <p className={ak.cellSub}>
        Phơi {dash(d.trip.name)} · {d.trip.departDate ? formatDate(d.trip.departDate) : '—'} {d.trip.departTime} · {route.join(' → ') || '—'}
      </p>
      <p className={ak.cellSub}>
        Tạo {at(d.createdAt)} · Thanh toán {at(d.paidAt)} · Đóng {at(d.closedAt)}
        {d.cancelReason ? ` · Lý do: ${d.cancelReason}` : ''}
      </p>
    </>
  );
}

/** Chi tiết một đơn: vé, các lần thử thanh toán (kèm hoàn tiền), sự kiện IPN và nhật ký gọi cổng (chỉ xem, không hiển thị nội dung gói tin). */
export function OnlineOrderDetailModal({ order, onClose }: { order: OnlineOrder; onClose: () => void }) {
  const res = useQuery(onlineOrderQueries.detail(order.id));
  const d = res.status === 'success' ? res.data : null;
  return (
    <AdminModal title={`Đơn ${order.orderCode}`} xwide hideActions onClose={onClose}>
      <p>
        <OrderStatusBadge status={d?.status ?? order.status} /> <b>{formatMoney(d?.totalAmount ?? order.totalAmount)}</b>
      </p>
      {!d ? (
        <table className={ak.table}>
          <tbody>
            <StateRows state={res} onRetry={res.reload} colSpan={1} count={0} empty="">
              {null}
            </StateRows>
          </tbody>
        </table>
      ) : (
        <>
          <Info d={d} />
          <SectionBlock title="Vé của đơn" count={`${d.tickets.length} vé`}>
            <table className={ak.table}>
              <thead>
                <tr>
                  <th className={ak.colCode}>Mã vé</th>
                  <th className={ak.colText}>Ghế</th>
                  <th className={ak.colName}>Hành trình</th>
                  <th className={ak.colNumber}>Giá vé</th>
                  <th className={ak.colStatus}>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {d.tickets.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={ak.cellSub}>
                      Đơn không có vé.
                    </td>
                  </tr>
                ) : (
                  d.tickets.map((t) => (
                    <tr key={t.ticketId}>
                      <td className={cx(ak.mono, ak.cellStrong, ak.colCode)}>{dash(t.ticketNo)}</td>
                      <td className={ak.colText}>{t.seatCodes.join(', ') || '—'}</td>
                      <td className={ak.colName}>
                        {dash(t.pickupName)} → {dash(t.dropoffName)}
                      </td>
                      <td className={cx(ak.num, ak.colNumber)}>{formatMoney(t.unitPrice)}</td>
                      <td className={ak.colStatus}>
                        {t.status}
                        {t.holdExpiresAt != null && t.status === 'hold' && <div className={ak.cellSub}>Giữ đến {formatDateTime(t.holdExpiresAt)}</div>}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </SectionBlock>
          <SectionBlock title="Các lần thanh toán" count={`${d.transactions.length} lần`}>
            <table className={ak.table}>
              <thead>
                <tr>
                  <th className={ak.colCode}>Mã tham chiếu</th>
                  <th className={ak.colNumber}>Số tiền</th>
                  <th className={ak.colStatus}>Trạng thái</th>
                  <th className={ak.colName}>Ghi nhận</th>
                  <th className={ak.colName}>Hoàn tiền</th>
                </tr>
              </thead>
              <tbody>
                {d.transactions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className={ak.cellSub}>
                      Khách chưa sang cổng thanh toán lần nào.
                    </td>
                  </tr>
                ) : (
                  d.transactions.map((t) => (
                    <tr key={t.id}>
                      <td className={cx(ak.mono, ak.colCode)}>
                        <div className={ak.cellStrong}>{t.merchantRef}</div>
                        <div className={ak.cellSub}>{t.providerTransNo ? `VNPAY ${t.providerTransNo}` : `Tạo ${at(t.createdAt)}`}</div>
                      </td>
                      <td className={cx(ak.num, ak.colNumber)}>{formatMoney(t.amount)}</td>
                      <td className={ak.colStatus}>
                        {txnStatusLabel(t.status)}
                        {t.failureCode && (
                          <div className={ak.cellSub}>
                            Lỗi {t.failureCode}
                            {t.failureMessage ? `: ${t.failureMessage}` : ''}
                          </div>
                        )}
                        {t.confirmedAt != null && <div className={ak.cellSub}>Xác nhận {at(t.confirmedAt)}</div>}
                      </td>
                      <td className={ak.colName}>{dispositionLabel(t.disposition) || '—'}</td>
                      <td className={ak.colName}>
                        {t.refund ? (
                          <>
                            <div className={ak.cellStrong}>
                              {formatMoney(t.refund.amount)} · {refundStatusLabel(t.refund.status)}
                            </div>
                            <div className={ak.cellSub}>
                              {refundOriginLabel(t.refund.origin)}
                              {t.refund.completedAt != null ? ` · xong ${at(t.refund.completedAt)}` : ` · yêu cầu ${at(t.refund.requestedAt)}`}
                            </div>
                            {t.refund.failureMessage && <div className={ak.cellSub}>{t.refund.failureMessage}</div>}
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </SectionBlock>
          <SectionBlock title="Sự kiện từ cổng (IPN)" count={`${d.webhookEvents.length} sự kiện`}>
            <table className={ak.table}>
              <thead>
                <tr>
                  <th className={ak.colDate}>Nhận lúc</th>
                  <th className={ak.colStatus}>Chữ ký</th>
                  <th className={ak.colStatus}>Kết quả</th>
                  <th className={ak.colText}>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {d.webhookEvents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className={ak.cellSub}>
                      Chưa nhận sự kiện nào từ cổng.
                    </td>
                  </tr>
                ) : (
                  d.webhookEvents.map((w) => (
                    <tr key={w.id}>
                      <td className={ak.colDate}>{at(w.receivedAt)}</td>
                      <td className={ak.colStatus}>{w.signatureValid ? 'Hợp lệ' : 'Sai chữ ký'}</td>
                      <td className={ak.colStatus}>{w.result}</td>
                      <td className={ak.colText}>{dash(w.errorText)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </SectionBlock>
          <SectionBlock title="Nhật ký gọi cổng" count={`${d.apiLogs.length} lần gọi`}>
            <table className={ak.table}>
              <thead>
                <tr>
                  <th className={ak.colDate}>Lúc</th>
                  <th className={ak.colText}>Thao tác</th>
                  <th className={ak.colStatus}>Kết quả</th>
                  <th className={ak.colNumber}>HTTP</th>
                  <th className={ak.colNumber}>Thời gian (ms)</th>
                  <th className={ak.colText}>Ghi chú</th>
                </tr>
              </thead>
              <tbody>
                {d.apiLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={ak.cellSub}>
                      Chưa có lần gọi cổng nào.
                    </td>
                  </tr>
                ) : (
                  d.apiLogs.map((l) => (
                    <tr key={l.id}>
                      <td className={ak.colDate}>{at(l.createdAt)}</td>
                      <td className={ak.colText}>{l.operation}</td>
                      <td className={ak.colStatus}>{l.result}</td>
                      <td className={cx(ak.num, ak.colNumber)}>{l.httpStatus ?? '—'}</td>
                      <td className={cx(ak.num, ak.colNumber)}>{l.durationMs ?? '—'}</td>
                      <td className={ak.colText}>{dash(l.errorText)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </SectionBlock>
        </>
      )}
    </AdminModal>
  );
}
