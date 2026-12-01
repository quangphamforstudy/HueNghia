import { Suspense, useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useSession, useSessionState } from '@/entities/session';
import { useLogout } from '@/features/logout';
import { ak, cx, showToast, ToastHost } from '@/shared/ui';
import { breadcrumbFor, DASHBOARD_ITEM, LOGOUT_ICON, PARKING_ITEM, visibleNav } from '../model/navigation';
import { useHasShuttleNotice } from '../model/useShuttleNoticeCount';
import { useSystemHealth } from '../model/useSystemHealth';
import type { SystemHealth } from '../model/useSystemHealth';
import type { NavItem } from '../model/navigation';
import styles from './AdminLayout.module.css';

// Cùng khoá localStorage với bản cũ (admin.js) — chỉ là tiện ích giao diện, lỗi đọc/ghi thì bỏ qua.
const NAV_GROUP_KEY = 'hn_admin_navgroup_collapsed_v1';
const SIDEBAR_COLLAPSE_KEY = 'hn_admin_sidebar_collapsed_v1';

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : ((JSON.parse(raw) as T) ?? fallback);
  } catch {
    return fallback;
  }
}

function writeLS(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage bị chặn — bỏ qua */
  }
}

const CHEVRON = (
  <svg
    className={styles.grpChevron}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

function SidebarItem({ item }: { item: NavItem }) {
  if (item.path) {
    return (
      <NavLink to={item.path} title={item.label} className={({ isActive }) => cx(styles.navItem, isActive && styles.navItemActive)}>
        <span className={styles.navIc}>{item.icon}</span>
        <span className={styles.navLabel}>{item.label}</span>
      </NavLink>
    );
  }
  return (
    <button type="button" title={item.label} className={styles.navItem} onClick={() => showToast(`Chức năng "${item.label}" chưa được triển khai.`, 'warning')}>
      <span className={styles.navIc}>{item.icon}</span>
      <span className={styles.navLabel}>{item.label}</span>
    </button>
  );
}

const NARROW_QUERY = '(max-width: 1024px)';
const narrowScreen = () => typeof window !== 'undefined' && !!window.matchMedia?.(NARROW_QUERY).matches;

/**
 * Khung trang Admin: topbar (logo, nút thu gọn menu, breadcrumb, chuông, trạng thái, menu người dùng)
 * + sidebar + vùng nội dung. Port từ src/pages/admin.html + admin.js (initAdminNavGroups,
 * adminToggleSidebarCollapse, adminRenderBreadcrumb) của source cũ.
 */
export function AdminLayout() {
  const session = useSessionState();
  // Menu chỉ hiện mục người dùng có quyền (admin gốc thấy tất cả).
  const nav = visibleNav(useSession());
  const { logout, pending: loggingOut } = useLogout();
  const { pathname } = useLocation();
  const hasNotice = useHasShuttleNotice(pathname);
  const health = useSystemHealth();

  const [collapsed, setCollapsed] = useState<boolean>(() => !!readLS(SIDEBAR_COLLAPSE_KEY, false) || narrowScreen());
  // Màn hẹp (≤ 1024px: laptop nhỏ, tablet) tự thu gọn menu thành cột icon để nội dung đủ chỗ; không ghi đè lựa chọn đã lưu.
  useEffect(() => {
    const mq = typeof window === 'undefined' || !window.matchMedia ? null : window.matchMedia(NARROW_QUERY);
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => e.matches && setCollapsed(true);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>(() => readLS(NAV_GROUP_KEY, {}));
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const userChipRef = useRef<HTMLButtonElement>(null);

  // Menu người dùng (theo mẫu RowMenu): mở thì focus mục đầu; Esc đóng và trả focus về nút; bấm ra ngoài hoặc Tab ra ngoài thì đóng.
  useEffect(() => {
    if (!userMenuOpen) return;
    userMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (e: MouseEvent) => {
      if (!userMenuRef.current?.contains(e.target as Node)) setUserMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setUserMenuOpen(false);
      userChipRef.current?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [userMenuOpen]);

  const toggleSidebar = () => {
    setCollapsed((v) => {
      writeLS(SIDEBAR_COLLAPSE_KEY, !v);
      return !v;
    });
  };

  const toggleGroup = (id: string) => {
    setClosedGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      writeLS(NAV_GROUP_KEY, next);
      return next;
    });
  };

  const user = session.status === 'authenticated' ? session.session.user : null;
  const displayName = user?.username || 'Quản trị viên';
  const crumbs = breadcrumbFor(pathname);

  return (
    <div className={cx(ak.theme, styles.app, collapsed && styles.collapsed)}>
      <header className={styles.topbar}>
        <div className={styles.brand}>
          <div className={styles.brandBadge}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 16V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9" />
              <path d="M4 16h16" />
              <path d="M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
              <path d="M18 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
            </svg>
          </div>
          <div className={styles.brandText}>
            <b>NHÀ XE HUỆ NGHĨA</b>
            <span>Hệ thống quản lý nhà xe</span>
          </div>
        </div>

        <button
          type="button"
          className={styles.menuBtn}
          onClick={toggleSidebar}
          title="Thu gọn / Mở rộng menu"
          aria-label="Thu gọn / Mở rộng menu"
          aria-expanded={!collapsed}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>

        <nav className={styles.breadcrumb} aria-label="breadcrumb">
          <svg
            className={styles.bcHome}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <path d="M9 22V12h6v10" />
          </svg>
          {crumbs.map((c, i) => (
            <span key={c} className={styles.bcPart}>
              {i > 0 && (
                <svg className={styles.bcSep} viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              )}
              <span className={cx(styles.bcSeg, i === crumbs.length - 1 && styles.bcCurrent)}>{c}</span>
            </span>
          ))}
        </nav>

        <div className={styles.spacer} />

        {/* Chuông chỉ BÁO còn thông báo Phòng vé chưa đóng hay không (chấm đỏ; chỉ người có transship_assign mới có thông báo); không có thao tác bấm. */}
        <button
          type="button"
          className={styles.iconBtn}
          title={hasNotice ? 'Có thông báo Phòng vé chưa đóng' : 'Thông báo'}
          aria-label={hasNotice ? 'Thông báo, có thông báo chưa đóng' : 'Thông báo'}
        >
          {hasNotice && <span className={styles.badge} />}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
        </button>
        <span className={styles.divider} />
        <HealthTag health={health} />

        <div
          className={styles.userMenu}
          ref={userMenuRef}
          onBlur={(e) => {
            // Chỉ khi focus chuyển sang phần tử khác ngoài menu (Tab); bấm chuột ra ngoài đã có mousedown xử lý.
            if (userMenuOpen && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setUserMenuOpen(false);
          }}
        >
          <button
            type="button"
            ref={userChipRef}
            className={styles.userChip}
            onClick={() => setUserMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
          >
            <span className={styles.avatar}>{(displayName[0] || 'A').toUpperCase()}</span>
            <span>{displayName}</span>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {userMenuOpen && (
            <div className={styles.userPop} role="menu">
              <div className={styles.uName}>{user?.username || '—'}</div>
              <div className={styles.uRole}>{user?.role.name || 'Quản trị viên hệ thống'}</div>
              <button type="button" role="menuitem" onClick={logout} disabled={loggingOut} aria-busy={loggingOut || undefined}>
                {loggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}
              </button>
            </div>
          )}
        </div>
      </header>

      <div className={styles.layout}>
        <nav className={styles.sidebar} aria-label="Menu quản trị">
          <div className={styles.sidebarScroll}>
            <hr className={styles.sidebarDivider} />
            {nav.dashboard && <SidebarItem item={DASHBOARD_ITEM} />}
            {nav.parking && <SidebarItem item={PARKING_ITEM} />}

            {nav.groups.map((g) => {
              const closed = !!closedGroups[g.id];
              return (
                <div key={g.id}>
                  <button
                    type="button"
                    title={g.label}
                    className={cx(styles.groupToggle, closed && styles.groupClosed)}
                    onClick={() => toggleGroup(g.id)}
                    aria-expanded={!closed}
                  >
                    <span className={styles.navIc}>{g.icon}</span>
                    <span className={styles.groupTitle}>{g.label}</span>
                    {CHEVRON}
                  </button>
                  <div className={cx(styles.groupWrap, closed && styles.groupWrapClosed)}>
                    <div className={styles.groupInner}>
                      <div className={styles.group}>
                        {g.items.map((it) => (
                          <SidebarItem key={it.label} item={it} />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className={styles.sidebarFooter}>
            <hr className={styles.sidebarDivider} />
            <button type="button" className={styles.navItem} title="Đăng xuất" onClick={logout} disabled={loggingOut} aria-busy={loggingOut || undefined}>
              <span className={styles.navIc}>{LOGOUT_ICON}</span>
              <span className={styles.navLabel}>{loggingOut ? 'Đang đăng xuất...' : 'Đăng xuất'}</span>
            </button>
          </div>
        </nav>

        <main className={styles.main}>
          <section className={styles.view}>
            {/* Trang Admin tải theo route (React.lazy ở AppRouter) — sidebar vẫn hiện trong lúc tải. */}
            <Suspense
              fallback={
                <div className={ak.hintInline} role="status">
                  Đang tải trang…
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </section>
        </main>
      </div>

      <ToastHost />
    </div>
  );
}

const HEALTH_TEXT: Record<Exclude<SystemHealth, null>, { label: string; title: string }> = {
  ok: { label: 'Hệ thống ổn định', title: 'Máy chủ và cơ sở dữ liệu đang hoạt động bình thường' },
  degraded: { label: 'CSDL gián đoạn', title: 'Máy chủ đang chạy nhưng không kết nối được cơ sở dữ liệu — thao tác lưu có thể lỗi' },
  down: { label: 'Mất kết nối', title: 'Không gọi được máy chủ — kiểm tra mạng hoặc báo quản trị' },
};

/** Nhãn trạng thái hệ thống (C5, GET /api/health); chưa có kết quả thì chưa hiện. */
function HealthTag({ health }: { health: SystemHealth }) {
  if (!health) return null;
  const t = HEALTH_TEXT[health];
  return (
    <span className={cx(styles.health, styles[`health_${health}`])} title={t.title} role="status">
      <span className={styles.healthDot} aria-hidden="true" />
      <span className={styles.healthLabel}>{t.label}</span>
    </span>
  );
}
