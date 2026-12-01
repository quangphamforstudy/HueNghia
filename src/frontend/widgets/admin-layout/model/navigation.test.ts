import { describe, expect, it } from 'vitest';
import type { Session } from '@/entities/session';
import { ROUTES } from '@/shared/config';
import { NAV_GROUPS, visibleNav } from './navigation';

const session = (permissions: string[], root = false): Session => ({
  id: 's',
  expiresAt: '2099-01-01T00:00:00Z',
  permissions,
  grantablePermissions: [],
  user: { id: 'u', username: 'a', mustChangePassword: false, role: root ? { id: 0, code: 'admin', name: 'Quản trị' } : { id: 2, code: 'staff', name: 'NV' } },
});
const paths = (n: ReturnType<typeof visibleNav>) => n.groups.flatMap((g) => g.items.map((it) => it.path));

describe('visibleNav', () => {
  it('admin gốc thấy toàn bộ menu (kể cả mục giữ chỗ) và Dashboard', () => {
    const n = visibleNav(session([], true));
    expect(n.dashboard).toBe(true);
    expect(n.groups).toBe(NAV_GROUPS);
  });

  it('người có quyền Trạm xe + Nhật ký chỉ thấy 2 mục đó; nhóm rỗng, mục giữ chỗ và Dashboard bị ẩn', () => {
    const n = visibleNav(session(['manage_stations', 'view_activity_logs']));
    expect(n.dashboard).toBe(false);
    expect(paths(n)).toEqual([ROUTES.adminStations, ROUTES.adminActivity]);
    expect(n.groups.map((g) => g.label)).not.toContain('Nhân sự');
  });

  it('không có quyền trang nào → menu trống', () => {
    expect(visibleNav(session(['change_price'])).groups).toEqual([]);
  });

  it('nhân viên phòng vé (sell_ticket) thấy Đặt vé và Trung chuyển (sell_ticket bao gồm view_transship, TC-21)', () => {
    expect(paths(visibleNav(session(['sell_ticket'])))).toEqual([ROUTES.booking, ROUTES.adminTransship]);
  });
});
