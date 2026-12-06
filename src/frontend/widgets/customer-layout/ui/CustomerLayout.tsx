import { Suspense, useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { storefrontQueries } from '@/entities/storefront';
import { AccountMenu } from '@/features/customer-auth';
import { useQuery } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { cx } from '@/shared/ui';
import { BUS, MAIL, PHONE, PIN } from '@/shared/ui/icons';
import s from './CustomerLayout.module.css';

const BRAND = 'Nhà xe Huệ Nghĩa';

/**
 * Khung trang KHÁCH HÀNG (đặt vé online, không cần đăng nhập): thanh hotline, đầu trang (logo + menu), nội dung theo route, chân trang
 * (liên hệ + văn phòng). Thông tin hotline / email / văn phòng đọc từ site_setting và station.address (ERD_KhachHang mục 11);
 * chưa tải được thì khung vẫn hiện, chỉ thiếu phần liên hệ.
 */
export function CustomerLayout() {
  const site = useQuery(storefrontQueries.site());
  const info = site.status === 'success' ? site.data : null;
  const { pathname } = useLocation();
  const name = info?.companyName || BRAND;

  useEffect(() => {
    document.title = `${name} — Đặt vé xe khách online`;
  }, [name]);
  // Chuyển trang thì về đầu trang (mỗi bước đặt vé cũng đổi nội dung nên tự cuộn do từng trang quản).
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <div className={s.shell}>
      <div className={s.topbar}>
        <div className={s.container}>
          {info?.hotline ? (
            <a className={s.hotline} href={`tel:${info.hotline.replace(/\s/g, '')}`}>
              {PHONE}
              <span>Hotline đặt vé: {info.hotline}</span>
            </a>
          ) : (
            <span />
          )}
          <div className={s.topRight}>
            <AccountMenu />
            <Link className={s.topLink} to={ROUTES.customerLookup}>
              Tra cứu vé
            </Link>
          </div>
        </div>
      </div>

      <header className={s.header}>
        <div className={cx(s.container, s.headerRow)}>
          <Link to={ROUTES.customer} className={s.brand} aria-label={`${name} Đặt vé xe khách online — trang chủ`}>
            <span className={s.brandBadge}>{BUS}</span>
            <span className={s.brandText}>
              <b>{name.toUpperCase()}</b>
              <span>Đặt vé xe khách online</span>
            </span>
          </Link>
          <nav className={s.nav} aria-label="Điều hướng chính">
            <NavLink to={ROUTES.customer} end className={({ isActive }) => cx(s.navLink, isActive && s.navActive)}>
              Trang chủ
            </NavLink>
            <NavLink to={ROUTES.customerBooking} className={({ isActive }) => cx(s.navLink, isActive && s.navActive)}>
              Đặt vé
            </NavLink>
            <NavLink to={ROUTES.customerLookup} className={({ isActive }) => cx(s.navLink, isActive && s.navActive)}>
              Tra cứu vé
            </NavLink>
            <NavLink to={ROUTES.customerRecruitment} className={({ isActive }) => cx(s.navLink, isActive && s.navActive)}>
              Tuyển dụng
            </NavLink>
          </nav>
        </div>
      </header>

      <main className={s.main}>
        <Suspense
          fallback={
            <div role="status" className={s.loading}>
              Đang tải trang…
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>

      <footer className={s.footer}>
        <div className={cx(s.container, s.footerGrid)}>
          <div className={s.footBlock}>
            <h2>{name}</h2>
            <p>{info?.slogan || 'Đặt vé xe khách nhanh chóng, đúng giờ, an toàn.'}</p>
          </div>
          <div className={s.footBlock}>
            <h3>Liên hệ</h3>
            {info?.hotline && (
              <p className={s.footLine}>
                {PHONE}
                <span>{info.hotline}</span>
              </p>
            )}
            {info?.email && (
              <p className={s.footLine}>
                {MAIL}
                <span>{info.email}</span>
              </p>
            )}
          </div>
          <div className={s.footBlock}>
            <h3>Văn phòng</h3>
            {info?.offices.length ? (
              info.offices.map((o) => (
                <p key={`${o.name}-${o.address}`} className={s.footLine}>
                  {PIN}
                  <span>
                    <b>{o.name}</b>
                    {o.address && <em>{o.address}</em>}
                  </span>
                </p>
              ))
            ) : (
              <p className={s.footMuted}>Đang cập nhật.</p>
            )}
          </div>
        </div>
        <div className={s.copy}>
          <div className={s.container}>
            <span>© {new Date().getFullYear()} {name}. Bảo lưu mọi quyền.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
