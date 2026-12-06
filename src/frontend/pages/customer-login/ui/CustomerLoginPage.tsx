import { Navigate, useSearchParams } from 'react-router-dom';
import { useCustomerAccount } from '@/entities/customer-account';
import { CustomerAuthPanel } from '@/features/customer-auth';
import { ROUTES } from '@/shared/config';
import { safeReturnPath } from '@/shared/lib';
import s from './CustomerLoginPage.module.css';

/**
 * Đăng nhập / đăng ký tài khoản khách (`?mode=register` mở sẵn tab Đăng ký; `?returnTo=` là đường dẫn nội bộ để quay lại sau khi xong).
 * Đã đăng nhập (kể cả vừa đăng nhập xong) thì tự chuyển đi, không ở lại trang này.
 */
export function CustomerLoginPage() {
  const [params] = useSearchParams();
  const account = useCustomerAccount();
  const returnTo = safeReturnPath(params.get('returnTo'), ROUTES.customerOrders);
  if (account.status === 'authenticated') return <Navigate to={returnTo} replace />;
  return (
    <div className={s.page}>
      <div className={s.container}>
        <div className={s.head}>
          <h1>Tài khoản khách hàng</h1>
          <p>Đăng nhập để đặt vé online và xem lại vé của bạn. Vé được gửi qua Zalo tới số điện thoại đăng ký.</p>
        </div>
        {account.status === 'error' ? (
          <div className={s.error} role="alert">
            <p>{account.message}</p>
            <button type="button" className={s.retry} onClick={account.reload}>
              Thử lại
            </button>
          </div>
        ) : (
          <CustomerAuthPanel onDone={() => undefined} initialMode={params.get('mode') === 'register' ? 'register' : 'login'} />
        )}
      </div>
    </div>
  );
}
