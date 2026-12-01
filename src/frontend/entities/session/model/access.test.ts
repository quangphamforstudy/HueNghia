import { describe, expect, it } from 'vitest';
import { ROUTES } from '@/shared/config';
import { canAccessPath, firstAllowedPath, hasPermission } from './access';
import type { Session } from './types';

const session = (permissions: string[], opts: { root?: boolean; mustChange?: boolean } = {}): Session => ({
  id: 's',
  expiresAt: '2099-01-01T00:00:00Z',
  permissions,
  grantablePermissions: [],
  user: {
    id: 'u',
    username: 'a',
    mustChangePassword: !!opts.mustChange,
    role: opts.root ? { id: 0, code: 'admin', name: 'Quản trị' } : { id: 2, code: 'staff', name: 'Nhân viên' },
  },
});

describe('hasPermission', () => {
  it('admin gốc có mọi quyền; người khác chỉ quyền trong phiên; chưa đăng nhập thì không có', () => {
    expect(hasPermission(session([], { root: true }), 'manage_accounts')).toBe(true);
    expect(hasPermission(session(['manage_stations']), 'manage_stations')).toBe(true);
    expect(hasPermission(session(['manage_stations']), 'manage_hr')).toBe(false);
    expect(hasPermission(null, 'manage_hr')).toBe(false);
  });

  it('loại nhân viên trùng code "admin" (id ≥ 1) không phải admin gốc', () => {
    const s = session([]);
    s.user.role = { id: 5, code: 'admin', name: 'Admin' };
    expect(hasPermission(s, 'manage_hr')).toBe(false);
  });

  it('đang bị buộc đổi mật khẩu → chưa dùng được quyền nào, kể cả admin gốc', () => {
    expect(hasPermission(session(['manage_hr'], { mustChange: true }), 'manage_hr')).toBe(false);
    expect(hasPermission(session([], { root: true, mustChange: true }), 'manage_hr')).toBe(false);
  });
});

describe('canAccessPath / firstAllowedPath', () => {
  it('chỉ vào được trang ứng với quyền mình có; trang chưa gắn quyền chỉ admin gốc', () => {
    const s = session(['manage_stations', 'view_activity_logs']);
    expect(canAccessPath(s, ROUTES.adminStations)).toBe(true);
    expect(canAccessPath(s, `${ROUTES.adminStations}/`)).toBe(true);
    expect(canAccessPath(s, ROUTES.adminAccounts)).toBe(false);
    expect(canAccessPath(s, '/admin/chua-co')).toBe(false);
    expect(canAccessPath(session([], { root: true }), '/admin/chua-co')).toBe(true);
  });

  it('Cấu hình nhân sự và Quản lý nhân viên cùng cần manage_hr (ERD quy tắc i)', () => {
    const hr = session(['manage_hr']);
    expect(canAccessPath(hr, ROUTES.adminStaffConfig)).toBe(true);
    expect(canAccessPath(hr, ROUTES.adminStaff)).toBe(true);
    expect(canAccessPath(hr, ROUTES.adminAccounts)).toBe(false);
  });

  it('Phơi xe: có một trong create_trip / edit_trip / delete_trip là vào được; print_trip thôi thì không', () => {
    expect(canAccessPath(session(['delete_trip']), ROUTES.adminTrips)).toBe(true);
    expect(canAccessPath(session(['edit_trip']), ROUTES.adminTrips)).toBe(true);
    expect(canAccessPath(session(['print_trip']), ROUTES.adminTrips)).toBe(false);
    expect(firstAllowedPath(session(['delete_trip']))).toBe(ROUTES.adminTrips);
  });

  it('Đặt vé: có book_ticket hoặc sell_ticket là vào được (sell_ticket bao gồm book_ticket — ERD_DatVe B16); change_price thôi thì không', () => {
    expect(canAccessPath(session(['book_ticket']), ROUTES.booking)).toBe(true);
    expect(canAccessPath(session(['sell_ticket']), ROUTES.booking)).toBe(true);
    expect(canAccessPath(session(['change_price']), ROUTES.booking)).toBe(false);
    expect(firstAllowedPath(session(['sell_ticket', 'manage_hr']))).toBe(ROUTES.booking);
  });

  it('khu Đặt vé: Lịch sử theo quyền đặt / bán vé, Phơi xe theo quyền trang Phơi xe Admin; không thành trang vào sau đăng nhập', () => {
    expect(canAccessPath(session(['book_ticket']), ROUTES.bookingHistory)).toBe(true);
    expect(canAccessPath(session(['book_ticket']), ROUTES.bookingTrips)).toBe(false);
    expect(canAccessPath(session(['sell_ticket', 'edit_trip']), ROUTES.bookingTrips)).toBe(true);
    expect(firstAllowedPath(session(['edit_trip']))).toBe(ROUTES.adminTrips);
  });

  it('Trung chuyển (ERD_Trungchuyen TC-17, TC-21 a): vào bằng view_transship, 4 khóa trung chuyển hoặc sell_ticket', () => {
    expect(canAccessPath(session(['view_transship']), ROUTES.adminTransship)).toBe(true);
    expect(canAccessPath(session(['transship_assign']), ROUTES.adminTransship)).toBe(true);
    expect(canAccessPath(session(['print_transship_list']), ROUTES.adminTransship)).toBe(true);
    expect(canAccessPath(session(['sell_ticket']), ROUTES.adminTransship)).toBe(true);
    expect(canAccessPath(session(['book_ticket']), ROUTES.adminTransship)).toBe(false);
    expect(firstAllowedPath(session(['transship_pickup']))).toBe(ROUTES.adminTransship);
  });

  it('tab Trung chuyển trên thanh Đặt vé: cùng quyền với trang Trung chuyển Admin, đặt vé thôi thì không vào được', () => {
    for (const key of ['view_transship', 'sell_ticket', 'transship_pickup', 'transship_assign', 'print_transship_list', 'print_transship_ticket'] as const) {
      expect(canAccessPath(session([key]), ROUTES.bookingTransship)).toBe(true);
    }
    expect(canAccessPath(session(['book_ticket']), ROUTES.bookingTransship)).toBe(false);
    expect(canAccessPath(session([]), ROUTES.bookingTransship)).toBe(false);
    expect(canAccessPath(session([], { root: true }), ROUTES.bookingTransship)).toBe(true);
  });

  it('trang vào = trang đầu tiên theo thứ tự menu mà người đó có quyền; không có quyền trang nào → null', () => {
    expect(firstAllowedPath(session(['view_activity_logs', 'manage_hr']))).toBe(ROUTES.adminStaffConfig);
    expect(firstAllowedPath(session(['change_price']))).toBeNull();
    expect(firstAllowedPath(session([], { root: true }))).toBe(ROUTES.adminStaff);
  });
});
