import { storefrontApi } from '@/entities/storefront';
import type { PaymentOrder } from '@/entities/storefront';
import { useAction } from '@/shared/api';
import { Button } from '@/shared/ui';
import { payAndRedirect } from '../model/payAndRedirect';
import s from './payment.module.css';

/**
 * Nút cho đơn đang chờ thanh toán: "Thanh toán" (chuyển sang VNPAY, thử lại được nhiều lần trong hạn giữ chỗ) và "Hủy đơn" (nhả ghế ngay).
 * `expired` = hạn giữ chỗ đã qua: không cho thanh toán nữa (backend cũng từ chối bằng 409 ORDER_EXPIRED).
 */
export function OrderActions({
  orderCode,
  expired = false,
  onCancelled,
}: {
  orderCode: string;
  expired?: boolean;
  onCancelled: (order: PaymentOrder) => void;
}) {
  const payAction = useAction();
  const cancelAction = useAction();
  const busy = payAction.pending || cancelAction.pending;
  const error = payAction.error ?? cancelAction.error;

  const pay = async () => {
    cancelAction.setError(null);
    await payAction.run(() => payAndRedirect(orderCode));
  };
  const cancel = async () => {
    if (!window.confirm('Hủy đơn này? Ghế đang giữ sẽ được nhả cho khách khác.')) return;
    payAction.setError(null);
    let cancelled: PaymentOrder | null = null;
    if (await cancelAction.run(async () => (cancelled = await storefrontApi.cancelPaymentOrder(orderCode)))) if (cancelled) onCancelled(cancelled);
  };

  return (
    <>
      <div className={s.actions}>
        <Button type="button" loading={payAction.pending} disabled={busy || expired} onClick={() => void pay()}>
          Thanh toán ngay
        </Button>
        <button type="button" className={s.ghost} disabled={busy} onClick={() => void cancel()}>
          Hủy đơn
        </button>
      </div>
      {error && (
        <div className={s.error} role="alert">
          {error}
        </div>
      )}
    </>
  );
}
