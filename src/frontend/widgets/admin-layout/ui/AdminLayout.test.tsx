import { renderToString } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { setAuthenticated } from '@/entities/session';
import { AccountsPage } from '@/pages/admin-accounts';
import { ActivityPage } from '@/pages/admin-activity';
import { SeatLayoutsPage } from '@/pages/admin-seat-layouts';
import { StaffPage } from '@/pages/admin-staff';
import { StaffConfigPage } from '@/pages/admin-staff-config';
import { StaffStatsPage } from '@/pages/admin-staff-stats';
import { VehicleTypesPage } from '@/pages/admin-vehicle-types';
import { VehiclesPage } from '@/pages/admin-vehicles';
import { ROUTES } from '@/shared/config';
import { AdminLayout } from './AdminLayout';

/** Dựng (SSR) từng trang Admin trong khung — bắt lỗi runtime khi render, không thay cho kiểm thử trình duyệt. */
const PAGES: [string, JSX.Element][] = [
  [ROUTES.adminStaffConfig, <StaffConfigPage />],
  [ROUTES.adminStaff, <StaffPage />],
  [ROUTES.adminAccounts, <AccountsPage />],
  [ROUTES.adminStaffStats, <StaffStatsPage />],
  [ROUTES.adminActivity, <ActivityPage />],
  [ROUTES.adminVehicles, <VehiclesPage />],
  [ROUTES.adminVehicleTypes, <VehicleTypesPage />],
  [ROUTES.adminSeatLayouts, <SeatLayoutsPage />],
];

describe('Khung Admin + các trang', () => {
  setAuthenticated({
    id: 's',
    expiresAt: '',
    permissions: [],
    grantablePermissions: [],
    user: { id: 'me', username: 'admin', mustChangePassword: false, role: { id: 0, code: 'admin', name: 'Quản trị viên' } },
  });

  it.each(PAGES)('%s render được, có sidebar + trạng thái đang tải', (path, el) => {
    const html = renderToString(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<AdminLayout />}>
            <Route path={path} element={el} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(html).toContain('Đăng xuất');
    expect(html).toContain('Đang tải dữ liệu');
    expect(html).toContain('aria-current="page"'); // mục sidebar của trang đang mở được đánh dấu
    // Mọi nhãn bộ lọc đều gắn với ô nhập.
    const labelsFor = [...html.matchAll(/<label for="([^"]+)"/g)].map((m) => m[1]);
    labelsFor.forEach((id) => expect(html).toContain(`id="${id}"`));
  });
});
