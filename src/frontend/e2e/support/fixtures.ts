/**
 * Dữ liệu mẫu cho E2E — đúng hình dạng JSON của hợp đồng API (snake_case như backend trả). Mỗi hàm trả bản MỚI để test sửa thoải mái.
 * Chỉ dùng trong test: không phải dữ liệu nghiệp vụ của ứng dụng.
 */

/* ---------- phiên đăng nhập (GET /auth/session) ---------- */

export function session(userId: string, permissions: string[], opts: { root?: boolean; grantable?: string[] } = {}) {
  return {
    session: { id: `s-${userId}`, expires_at: '2099-01-01T00:00:00Z' },
    user: {
      user_id: userId,
      username: userId,
      must_change_password: false,
      role: opts.root ? { id: 0, code: 'admin', name: 'Quản trị viên' } : { id: 2, code: 'staff', name: 'Nhân viên' },
    },
    permissions,
    grantable_permissions: opts.grantable ?? [],
  };
}

/** Admin gốc — user_id trùng tài khoản `admin` trong danh sách tài khoản mẫu (để nhận "chính mình"). */
export const rootSession = () => session('dev-admin', [], { root: true });

/* ---------- nhân sự ---------- */

export const statuses = () => [
  { code: 'working', name: 'Đang làm việc', locks_account: false, is_system: true, sort_order: 1 },
  { code: 'suspended', name: 'Tạm ngưng', locks_account: true, is_system: true, sort_order: 2 },
  { code: 'left', name: 'Nghỉ việc', locks_account: true, is_system: true, sort_order: 3 },
];

export const stations = () => [
  { id: 1, name: 'Trạm A', region: 'HN', region_name: 'Hà Nội' },
  { id: 2, name: 'Trạm B', region: 'HN', region_name: 'Hà Nội' },
];

export function employeeType(id: number, code: string, name: string, permissions: string[], opts: { grantable?: string[]; license?: boolean } = {}) {
  return {
    id,
    code,
    name,
    requires_license: !!opts.license,
    is_active: true,
    note: null,
    created_at: null,
    permissions,
    grantable_permissions: opts.grantable ?? [],
    employee_count: 1,
  };
}

export function employee(
  id: number,
  name: string,
  typeId: number,
  opts: { status?: string; license?: string; expiry?: string; regions?: string[]; primary?: number; stationIds?: number[]; userId?: string } = {},
) {
  const primary = opts.primary ?? null;
  return {
    id,
    employee_code: `NV${String(id).padStart(3, '0')}`,
    employee_type_id: typeId,
    full_name: name,
    phone_number: null,
    email: null,
    address: null,
    license: opts.license ?? null,
    license_expiry: opts.expiry ?? null,
    hired_date: '2024-01-01',
    left_date: null,
    status_code: opts.status ?? 'working',
    note: null,
    created_at: null,
    user_id: opts.userId ?? null,
    username: opts.userId ?? null, // khớp dữ liệu thật: nhân viên có tài khoản thì kèm tên đăng nhập (fixture session đặt username = userId)
    // Trạm chính luôn có dòng employee_stations (ERD) — thiếu thì form coi là đã đổi trạm.
    station_ids: opts.stationIds ?? (primary ? [primary] : []),
    primary_station_id: primary,
    region_keys: opts.regions ?? [],
  };
}

export function account(userId: string, employeeId: number | null, username: string, opts: { active?: boolean } = {}) {
  const active = opts.active ?? true;
  return {
    user_id: userId,
    employee_id: employeeId,
    username,
    is_active: active,
    lock_reason: active ? null : 'Đã khoá',
    must_change_password: false,
    last_login_at: null,
    created_by: null,
    created_at: null,
  };
}

const perm = (key: string, group: string, label: string, protects = false) => ({
  key,
  group_key: group,
  label,
  description: null,
  protects_holder: protects,
  sort_order: 0,
});

export const permissionGroups = () => [
  { key: 'ticket_seat', label: 'Vé & ghế', sort_order: 1 },
  { key: 'trip_management', label: 'Chuyến / phơi xe', sort_order: 2 },
  { key: 'accounting', label: 'Kế toán', sort_order: 3 },
  { key: 'hr_system', label: 'Nhân sự & hệ thống', sort_order: 4 },
];

export const permissionCatalog = () => [
  perm('sell_ticket', 'ticket_seat', 'Bán vé'),
  perm('book_ticket', 'ticket_seat', 'Đặt vé'),
  perm('print_trip', 'trip_management', 'In phơi'),
  perm('view_ledgers', 'accounting', 'Xem sổ'),
  perm('manage_hr', 'hr_system', 'Quản lý nhân sự', true),
  perm('manage_accounts', 'hr_system', 'Quản lý tài khoản', true),
  perm('view_staff_stats', 'hr_system', 'Xem thống kê nhân sự'),
];

/**
 * Bộ dữ liệu Nhân sự cơ bản: NV001 tài xế (gán khu vực Hà Nội, trạm chính A, bằng D), NV002 phòng vé, NV003 tạm ngưng (khoá tài khoản),
 * NV004 phòng vé. Tài khoản: admin gốc (chính mình), taixe1, phongve2, tamngung3 (khoá theo NV), dakhoa4 (đã khoá).
 */
export function staffData(sess: unknown = rootSession()) {
  return {
    '/auth/session': sess,
    '/admin/employment-statuses': statuses(),
    '/admin/employee-types': [employeeType(1, 'TX', 'Tài xế', [], { license: true }), employeeType(2, 'PV', 'Phòng vé', [])],
    '/stations': stations(),
    '/admin/employees': [
      employee(1, 'Tài Xế Một', 1, { license: 'D', expiry: '2027-12-31', regions: ['HN'], primary: 1 }),
      employee(2, 'Phòng Vé Hai', 2),
      employee(3, 'Tạm Ngưng Ba', 2, { status: 'suspended' }),
      employee(4, 'Phòng Vé Bốn', 2),
    ],
    '/admin/users': [
      account('dev-admin', null, 'admin'),
      account('u1', 1, 'taixe1'),
      account('u2', 2, 'phongve2'),
      account('u3', 3, 'tamngung3'),
      account('u4', 4, 'dakhoa4', { active: false }),
    ],
    '/admin/permission-groups': permissionGroups(),
    '/admin/permission-catalog': permissionCatalog(),
  } as Record<string, unknown>;
}

/**
 * Bộ dữ liệu phân quyền: loại "Trưởng nhân sự" (nhóm NS, được cấp sell_ticket + book_ticket), các loại thường; NV010 = A (user-a).
 */
export function permissionData(sess: unknown) {
  return {
    ...staffData(sess),
    '/admin/employee-types': [
      employeeType(1, 'TX', 'Tài xế', [], { license: true }),
      employeeType(2, 'PV', 'Phòng vé', ['sell_ticket']),
      employeeType(3, 'KT', 'Kế toán', ['view_ledgers']),
      employeeType(5, 'NS', 'Trưởng nhân sự', ['manage_hr', 'manage_accounts', 'view_staff_stats'], { grantable: ['sell_ticket', 'book_ticket'] }),
      employeeType(6, 'BI', 'Bán và in phơi', ['sell_ticket', 'print_trip']),
    ],
    '/admin/employees': [
      employee(1, 'Phòng Vé Một', 2),
      employee(2, 'Bán In Hai', 6),
      employee(10, 'Trưởng NS A', 5, { userId: 'user-a' }),
      employee(11, 'Nhân Sự Hai', 5),
    ],
    '/admin/users': [account('dev-admin', null, 'admin'), account('user-a', 10, 'truongns'), account('u1', 1, 'pv1')],
  } as Record<string, unknown>;
}

/* ---------- phơi xe (Plan/ERD_Phoi) ---------- */

export const adminTrip = (id: number, t: Record<string, unknown>) => ({
  id,
  code: `PX${id}`,
  template_id: null,
  direction_id: 1,
  route_id: 1,
  from_station_id: 1,
  to_station_id: 2,
  depart_date: '2026-11-01',
  depart_time: '07:30:00',
  vehicle_type_id: 1,
  layout_id: null,
  name: `Phơi ${id}`,
  note: null,
  status: 'open',
  vehicle_id: null,
  driver_id: null,
  helper_id: null,
  pickup_station_ids: [],
  departed_at: null,
  cancelled_at: null,
  cancel_reason_id: null,
  cancel_note: null,
  seat_total: 34,
  seat_empty: 34,
  created_at: `2026-10-2${id}T00:00:00Z`,
  created_by_name: 'A',
  updated_at: null,
  updated_by_name: null,
  ...t,
});

/** Dữ liệu trang Phơi xe Admin (cũng là tab Phơi xe của khu Đặt vé): phơi + mọi danh mục form phơi cần. */
export const tripAdminData = (sess: unknown) => ({
  '/auth/session': sess,
  '/admin/trips': [
    adminTrip(1, { name: 'Phơi đang bán', vehicle_id: 1 }),
    adminTrip(2, { name: 'Phơi trống' }),
    adminTrip(3, { name: 'Phơi đã chạy', status: 'departed', vehicle_id: 1 }),
  ],
  '/admin/trip-templates': [],
  '/admin/directions': [{ id: 1, code: 'a-b', label: 'A - B', from_region_id: 1, to_region_id: 2, via_region_ids: [], active: true, sort_order: 0 }],
  '/admin/routes': [
    {
      id: 1,
      direction_id: 1,
      label: 'Tuyến A-B',
      abbr: 'AB',
      vehicle_type: null,
      from_station_ids: [1],
      to_station_ids: [2],
      pickup_station_ids: [],
      active: true,
      sort_order: 0,
    },
  ],
  '/admin/stations': [
    { id: 1, code: 'A01', name: 'Trạm A', address: null, region_id: 1, hotline_cargo: null, hotline_ticket: null, active: true, sort_order: 0 },
    { id: 2, code: 'B01', name: 'Trạm B', address: null, region_id: 2, hotline_cargo: null, hotline_ticket: null, active: true, sort_order: 0 },
  ],
  '/admin/vehicle-types': [
    {
      id: 1,
      name: 'Giường 34',
      description: null,
      scope: 'line',
      is_passenger: true,
      is_cargo: false,
      seat_count: 34,
      default_layout_id: null,
      is_active: true,
      deleted_at: null,
    },
  ],
  '/admin/vehicles': [{ id: 1, plate: '67B-000.01', vehicle_type_id: 1, is_active: true, note: null, default_driver_id: null, default_helper_id: null }],
  '/admin/vehicle-staff': [],
  '/admin/price-frames': [
    {
      route_id: 1,
      frame_id: 'f1',
      from_station_ids: [1],
      to_station_ids: [2],
      vehicles: [{ vehicle_type: 'Giường 34', price: 250000, double_seat_price: 0, pending: false }],
    },
  ],
  '/admin/cancel-reasons': [{ id: 7, code: 'IT_KHACH', label: 'Ít khách', applies_to: 'trip', sort_order: 0, is_active: true }],
});
