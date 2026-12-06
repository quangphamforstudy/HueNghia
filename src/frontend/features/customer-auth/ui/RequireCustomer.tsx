import type { ReactNode } from 'react';
import { useCustomerAccount } from '@/entities/customer-account';
import type { CustomerProfile } from '@/entities/customer-account';
import { Button } from '@/shared/ui';
import { CustomerAuthPanel } from './CustomerAuthPanel';
import s from './auth.module.css';

/**
 * Cổng đăng nhập của khách: đã đăng nhập thì hiện `children(hồ sơ)`; chưa thì hiện khung đăng nhập / đăng ký NGAY TẠI CHỖ (không chuyển trang,
 * nên giữ nguyên lựa chọn đang làm dở). Lỗi mạng khi hỏi phiên khác với "chưa đăng nhập": báo lỗi + Thử lại.
 */
export function RequireCustomer({ title, lead, children }: { title: string; lead: string; children: (profile: CustomerProfile) => ReactNode }) {
  const account = useCustomerAccount();
  if (account.status === 'authenticated') return <>{children(account.profile)}</>;
  if (account.status === 'loading')
    return (
      <div className={s.gate} role="status">
        Đang kiểm tra đăng nhập…
      </div>
    );
  if (account.status === 'error')
    return (
      <div className={s.gate} role="alert">
        <p>{account.message}</p>
        <Button type="button" onClick={account.reload}>
          Thử lại
        </Button>
      </div>
    );
  return (
    <section className={s.gate} aria-labelledby="cust-gate">
      <h2 id="cust-gate" className={s.gateTitle}>
        {title}
      </h2>
      <p className={s.lead}>{lead}</p>
      <CustomerAuthPanel onDone={() => undefined} />
    </section>
  );
}
