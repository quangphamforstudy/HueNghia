import { chargedDays, parkingApi, quote } from '@/entities/parking';
import type { ParkingTicket } from '@/entities/parking';
import { useAction } from '@/shared/api';
import { formatDateTime, formatMoney, useNow } from '@/shared/lib';
import { AdminModal, ak } from '@/shared/ui';
import styles from './ParkingPage.module.css';

/**
 * Trả xe (hộp thoại parkingCheckout của bản cũ): số ngày và số tiền tạm tính từ bảng giá đã chụp trên phiếu. Gửi kèm số ngày đang hiển thị —
 * nếu qua mốc 24 giờ trong lúc mở hộp thoại, backend trả 409 DAYS_CHANGED và số mới đã hiện sẵn để xác nhận lại. Tiền chính thức do backend tính.
 */
export function ReturnModal({ ticket, onClose, onDone }: { ticket: ParkingTicket; onClose: () => void; onDone: (returned: ParkingTicket) => void }) {
  const action = useAction();
  const now = useNow(15_000);
  const days = chargedDays(ticket.receivedAt, now);
  const fee = quote(ticket.bands, days);

  const submit = async () => {
    let done: ParkingTicket | undefined;
    if (await action.run(async () => void (done = await parkingApi.returnVehicle(ticket.code, days)))) if (done) onDone(done);
  };

  return (
    <AdminModal
      title="Trả xe"
      onClose={onClose}
      onSubmit={fee ? submit : undefined}
      submitLabel="Xác nhận trả xe"
      cancelLabel={fee ? 'Quay lại' : 'Đóng'}
      pending={action.pending}
      error={action.error ?? (fee ? null : `Bảng giá đã chụp trên phiếu không có khoảng nào phủ ${days} ngày — chưa tính được phí.`)}
    >
      <p className={styles.vehicleHead}>
        <span className={ak.mono}>{ticket.code}</span> · {ticket.vehicleType}
        {ticket.licensePlate ? ` · ${ticket.licensePlate}` : ''}
      </p>
      <dl className={styles.summary} aria-live="polite">
        <dt>Nhận xe</dt>
        <dd>{formatDateTime(ticket.receivedAt)}</dd>
        <dt>Số ngày tính phí</dt>
        <dd>{days}</dd>
        {fee && fee.discount > 0 && (
          <>
            <dt>Trước giảm</dt>
            <dd>{formatMoney(fee.subtotal)}</dd>
            <dt>Giảm giá</dt>
            <dd>{formatMoney(fee.discount)}</dd>
          </>
        )}
        {fee && (
          <>
            <dt>Phí giữ xe</dt>
            <dd>
              <strong>{formatMoney(fee.total)}</strong>
            </dd>
          </>
        )}
      </dl>
    </AdminModal>
  );
}
