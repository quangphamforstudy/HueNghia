import type { ReactNode } from 'react';
import { canAccessPath, isRootAdmin } from '@/entities/session';
import type { Session } from '@/entities/session';
import { ROUTES } from '@/shared/config';

/**
 * Menu sidebar Admin — chép NGUYÊN từ src/pages/admin.html của source cũ (thứ tự, nhóm, nhãn, icon).
 * Chỉ các mục có `path` đã có giao diện (Quản lý vận tải, Thiết lập vận tải, Nhân sự, Nhật ký hoạt động); các mục còn lại giữ chỗ
 * trên menu, bấm vào sẽ báo "chưa triển khai".
 */
export interface NavItem {
  label: string;
  icon: ReactNode;
  path?: string;
}

export interface NavGroup {
  /** Khoá lưu trạng thái đóng/mở (trùng id wrap ở bản cũ). */
  id: string;
  label: string;
  icon: ReactNode;
  items: NavItem[];
}

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const GEAR = (
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9c.14.31.22.65.22 1v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </>
);
const TICKET = (
  <>
    <path d="M2 9a3 3 0 1 0 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 1 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
    <path d="M13 5v2M13 11v2M13 17v2" />
  </>
);
const HISTORY = (
  <>
    <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l4 2" />
  </>
);
const CAR = (
  <>
    <path d="M5 17h14" />
    <path d="M5 17a2 2 0 0 1-2-2v-3.2a1 1 0 0 1 .3-.7l2.6-2.6A2 2 0 0 1 7.3 8H16a2 2 0 0 1 1.6.8l2.1 2.8a1 1 0 0 0 .5.3l1.4.4a1 1 0 0 1 .7 1v1.7a2 2 0 0 1-2 2" />
    <circle cx="7" cy="17" r="2" />
    <circle cx="17" cy="17" r="2" />
    <path d="M9 17h6" />
  </>
);
const PACKAGE = (
  <>
    <path d="m7.5 4.27 9 5.15" />
    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
    <path d="m3.3 7 8.7 5 8.7-5" />
    <path d="M12 22V12" />
  </>
);
const TRUCK = (
  <>
    <path d="M10 17h4V5H2v12h3" />
    <path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1" />
    <circle cx="7.5" cy="17.5" r="2.5" />
    <circle cx="17.5" cy="17.5" r="2.5" />
  </>
);
const USERS = (
  <>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
  </>
);
const BARS = (
  <>
    <line x1="18" y1="20" x2="18" y2="10" />
    <line x1="12" y1="20" x2="12" y2="4" />
    <line x1="6" y1="20" x2="6" y2="14" />
  </>
);
const PARKING = (
  <>
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <path d="M10 17V7h3a3 3 0 0 1 0 6h-3" />
  </>
);
const DOLLAR = <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />;

export const DASHBOARD_ITEM: NavItem = {
  label: 'Dashboard',
  icon: svg(
    <>
      <rect x="3" y="3" width="7" height="9" />
      <rect x="14" y="3" width="7" height="5" />
      <rect x="14" y="12" width="7" height="9" />
      <rect x="3" y="16" width="7" height="5" />
    </>,
  ),
};

/** Mục đứng riêng dưới Dashboard (như bản cũ): Giữ xe — hiện cho người có khóa access_parking / manage_parking_rates. */
export const PARKING_ITEM: NavItem = { label: 'Giữ xe', icon: svg(PARKING), path: ROUTES.adminParking };

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'navGroupVeWrap',
    label: 'Vận hành vé',
    icon: svg(TICKET),
    items: [
      { label: 'Đặt vé', icon: svg(HISTORY), path: ROUTES.booking },
      {
        label: 'Quét vé lên xe',
        path: ROUTES.boardingScan,
        icon: svg(
          <>
            <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
            <path d="M7 12h10" />
          </>,
        ),
      },
    ],
  },
  {
    id: 'navGroupVanTaiWrap',
    label: 'Quản lý vận tải',
    icon: svg(
      <>
        <path d="M8 6v6" />
        <path d="M15 6v6" />
        <path d="M2 12h19.6" />
        <path d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3" />
        <circle cx="7" cy="18" r="2" />
        <path d="M9 18h5" />
        <circle cx="16" cy="18" r="2" />
      </>,
    ),
    items: [
      {
        label: 'Trạm xe',
        path: ROUTES.adminStations,
        icon: svg(
          <>
            <path d="M12 21s-6-5.686-6-10a6 6 0 0 1 12 0c0 4.314-6 10-6 10z" />
            <circle cx="12" cy="11" r="2.5" />
          </>,
        ),
      },
      {
        label: 'Tuyến xe',
        path: ROUTES.adminRoutes,
        icon: svg(
          <>
            <path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z" />
            <path d="M15 5.764v15.472M9 3.236v15.472" />
          </>,
        ),
      },
      {
        label: 'Phơi xe',
        path: ROUTES.adminTrips,
        icon: svg(
          <>
            <path d="M4 16V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10" />
            <path d="M2 16h20" />
            <path d="M4 16v2a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-2M17 16v2a1 1 0 0 0 1 1h1a1 1 0 0 0 1-1v-2" />
            <path d="M7 8h10" />
            <circle cx="7.5" cy="12.5" r="1" />
            <circle cx="16.5" cy="12.5" r="1" />
          </>,
        ),
      },
      { label: 'Quản lý giá', icon: svg(DOLLAR), path: ROUTES.adminPricing },
      { label: 'Trung chuyển', icon: svg(CAR), path: ROUTES.adminTransship },
      { label: 'Phòng vé', icon: svg(HISTORY), path: ROUTES.adminTicketOffice },
      {
        label: 'Khách hàng',
        path: ROUTES.adminCustomers,
        icon: svg(
          <>
            <circle cx="12" cy="8" r="4" />
            <path d="M4 21c0-4 3.5-7 8-7s8 3 8 7" />
          </>,
        ),
      },
      { label: 'Đơn thanh toán online', icon: svg(DOLLAR), path: ROUTES.adminOnlineOrders },
    ],
  },
  {
    id: 'navGroupHangHoaWrap',
    label: 'Hàng hóa',
    icon: svg(PACKAGE),
    items: [{ label: 'Quản lý hàng hóa', icon: svg(PACKAGE) }],
  },
  {
    id: 'navGroupXeNhanSuWrap',
    label: 'Thiết lập vận tải',
    icon: svg(TRUCK),
    items: [
      { label: 'Quản lý xe', icon: svg(TRUCK), path: ROUTES.adminVehicles },
      {
        label: 'Loại xe',
        path: ROUTES.adminVehicleTypes,
        icon: svg(
          <>
            <path d="M7 17m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
            <path d="M17 17m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" />
            <path d="M5 17h-2v-11a1 1 0 0 1 1 -1h9v12m-4 0h6m4 0h2v-6e-5a1 1 0 0 0 -.3 -1l-3.7 -3.7a1 1 0 0 0 -.7 -.3h-3.3v7.38" />
          </>,
        ),
      },
      {
        label: 'Sơ đồ ghế',
        path: ROUTES.adminSeatLayouts,
        icon: svg(
          <>
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M3 9h18" />
            <path d="M9 21V9" />
          </>,
        ),
      },
    ],
  },
  {
    id: 'navGroupNhanSuWrap',
    label: 'Nhân sự',
    icon: svg(USERS),
    items: [
      { label: 'Cấu hình nhân sự', icon: svg(GEAR), path: ROUTES.adminStaffConfig },
      { label: 'Quản lý nhân viên', icon: svg(USERS), path: ROUTES.adminStaff },
      {
        label: 'Tài khoản',
        path: ROUTES.adminAccounts,
        icon: svg(
          <>
            <rect x="2" y="4" width="20" height="16" rx="2" />
            <circle cx="9" cy="10" r="2" />
            <path d="M15 8h4M15 12h4M6 16c.5-1.5 1.8-2 3-2s2.5.5 3 2" />
          </>,
        ),
      },
      { label: 'Thống kê nhân sự', icon: svg(BARS), path: ROUTES.adminStaffStats },
      {
        label: 'Thông báo tuyển dụng',
        path: ROUTES.adminRecruitment,
        icon: svg(
          <>
            <path d="m3 11 18-5v12L3 14v-3z" />
            <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
          </>,
        ),
      },
      // TẠM ẨN mục menu "Cài đặt trang khách" (trang + route vẫn còn, vào bằng đường dẫn được). Muốn hiện lại: bỏ dấu // ở dòng dưới.
      // { label: 'Cài đặt trang khách', icon: svg(GEAR), path: ROUTES.adminSiteSettings },
    ],
  },
  {
    id: 'navGroupDaiLyWrap',
    label: 'Đại lý',
    icon: svg(
      <>
        <path d="M3 9l1-5h16l1 5" />
        <path d="M4 9v11h16V9" />
        <path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" />
        <path d="M10 20v-6h4v6" />
      </>,
    ),
    items: [
      { label: 'Thiết lập đại lý', icon: svg(GEAR), path: ROUTES.adminAgentSetup },
      { label: 'Thống kê đại lý', icon: svg(BARS), path: ROUTES.adminAgentStats },
      { label: 'Công nợ đại lý', icon: svg(DOLLAR), path: ROUTES.adminAgentDebt },
    ],
  },
  {
    id: 'navGroupKeToanWrap',
    label: 'Kế toán & Tài chính',
    icon: svg(DOLLAR),
    items: [
      {
        label: 'Tạo yêu cầu chi',
        path: ROUTES.adminExpenseRequests,
        icon: svg(
          <>
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="12" y1="18" x2="12" y2="12" />
            <line x1="9" y1="15" x2="15" y2="15" />
          </>,
        ),
      },
      {
        label: 'Doanh thu (THU)',
        path: ROUTES.adminRevenue,
        icon: svg(
          <>
            <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
            <polyline points="17 6 23 6 23 12" />
          </>,
        ),
      },
      {
        label: 'Chi phí (CHI)',
        path: ROUTES.adminExpenses,
        icon: svg(
          <>
            <polyline points="23 18 13.5 8.5 8.5 13.5 1 6" />
            <polyline points="17 18 23 18 23 12" />
          </>,
        ),
      },
      { label: 'Báo cáo lãi / lỗ', icon: svg(BARS), path: ROUTES.adminAccountingReports },
      { label: 'Sổ & bảng nghiệp vụ', icon: svg(PACKAGE), path: ROUTES.adminLedgers },
    ],
  },
  {
    id: 'navGroupHeThongWrap',
    label: 'Hệ thống',
    icon: svg(GEAR),
    items: [
      { label: 'Nhật ký hoạt động', icon: svg(<path d="M22 12h-4l-3 9L9 3l-3 9H2" />), path: ROUTES.adminActivity },
      { label: 'Cài đặt', icon: svg(GEAR) },
    ],
  },
];

/**
 * Menu theo quyền: admin gốc thấy toàn bộ (kể cả mục giữ chỗ). Người khác chỉ thấy mục đã có trang và có quyền
 * (bảng quyền ở entities/session — ADMIN_PAGE_PERMISSIONS); mục giữ chỗ, Dashboard (chưa có key quyền) và nhóm rỗng bị ẩn.
 */
export function visibleNav(session: Session | null): { dashboard: boolean; parking: boolean; groups: NavGroup[] } {
  if (session && isRootAdmin(session)) return { dashboard: true, parking: true, groups: NAV_GROUPS };
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((it) => !!it.path && canAccessPath(session, it.path)) })).filter((g) => g.items.length);
  return { dashboard: false, parking: canAccessPath(session, ROUTES.adminParking), groups };
}

export const LOGOUT_ICON = svg(
  <>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <polyline points="16 17 21 12 16 7" />
    <line x1="21" y1="12" x2="9" y2="12" />
  </>,
);

/** Breadcrumb "Quản trị hệ thống > <nhóm> > <trang>" cho đường dẫn hiện tại. */
export function breadcrumbFor(pathname: string): string[] {
  if (pathname === PARKING_ITEM.path) return ['Quản trị hệ thống', PARKING_ITEM.label];
  for (const g of NAV_GROUPS) {
    const item = g.items.find((it) => it.path === pathname);
    if (item) return ['Quản trị hệ thống', g.label, item.label];
  }
  return ['Quản trị hệ thống'];
}
