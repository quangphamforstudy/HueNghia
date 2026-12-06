import { mockApiError, mockCheckFresh } from '@/shared/api';
import { deepClone } from '@/shared/lib';

/**
 * Kho dữ liệu CỤC BỘ của màn Cấu hình nhân sự (loại nhân viên + danh mục quyền theo ERD v3.2) khi dev chạy không có backend: đọc/ghi ở đây,
 * trong bộ nhớ trang (F5 là về dữ liệu ban đầu). Trả về đúng hình dạng JSON của hợp đồng ở employeeTypeApi.ts và mô phỏng các quy tắc chính
 * (tên/mã trùng, chỉ loại có quyền protects_holder mới có quyền được phép cấp, và danh sách đó không chứa quyền protects_holder).
 */

type Row = Record<string, unknown>;

const err = mockApiError;
const clone = deepClone;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const DAY = 86_400_000;

const GROUPS = [
  { key: 'ticket_seat', label: 'Vé & ghế', sort_order: 1 },
  { key: 'trip_management', label: 'Chuyến / phơi xe', sort_order: 2 },
  { key: 'catalog_admin', label: 'Quản lý danh mục (Admin)', sort_order: 3 },
  { key: 'accounting', label: 'Kế toán', sort_order: 4 },
  { key: 'hr_system', label: 'Nhân sự & hệ thống', sort_order: 5 },
  { key: 'agent', label: 'Đại lý', sort_order: 6 },
  { key: 'parking', label: 'Giữ xe', sort_order: 7 },
];
const perm = (key: string, group_key: string, label: string, sort_order: number, protects_holder = false, description: string | null = null) => ({
  key,
  group_key,
  label,
  description,
  protects_holder,
  sort_order,
});
/** Danh mục quyền khởi tạo (30 key: 27 của ERD nhân sự + view_transship, print_transship_list của ERD_Trungchuyen + freeze_trip của ERD_KetPhoi; không có quyền xem mọi trạm: chỉ admin gốc xem mọi trạm). */
const PERMISSIONS = [
  perm('book_ticket', 'ticket_seat', 'Đặt vé', 1),
  perm('sell_ticket', 'ticket_seat', 'Bán vé', 2),
  perm('change_price', 'ticket_seat', 'Đổi giá vé', 3),
  perm('assign_depart_reopen', 'ticket_seat', 'Chỉ định xe, khởi hành, re-open', 4),
  perm(
    'view_transship',
    'ticket_seat',
    'Xem màn Trung chuyển',
    5,
    false,
    'Vào và xem màn Trung chuyển, ghi ghi chú Phòng vé; các quyền trung chuyển và Bán vé đều bao gồm quyền này',
  ),
  perm('transship_pickup', 'ticket_seat', 'Rước trung chuyển', 6),
  perm('transship_assign', 'ticket_seat', 'Chỉ định xe rước', 7),
  perm('print_transship_list', 'ticket_seat', 'In rước (in danh sách rước)', 8),
  perm('print_transship_ticket', 'ticket_seat', 'In vé trung chuyển', 9),
  perm('view_tickets', 'ticket_seat', 'Xem danh sách vé', 10),
  perm('view_customers', 'ticket_seat', 'Xem khách hàng', 11),
  perm('manage_customer_accounts', 'ticket_seat', 'Quản lý tài khoản khách hàng', 17, false, 'Khóa / mở khóa tài khoản đặt vé online của khách, buộc đặt lại mật khẩu, đổi số điện thoại (cần thêm quyền Xem khách hàng)'),
  perm('view_ticket_history', 'ticket_seat', 'Xem phiên bản cũ của vé', 12),
  perm('view_online_orders', 'ticket_seat', 'Xem đơn thanh toán online', 16, false, 'Xem đơn, giao dịch, hoàn tiền, IPN và nhật ký gọi cổng của vé khách đặt online'),
  perm('edit_after_departure', 'ticket_seat', 'Mở Re-open và sửa / hủy / chuyển / hoàn vé đã bán trong Re-open', 13),
  perm('scan_boarding', 'ticket_seat', 'Quét QR lên xe', 14, false, 'Chỉ tài xế / phụ xe của phơi (admin gốc luôn có)'),
  perm('undo_boarding', 'ticket_seat', 'Hoàn tác quét QR lên xe', 15),
  perm('cancel_sold_ticket', 'ticket_seat', 'Hủy vé đã bán', 40, false, 'Hủy ghế của vé đã bán (vé đặt chưa bán không cần quyền này); admin gốc luôn có'),
  perm('create_trip', 'trip_management', 'Tạo chuyến', 1),
  perm('print_trip', 'trip_management', 'In chuyến', 2),
  perm('edit_trip', 'trip_management', 'Sửa chuyến', 3),
  perm('delete_trip', 'trip_management', 'Xóa chuyến', 4),
  perm(
    'view_trip_history',
    'trip_management',
    'Xem lịch sử phơi xe',
    5,
    false,
    'Trang Phòng vé: lịch sử khởi hành, Re-open, diễn biến phơi trong ngày, phơi đã hủy; chỉ xem',
  ),
  perm('freeze_trip', 'trip_management', 'Đóng băng / Kết phơi', 5, false, 'Kết phơi = đóng băng phơi một lần, vĩnh viễn (ERD_KetPhoi P1); admin gốc luôn có'),
  perm('manage_trip_templates', 'trip_management', 'Quản lý phơi mẫu', 6, false, 'Tạo, sửa, xoá phơi mẫu và sinh phơi từ mẫu'),
  perm('manage_stations', 'catalog_admin', 'Quản lý trạm', 1),
  perm('manage_routes', 'catalog_admin', 'Quản lý tuyến', 2),
  perm('manage_prices', 'catalog_admin', 'Quản lý giá', 3),
  perm('manage_schedule', 'catalog_admin', 'Quản lý lịch chạy', 4),
  perm('manage_vehicles', 'catalog_admin', 'Quản lý xe', 5),
  perm('manage_vehicle_types', 'catalog_admin', 'Quản lý loại xe', 6),
  perm('manage_seat_layouts', 'catalog_admin', 'Quản lý sơ đồ ghế', 7),
  perm('view_revenue_overview', 'accounting', 'Xem tổng quan doanh thu', 1),
  perm('manage_thu_ledger', 'accounting', 'Xem sổ doanh thu theo phơi đã đóng băng', 2),
  perm('manage_chi_ledger', 'accounting', 'Xem sổ chi, lập và hủy phiếu chi trực tiếp', 3),
  perm('view_ledgers', 'accounting', 'Xem sổ kế toán', 4),
  perm('approve_revenue', 'accounting', 'Duyệt doanh thu phơi đã đóng băng', 5),
  perm('create_expense_request', 'accounting', 'Tạo yêu cầu chi', 6, false, 'Tạo, sửa, hủy yêu cầu chi của mình'),
  perm('approve_expense_request', 'accounting', 'Duyệt yêu cầu chi', 7, false, 'Duyệt, từ chối, hủy yêu cầu của người khác; không tự duyệt yêu cầu của mình'),
  perm('manage_chi_categories', 'accounting', 'Quản lý nhóm và hạng mục chi', 8),
  perm('manage_ledgers', 'accounting', 'Nhập các sổ nghiệp vụ', 9, false, 'Nhiên liệu, tài sản, công nợ nhà cung cấp, đăng kiểm'),
  perm('manage_hr', 'hr_system', 'Quản lý nhân sự', 1, true, 'Thêm, sửa nhân viên'),
  perm('manage_accounts', 'hr_system', 'Quản lý tài khoản', 2, true, 'Tạo tài khoản, khóa, đặt lại mật khẩu'),
  perm('view_staff_stats', 'hr_system', 'Xem thống kê nhân sự', 4),
  perm('view_activity_logs', 'hr_system', 'Xem nhật ký đăng nhập', 5, false, 'Xem tab Đăng nhập và Sự kiện của mọi tài khoản; chỉ xem'),
  perm('revoke_sessions', 'hr_system', 'Thu hồi (đá) phiên của người dùng', 6, false, 'Không đá được phiên của chính mình, admin gốc và nhóm HR'),
  perm('manage_devices', 'hr_system', 'Chặn và mở chặn thiết bị', 7, false, 'Xem tab Thiết bị; chặn (bắt buộc ghi chú), mở chặn'),
  perm('manage_agents', 'agent', 'Thiết lập đại lý', 1, false, 'Thêm, sửa, ngừng / kích hoạt lại đại lý'),
  perm('view_agent_stats', 'agent', 'Xem thống kê đại lý', 2),
  perm('close_agent_period', 'agent', 'Chốt kỳ thống kê đại lý', 3, false, 'Mở lại kỳ chỉ dành cho admin gốc'),
  perm('manage_agent_debt', 'agent', 'Quản lý công nợ đại lý', 4, false, 'Tạo công nợ, ghi tiền nộp, hủy khoản nợ; điều chỉnh công nợ chỉ admin gốc'),
  perm('access_parking', 'parking', 'Sử dụng Giữ xe', 1, false, 'Xem sổ giữ xe, nhận xe, trả xe, in biên lai và tem dán; xem bảng giá'),
  perm('manage_parking_rates', 'parking', 'Thiết lập giá giữ xe', 2, false, 'Thêm, sửa các khoảng giá theo số ngày'),
];
const PROTECTED = new Set(PERMISSIONS.filter((p) => p.protects_holder).map((p) => p.key));

const type = (id: number, code: string, name: string, permissions: string[] = [], employee_count = 0, over: Row = {}): Row => ({
  id,
  code,
  name,
  requires_license: false,
  is_active: true,
  note: null,
  permissions,
  grantable_permissions: [],
  employee_count,
  created_at: new Date(Date.now() - 90 * DAY).toISOString(),
  updated_at: new Date(Date.now() - 90 * DAY).toISOString(),
  ...over,
});

/** 10 loại gốc của dữ liệu demo (quyền rỗng, admin gán sau; 0 quyền là hợp lệ) + 1 loại nhóm HR (tab Loại nhân viên ẩn). */
const types: Row[] = [
  type(1, 'hr', 'Nhân sự', ['manage_hr', 'manage_accounts', 'view_staff_stats', 'view_activity_logs'], 2, {
    grantable_permissions: ['book_ticket', 'sell_ticket'],
  }),
  type(2, 'ticket', 'Nhân viên vé', [], 8),
  type(3, 'driver', 'Tài xế tuyến', [], 12, { requires_license: true }),
  type(4, 'helper', 'Phụ xe', [], 9),
  type(5, 'shuttle_driver', 'Tài xế trung chuyển', [], 4, { requires_license: true }),
  type(6, 'call_center', 'Nhân viên tổng đài', ['book_ticket'], 5),
  type(7, 'ticket_office', 'Nhân viên phòng vé', ['sell_ticket'], 8),
  type(8, 'shuttle_dispatch', 'Điều hành trung chuyển', ['transship_assign'], 2),
  type(9, 'dispatch_manager', 'Quản lý điều hành', [], 0, { is_active: false, note: 'Đã ngừng dùng' }),
  type(10, 'accountant', 'Kế toán', ['view_ledgers'], 1),
  type(11, 'cashier', 'Thu ngân'),
];

function apply(row: Row, b: Row) {
  const name = str(b.name);
  if (types.some((t) => t !== row && String(t.name).toLowerCase() === name.toLowerCase())) throw err(409, 'NAME_EXISTS', 'Tên loại nhân viên đã tồn tại.');
  const permissions = Array.isArray(b.permissions) ? (b.permissions as string[]) : [];
  // Loại nhóm HR = có quyền protects_holder: chỉ loại này có danh sách quyền được phép cấp (không chứa quyền protects_holder).
  const isHr = permissions.some((k) => PROTECTED.has(k));
  const grantable_permissions = isHr && Array.isArray(b.grantable_permissions) ? (b.grantable_permissions as string[]).filter((k) => !PROTECTED.has(k)) : [];
  Object.assign(row, {
    name,
    requires_license: !!b.requires_license,
    is_active: b.is_active !== false,
    note: str(b.note) || null,
    permissions,
    grantable_permissions,
  });
}

/**
 * Sinh employee_types.code từ tên như backend sẽ làm: bỏ dấu, chữ thường, ký tự khác thành "_", đúng CHECK ^[a-z][a-z0-9_]{1,31}$;
 * trùng mã đã có thì thêm _2, _3...
 */
export function typeCodeFromName(name: string, taken: (code: string) => boolean): string {
  let base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/^[a-z]/.test(base)) base = `loai_${base}`.replace(/_+$/, '');
  base = base.slice(0, 32);
  let code = base;
  for (let n = 2; taken(code); n++) code = `${base.slice(0, 32 - String(n).length - 1)}_${n}`;
  return code;
}

/** Loại nhân viên theo id (kho nhân viên kiểm requires_license, is_active). */
export const employeeTypeInfo = (id: number): Row | undefined => types.find((t) => t.id === id);

/** Xử lý một "request" của màn này; trả undefined nếu đường dẫn không thuộc màn này. */
export function handleEmployeeTypeRequest(path: string, method: string, body: unknown): unknown {
  const b = (body ?? {}) as Row;
  if (method === 'GET') {
    if (path === '/admin/permission-groups') return clone(GROUPS);
    if (path === '/admin/permission-catalog') return clone(PERMISSIONS);
    if (path === '/admin/employee-types') return clone(types);
    const one = /^\/admin\/employee-types\/(\d+)$/.exec(path); // A4: GET theo id
    if (one) {
      const row = types.find((t) => t.id === Number(one[1]));
      if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy loại nhân viên.');
      return clone(row);
    }
    return undefined;
  }
  if (method === 'POST' && path === '/admin/employee-types') {
    const row = type(Math.max(0, ...types.map((t) => Number(t.id))) + 1, '', '', [], 0, { created_at: new Date().toISOString() });
    apply(row, b);
    row.code = typeCodeFromName(String(row.name), (c) => types.some((t) => t.code === c));
    types.push(row);
    return null;
  }
  const m = /^\/admin\/employee-types\/(\d+)$/.exec(path);
  if (method === 'PATCH' && m) {
    const row = types.find((t) => t.id === Number(m[1]));
    if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy loại nhân viên.');
    mockCheckFresh(row.updated_at, b); // C1
    apply(row, b);
    row.updated_at = new Date().toISOString();
    return null;
  }
  return undefined;
}
