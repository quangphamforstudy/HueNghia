import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isValidPhone, normalizePhone, orderCodeFromParams, PAYMENT_STATUS_INFO, storefrontQueries } from '@/entities/storefront';
import type { PaymentOrder } from '@/entities/storefront';
import { useCustomerAccount } from '@/entities/customer-account';
import { HoldCountdown, OrderActions, ZaloNotice } from '@/features/online-payment';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate, formatMoney, useNow } from '@/shared/lib';
import { Button, cx } from '@/shared/ui';
import s from './PaymentResultPage.module.css';

function OrderDetail({ order }: { order: PaymentOrder }) {
  const rows: Array<[string, string]> = [
    ['Mã đơn', order.orderCode],
    ['Tuyến', order.routeLabel],
    ['Ngày giờ đi', `${formatDate(order.departDate)} · ${order.departTime}`],
    ['Loại xe', order.vehicleType],
    ['Điểm lên xe', order.pickupName || '—'],
    ...(order.shuttlePickupName ? ([['Trung chuyển đón', order.shuttlePickupName]] as Array<[string, string]>) : []),
    ['Điểm xuống xe', order.dropoffName || '—'],
    ...(order.shuttleDropoffName ? ([['Trung chuyển trả', order.shuttleDropoffName]] as Array<[string, string]>) : []),
    ['Hành khách', `${order.contactName || '—'} · ${order.contactPhone}`],
    ...order.tickets.map((t): [string, string] => [`Vé ${t.ticketNo}`, `Ghế ${t.seatCodes.join(', ')} · ${formatMoney(t.amount)}`]),
    ['Tổng tiền', formatMoney(order.totalAmount)],
  ];
  return (
    <dl className={s.rows}>
      {rows.map(([k, v]) => (
        <div key={k} className={s.row}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Khách chưa có phiên (mở link từ máy khác): nhập lại SĐT đã đặt để xem đơn. */
function PhoneForm({ onSubmit, message }: { onSubmit: (phone: string) => void; message: string }) {
  const uid = useId();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!isValidPhone(phone)) return setError('Số điện thoại gồm 9–11 chữ số, bắt đầu bằng 0.');
    setError('');
    onSubmit(normalizePhone(phone));
  };
  return (
    <form className={s.phoneForm} onSubmit={submit} noValidate>
      <p>{message}</p>
      <label htmlFor={uid}>Số điện thoại đã đặt vé</label>
      <input
        id={uid}
        type="tel"
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        maxLength={16}
        placeholder="09xxxxxxxx"
        aria-invalid={!!error}
      />
      {error && (
        <p className={s.fieldError} role="alert">
          {error}
        </p>
      )}
      <Button type="submit">Xem đơn</Button>
    </form>
  );
}

function Missing({ text }: { text: string }) {
  return (
    <div className={s.card}>
      <h2 className={s.title}>Không tìm thấy đơn</h2>
      <p className={s.message}>{text}</p>
      <div className={s.actions}>
        <Link className={s.primaryLink} to={ROUTES.customerLookup}>
          Tra cứu vé
        </Link>
        <Link className={s.ghostLink} to={ROUTES.customer}>
          Về trang chủ
        </Link>
      </div>
    </div>
  );
}

function OrderResult({ code, loadFailed }: { code: string; loadFailed: boolean }) {
  const [phone, setPhone] = useState('');
  const [cancelled, setCancelled] = useState(false);
  const now = useNow(1000);
  const account = useCustomerAccount();
  // Đang chờ cổng báo kết quả thì hỏi lại định kỳ cho tới khi đơn chốt (đã trả / hết hạn / hủy...).
  const [poll, setPoll] = useState(true);
  const q = useQuery(storefrontQueries.paymentOrder(code, phone, poll));
  const status = q.status === 'success' ? q.data.status : null;
  if (poll && status && status !== 'awaiting_payment') setPoll(false);

  if (q.status === 'loading') return <div className={s.card}>Đang tải thông tin đơn…</div>;
  if (q.status === 'error')
    return (
      <div className={s.card}>
        <h2 className={s.title}>Chưa xem được đơn</h2>
        <PhoneForm onSubmit={setPhone} message={`${q.message} Nhập số điện thoại đã dùng khi đặt vé để xem đơn ${code}.`} />
      </div>
    );

  const order = q.data;
  const info = PAYMENT_STATUS_INFO[cancelled ? 'cancelled' : order.status];
  const awaiting = order.status === 'awaiting_payment' && !cancelled;
  return (
    <div className={s.card}>
      <h2 className={cx(s.title, s[info.tone])}>{loadFailed && awaiting ? 'Thanh toán chưa hoàn tất' : info.title}</h2>
      <p className={s.message}>
        {loadFailed && awaiting ? 'Cổng thanh toán báo chưa thành công. Ghế vẫn đang được giữ, bạn có thể thanh toán lại trước khi hết hạn.' : info.message}
      </p>
      {order.status === 'paid' && <ZaloNotice orderCode={order.orderCode} status={order.zaloStatus} canResend={account.status === 'authenticated'} />}
      <OrderDetail order={order} />
      {awaiting && (
        <>
          <HoldCountdown holdUntil={order.holdExpiresAt} />
          <OrderActions
            orderCode={order.orderCode}
            expired={order.holdExpiresAt != null && order.holdExpiresAt <= now}
            onCancelled={() => setCancelled(true)}
          />
        </>
      )}
      <div className={s.actions}>
        <Link className={s.ghostLink} to={ROUTES.customerLookup}>
          Tra cứu vé
        </Link>
        <Link className={awaiting ? s.ghostLink : s.primaryLink} to={ROUTES.customer}>
          {awaiting ? 'Về trang chủ' : 'Đặt vé mới'}
        </Link>
      </div>
    </div>
  );
}

/** Trang VNPAY chuyển khách về (`?ma=<mã đơn>`; `?loi=1` = cổng báo không thành công): hiện trạng thái đơn, tự cập nhật khi cổng báo kết quả. */
export function PaymentResultPage() {
  const [params] = useSearchParams();
  const code = orderCodeFromParams(params);
  return (
    <div className={s.page}>
      <div className={s.container}>
        <h1 className={s.heading}>Kết quả thanh toán</h1>
        <div aria-live="polite">
          {code ? (
            <OrderResult key={code} code={code} loadFailed={params.get('loi') === '1'} />
          ) : (
            <Missing text="Liên kết không có mã đơn hợp lệ. Bạn có thể tra cứu vé bằng mã vé hoặc mã đơn." />
          )}
        </div>
      </div>
    </div>
  );
}
