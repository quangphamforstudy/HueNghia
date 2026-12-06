import { Link } from 'react-router-dom';
import { customerAccountApi, refreshCustomerAccount, useCustomerAccount } from '@/entities/customer-account';
import { useAction } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import s from './accountMenu.module.css';

/** Đoạn tài khoản trên thanh trên cùng của trang khách: Đăng nhập / Đăng ký, hoặc tên khách + Vé của tôi + Đăng xuất. Không hiện gì khi đang hỏi phiên (không chớp). */
export function AccountMenu() {
  const account = useCustomerAccount();
  const out = useAction();
  if (account.status === 'loading') return null;
  if (account.status === 'error') return null;
  if (account.status === 'anonymous')
    return (
      <div className={s.menu}>
        <Link className={s.link} to={ROUTES.customerLogin}>
          Đăng nhập
        </Link>
        <span className={s.sep} aria-hidden="true">
          |
        </span>
        <Link className={s.link} to={`${ROUTES.customerLogin}?mode=register`}>
          Đăng ký
        </Link>
      </div>
    );
  const name = account.profile.fullName || account.profile.phone;
  const logout = () =>
    void out.run(async () => {
      await customerAccountApi.logout();
      await refreshCustomerAccount();
    });
  return (
    <div className={s.menu}>
      <span className={s.name} title={`${name} · ${account.profile.phone}`}>
        {name}
      </span>
      <span className={s.sep} aria-hidden="true">
        |
      </span>
      <Link className={s.link} to={ROUTES.customerOrders}>
        Vé của tôi
      </Link>
      <span className={s.sep} aria-hidden="true">
        |
      </span>
      <button type="button" className={s.link} onClick={logout} disabled={out.pending}>
        Đăng xuất
      </button>
    </div>
  );
}
