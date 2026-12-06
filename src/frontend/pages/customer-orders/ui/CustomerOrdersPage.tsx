import { Link } from 'react-router-dom';
import { PAYMENT_STATUS_LABEL, storefrontQueries } from '@/entities/storefront';
import type { MyOrder, PaymentStatus } from '@/entities/storefront';
import type { CustomerProfile } from '@/entities/customer-account';
import { RequireCustomer } from '@/features/customer-auth';
import { HoldCountdown, ZaloNotice } from '@/features/online-payment';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { formatDate, formatMoney } from '@/shared/lib';
import { cx } from '@/shared/ui';
import s from './CustomerOrdersPage.module.css';

const TONE: Record<PaymentStatus, 'wait' | 'ok' | 'off'> = {
  awaiting_payment: 'wait',
  paid: 'ok',
  refunded: 'ok',
  expired: 'off',
  cancelled: 'off',
  needs_refund: 'off',
};

function OrderCard({ o }: { o: MyOrder }) {
  const detail = `${ROUTES.customerPaymentResult}?ma=${encodeURIComponent(o.orderCode)}`;
  const awaiting = o.status === 'awaiting_payment';
  const rows: Array<[string, string]> = [
    ['Ngày giờ đi', `${formatDate(o.departDate)} · ${o.departTime}`],
    ['Mã vé', o.ticketNos.join(', ') || '—'],
    ['Ghế', o.seatCodes.join(', ') || '—'],
    ['Tổng tiền', formatMoney(o.totalAmount)],
  ];
  return (
    <article className={s.order} aria-label={`Đơn ${o.orderCode}`}>
      <header className={s.orderHead}>
        <div className={s.orderTitle}>
          <b className={s.route}>{o.routeLabel || 'Chuyến xe'}</b>
          <span className={s.code}>Mã đơn {o.orderCode}</span>
        </div>
        <span className={cx(s.badge, s[TONE[o.status]])}>{PAYMENT_STATUS_LABEL[o.status]}</span>
      </header>
      <dl className={s.rows}>
        {rows.map(([k, v]) => (
          <div key={k} className={s.row}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {o.status === 'paid' && <ZaloNotice orderCode={o.orderCode} status={o.zaloStatus} canResend />}
      {awaiting && (
        <div className={s.hold}>
          <HoldCountdown holdUntil={o.holdExpiresAt} />
        </div>
      )}
      <div className={s.actions}>
        <Link className={awaiting ? s.primaryLink : s.ghostLink} to={detail}>
          {awaiting ? 'Thanh toán / xem đơn' : 'Xem chi tiết'}
        </Link>
      </div>
    </article>
  );
}

function OrderList() {
  const res = useQuery(storefrontQueries.myOrders());
  if (res.status === 'loading') return <div className={s.state}>Đang tải danh sách vé…</div>;
  if (res.status === 'error')
    return (
      <div className={cx(s.state, s.stateError)} role="alert">
        <p>{res.message}</p>
        <button type="button" className={s.retry} onClick={res.reload}>
          Thử lại
        </button>
      </div>
    );
  if (res.data.length === 0)
    return (
      <div className={s.state}>
        <p>Bạn chưa có đơn đặt vé nào.</p>
        <Link className={s.primaryLink} to={ROUTES.customer}>
          Đặt vé ngay
        </Link>
      </div>
    );
  return (
    <div className={s.list}>
      {res.data.map((o) => (
        <OrderCard key={o.orderCode} o={o} />
      ))}
    </div>
  );
}

function Orders({ profile }: { profile: CustomerProfile }) {
  return (
    <>
      <div className={s.head}>
        <div>
          <h1>Vé của tôi</h1>
          <p>
            Tài khoản <b>{profile.fullName || profile.code}</b> · <span className={s.nowrap}>{profile.phone}</span>. Vé được gửi qua Zalo tới số này.
          </p>
        </div>
        <Link className={s.primaryLink} to={ROUTES.customer}>
          Đặt vé mới
        </Link>
      </div>
      <OrderList />
    </>
  );
}

/** "Vé của tôi": các đơn đặt online của khách đang đăng nhập (mới nhất trước). Chưa đăng nhập thì hiện khung đăng nhập tại chỗ. */
export function CustomerOrdersPage() {
  return (
    <div className={s.page}>
      <div className={s.container}>
        <RequireCustomer title="Đăng nhập để xem vé" lead="Vé và đơn đặt online được lưu trong tài khoản của bạn.">
          {(profile) => <Orders profile={profile} />}
        </RequireCustomer>
      </div>
    </div>
  );
}
