import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { ADMIN_PAGE_PERMISSIONS, canAccessPath, useSession } from '@/entities/session';
import { useLogout } from '@/features/logout';
import { ROUTES } from '@/shared/config';
import { cx } from '@/shared/ui';
import { BUS, CHEVRON_DOWN } from '@/shared/ui/icons';
import { NotificationBell } from './NotificationBell';
import { SearchBox } from './SearchBox';
import s from './BookingLayout.module.css';

const SHIELD = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5l-8-3Z" />
  </svg>
);

/** Nút chuyển màn (tabBooking / tabPickup / tabHistory / tabPhoi của bản cũ) — mỗi nút một route, ẩn nút người dùng không được vào. */
const TABS: Array<[path: string, label: string]> = [
  [ROUTES.booking, 'Quản lý vé'],
  [ROUTES.bookingTransship, 'Trung chuyển'],
  [ROUTES.bookingHistory, 'Lịch sử'],
  [ROUTES.bookingTrips, 'Phơi xe'],
];

/**
 * Thanh trên khu Đặt vé (topbar của ticketstaff.html bản cũ): logo | ô tìm khách + nút Quản lý vé / Trung chuyển / Lịch sử / Phơi xe |
 * "Quản trị hệ thống" (khi có quyền vào trang Admin nào khác) | chuông nhắc việc | menu tài khoản (Kết ca khi có quyền — ERD_KetCa S1, Đăng xuất).
 */
export function BookingTopbar() {
  const session = useSession();
  const { logout, pending } = useLogout();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Lối tắt về Admin: trang Admin đầu tiên (ngoài khu Đặt vé) người dùng được vào.
  const adminPath = ADMIN_PAGE_PERMISSIONS.map(([p]) => p).find((p) => !p.startsWith(ROUTES.booking) && canAccessPath(session, p));
  const user = session?.user;
  const name = user?.username || '—';

  return (
    <header className={s.topbar}>
      <div className={s.brand}>
        <span className={s.brandBadge}>{BUS}</span>
        <span className={s.brandText}>
          <b>NHÀ XE HUỆ NGHĨA</b>
          <span>Hệ thống quản lý nhà xe</span>
        </span>
      </div>
      {/* Ô tìm kiếm + nút chuyển màn canh thẳng mép trái nội dung Zone 3 (topbar-align-group của bản cũ). */}
      <div className={s.alignGroup}>
        <SearchBox />
        <nav className={s.pills} aria-label="Màn vận hành vé">
          {TABS.filter(([path]) => canAccessPath(session, path)).map(([path, label]) => (
            <NavLink key={path} to={path} end={path === ROUTES.booking} className={({ isActive }) => cx(s.pill, isActive && s.pillActive)}>
              {label}
            </NavLink>
          ))}
        </nav>
      </div>
      <span className={s.spacer} />
      {adminPath && (
        <Link to={adminPath} className={s.adminLink} title="Về trang Quản trị hệ thống">
          {SHIELD}
          Quản trị hệ thống
        </Link>
      )}
      <NotificationBell />
      <div className={s.userMenu} ref={ref}>
        <button type="button" className={s.userChip} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className={s.avatar}>{(name[0] || 'A').toUpperCase()}</span>
          <span>{name}</span>
          {CHEVRON_DOWN}
        </button>
        {open && (
          <div className={s.userPop} role="menu">
            <div className={s.userMeta}>
              <b>{user?.role.name || '—'}</b>
              <span>{name}</span>
            </div>
            {canAccessPath(session, ROUTES.bookingShift) && (
              <button
                type="button"
                role="menuitem"
                className={s.menuLink}
                onClick={() => {
                  setOpen(false);
                  navigate(ROUTES.bookingShift);
                }}
              >
                Kết ca
              </button>
            )}
            <button type="button" role="menuitem" className={s.logout} onClick={logout} disabled={pending}>
              {pending ? 'Đang đăng xuất...' : 'Đăng xuất'}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
