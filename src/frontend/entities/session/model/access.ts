import { ROUTES } from '@/shared/config';
import { useSessionState } from './sessionStore';
import type { Session } from './types';

/**
 * Danh mục quyền khởi tạo (ERD Nhân sự & phân quyền v3.0 — 27 key + các khóa thêm sau, Plan/ERD_NhanSu_PhanQuyen.mmd). Backend là nguồn gốc:
 * key mới thêm ở backend thì thêm vào đây khi frontend cần dùng. Gõ sai key → lỗi biên dịch.
 */
export const PERMISSION_KEYS = [
  // ticket_seat — Vé & ghế
  'book_ticket',
  'sell_ticket',
  'change_price',
  'cancel_sold_ticket',
  'assign_depart_reopen',
  'transship_pickup',
  'transship_assign',
  'print_transship_ticket',
  // ERD_Trungchuyen TC-17 / TC-C22 — khóa MỚI, chưa có trong ERD nhân sự v3.0: backend cần thêm vào danh mục quyền (frontend đã thêm ô tick ở bản giả lập).
  'view_transship',
  'print_transship_list',
  // ERD_DatVe B16, quyết định 17 — khóa xem + khóa sửa sau khởi hành (không gán mặc định cho loại nhân viên nào)
  'view_tickets',
  'view_customers',
  // C35 tài khoản khách đặt vé online: khóa / mở khóa, buộc đặt lại mật khẩu, đổi SĐT (xem danh sách vẫn dùng view_customers) — backend cần thêm vào danh mục quyền.
  'manage_customer_accounts',
  // C32 đặt vé online: xem đơn thanh toán online (đơn, giao dịch VNPAY, hoàn tiền) — backend đã có trong seed.
  'view_online_orders',
  'view_ticket_history',
  'edit_after_departure',
  // QR lên xe (backend mục 17): quét / hoàn tác — không cấp mặc định.
  'scan_boarding',
  'undo_boarding',
  // trip_management — Chuyến / phơi xe
  'create_trip',
  'print_trip',
  'edit_trip',
  'delete_trip',
  // C4: khóa riêng cho phơi mẫu (tạo / sửa / xoá / sinh phơi từ mẫu); chỉ có create_trip → 403 ở các API phơi mẫu.
  'manage_trip_templates',
  // ERD_Phoi (31/10/2026): trang Admin > Phòng vé, chỉ đọc — backend cần thêm vào danh mục quyền (nhóm trip_management).
  'view_trip_history',
  // ERD_KetPhoi P1 — khóa RIÊNG cho Đóng băng / Kết phơi, chưa có trong ERD nhân sự v3.0: backend cần thêm vào danh mục quyền.
  'freeze_trip',
  // catalog_admin — Quản lý danh mục
  'manage_stations',
  'manage_routes',
  'manage_prices',
  'manage_schedule',
  'manage_vehicles',
  'manage_vehicle_types',
  'manage_seat_layouts',
  // accounting — Kế toán
  'view_revenue_overview',
  'manage_thu_ledger',
  'manage_chi_ledger',
  'view_ledgers',
  // hr_system — Nhân sự & hệ thống
  'manage_hr',
  'manage_accounts',
  'view_staff_stats',
  'view_activity_logs',
  // ERD_NhatKyHoatDong v4.2 — hai khóa của phần đăng nhập (nhóm hr_system): backend cần có trong danh mục quyền.
  'revoke_sessions',
  'manage_devices',
  // ERD_DaiLy A11 — nhóm khóa riêng cho Đại lý (tên khóa là ĐỀ XUẤT): backend cần thêm vào danh mục quyền.
  'manage_agents',
  'view_agent_stats',
  'close_agent_period',
  'manage_agent_debt',
  // ERD_GiuXe — nhóm khóa Giữ xe (key seed theo ERD): backend cần thêm vào danh mục quyền (nhóm permission_groups.key = parking).
  'access_parking',
  'manage_parking_rates',
  // ERD_KeToan K15 — 5 khóa MỚI của nhóm Kế toán: backend cần thêm vào danh mục quyền.
  'approve_revenue',
  'create_expense_request',
  'approve_expense_request',
  'manage_chi_categories',
  'manage_ledgers',
] as const;
export type KnownPermission = (typeof PERMISSION_KEYS)[number];

/**
 * Vai trò backend gửi cho admin gốc (users.is_root). Phiên chưa có is_root nên nhận theo vai trò này (đổi khi phiên trả is_root).
 * Xét cả id: người khác nhận LOẠI nhân viên làm vai trò (id tự tăng ≥ 1), mà loại tên "Admin" cũng sinh ra code 'admin'.
 */
export const ROOT_ROLE_CODE = 'admin';
export const ROOT_ROLE_ID = 0;

export const isRootAdmin = (s: Session): boolean => s.user.role.code === ROOT_ROLE_CODE && s.user.role.id === ROOT_ROLE_ID;

/**
 * Quyền hiệu lực (ERD): admin gốc có mọi quyền; người khác chỉ có quyền của loại nhân viên (backend tính sẵn trong
 * `session.permissions`). Đang bị buộc đổi mật khẩu thì chưa dùng được quyền nào.
 * Frontend chỉ ẩn/chặn giao diện — backend vẫn phải kiểm quyền ở từng API.
 */
export function hasPermission(s: Session | null, key: KnownPermission): boolean {
  if (!s || s.user.mustChangePassword) return false;
  return isRootAdmin(s) || s.permissions.includes(key);
}

/**
 * Trang Admin → quyền cần có, theo thứ tự menu (trang đầu tiên được phép là trang vào sau đăng nhập).
 * Một trang có thể có nhiều dòng: có MỘT trong các quyền đó là vào được.
 */
export const ADMIN_PAGE_PERMISSIONS: ReadonlyArray<readonly [path: string, permission: KnownPermission]> = [
  // ERD_DatVe B16: sell_ticket bao gồm book_ticket — có một trong hai là vào được màn Đặt vé.
  [ROUTES.booking, 'book_ticket'],
  [ROUTES.booking, 'sell_ticket'],
  // Kết phơi / Khởi hành / Re-open nằm trên màn Đặt vé: người chỉ có các khóa này vẫn phải vào được để làm việc của mình (ERD_KetPhoi P1).
  [ROUTES.booking, 'freeze_trip'],
  [ROUTES.booking, 'assign_depart_reopen'],
  [ROUTES.booking, 'edit_after_departure'],
  // Tab Trung chuyển trong phơi (in vé trung chuyển theo phơi) — người chỉ có khóa trung chuyển vẫn phải vào được màn Đặt vé; khớp readGate ở backend booking.ts.
  [ROUTES.booking, 'print_transship_ticket'],
  [ROUTES.adminStations, 'manage_stations'],
  [ROUTES.adminRoutes, 'manage_routes'],
  // TODO(backend/ERD): ERD_Phoi dùng key trip.view / trip.create / trip.cancel… chưa có trong danh mục (ERD nhân sự: nhóm
  // trip_management = create_trip, print_trip, edit_trip, delete_trip). Tạm dùng key hiện có; đổi khi backend chốt danh mục.
  [ROUTES.adminTrips, 'create_trip'],
  [ROUTES.adminTrips, 'edit_trip'],
  [ROUTES.adminTrips, 'delete_trip'],
  [ROUTES.adminTrips, 'manage_trip_templates'],
  [ROUTES.adminPricing, 'manage_prices'],
  [ROUTES.adminTicketOffice, 'view_trip_history'],
  [ROUTES.adminCustomers, 'view_customers'],
  [ROUTES.adminOnlineOrders, 'view_online_orders'],
  // ERD_Trungchuyen TC-17 / TC-21 (a): vào màn Trung chuyển cần view_transship; transship_pickup / transship_assign / print_transship_list /
  // print_transship_ticket và sell_ticket (thêm 29/10/2026: tổng đài chỉ có sell_ticket vẫn vào để Chỉ định xe) đều BAO GỒM view_transship.
  [ROUTES.adminTransship, 'view_transship'],
  [ROUTES.adminTransship, 'sell_ticket'],
  [ROUTES.adminTransship, 'transship_pickup'],
  [ROUTES.adminTransship, 'transship_assign'],
  [ROUTES.adminTransship, 'print_transship_list'],
  [ROUTES.adminTransship, 'print_transship_ticket'],
  [ROUTES.adminVehicles, 'manage_vehicles'],
  [ROUTES.adminVehicleTypes, 'manage_vehicle_types'],
  [ROUTES.adminSeatLayouts, 'manage_seat_layouts'],
  // ERD quy tắc i: không có quyền riêng cho loại nhân viên — HR có manage_hr sửa loại thường trong trần ủy quyền.
  [ROUTES.adminStaffConfig, 'manage_hr'],
  // Thông báo tuyển dụng (ERD_TuyenDung) chưa có khoá riêng trong danh mục 27 khoá — tạm theo manage_hr (nhân sự); đề nghị khoá riêng ở BACKEND_TODO C30.
  [ROUTES.adminRecruitment, 'manage_hr'],
  // Cài đặt trang khách: backend (public.ts ADMIN_KEY) dùng manage_hr như Tuyển dụng.
  [ROUTES.adminSiteSettings, 'manage_hr'],
  [ROUTES.adminStaff, 'manage_hr'],
  [ROUTES.adminAccounts, 'manage_accounts'],
  [ROUTES.adminStaffStats, 'view_staff_stats'],
  [ROUTES.adminAgentSetup, 'manage_agents'],
  [ROUTES.adminAgentStats, 'view_agent_stats'],
  [ROUTES.adminAgentStats, 'close_agent_period'],
  [ROUTES.adminAgentDebt, 'manage_agent_debt'],
  // ERD_GiuXe: access_parking dùng được module (xem, nhận / trả xe, in); manage_parking_rates sửa bảng giá — người chỉ có khóa này vẫn vào được trang (mở sẵn tab Thiết lập giá).
  [ROUTES.adminParking, 'access_parking'],
  [ROUTES.adminParking, 'manage_parking_rates'],
  // ERD_KeToan K15: mỗi trang kế toán có MỘT trong các khóa là vào được; khối/nút bên trong trang ẩn theo từng khóa.
  [ROUTES.adminExpenseRequests, 'create_expense_request'],
  [ROUTES.adminRevenue, 'manage_thu_ledger'],
  [ROUTES.adminRevenue, 'approve_revenue'],
  [ROUTES.adminExpenses, 'manage_chi_ledger'],
  [ROUTES.adminExpenses, 'approve_expense_request'],
  [ROUTES.adminExpenses, 'manage_chi_categories'],
  [ROUTES.adminAccountingReports, 'view_revenue_overview'],
  [ROUTES.adminLedgers, 'view_ledgers'],
  [ROUTES.adminLedgers, 'manage_ledgers'],
  [ROUTES.adminActivity, 'view_activity_logs'],
  [ROUTES.adminActivity, 'manage_devices'],
  // Các trang còn lại của khu Đặt vé (cùng thanh trên với /dat-ve). Đặt cuối bảng để không thành trang vào sau đăng nhập.
  // TODO(ERD B34): tab Lịch sử là của mọi nhân viên có trạm (không cần khóa) — tạm theo quyền đặt / bán vé như /dat-ve.
  // Tab Trung chuyển trên thanh Đặt vé = trang Trung chuyển Admin (ERD_Trungchuyen TC-17: có ở cả Phòng vé lẫn Admin) → cùng quyền.
  // KHÔNG còn book_ticket: đặt vé không bao gồm view_transship nên vào sẽ bị 403.
  [ROUTES.bookingTransship, 'view_transship'],
  [ROUTES.bookingTransship, 'sell_ticket'],
  [ROUTES.bookingTransship, 'transship_pickup'],
  [ROUTES.bookingTransship, 'transship_assign'],
  [ROUTES.bookingTransship, 'print_transship_list'],
  [ROUTES.bookingTransship, 'print_transship_ticket'],
  [ROUTES.bookingHistory, 'book_ticket'],
  [ROUTES.bookingHistory, 'sell_ticket'],
  // Tìm kiếm vé khách hàng (ô tìm kiếm thanh trên) đọc /booking/history?q= → cùng quyền trang Lịch sử.
  [ROUTES.bookingSearch, 'book_ticket'],
  [ROUTES.bookingSearch, 'sell_ticket'],
  // ERD_KetCa S1: nút Kết ca chỉ cho người có sell_ticket, book_ticket hoặc assign_depart_reopen (admin gốc đủ). Người KHÔNG có khóa thì không cần kết
  // ca (chủ chốt 30/10/2026) — không có ngoại lệ 'còn dòng chưa đếm'. Frontend chỉ ẩn / chặn giao diện.
  [ROUTES.bookingShift, 'book_ticket'],
  [ROUTES.bookingShift, 'sell_ticket'],
  [ROUTES.bookingShift, 'assign_depart_reopen'],
  // Quét QR lên xe (C18): chỉ tài xế / phụ xe của phơi (backend kiểm từng lần quét). Đặt cuối bảng để người có quyền admin không bị đưa vào trang này sau đăng nhập;
  // người CHỈ có khóa này (lơ xe) thì đây là trang vào duy nhất.
  [ROUTES.boardingScan, 'scan_boarding'],
  // Phơi xe trong khu Đặt vé = trang Phơi xe Admin → cùng quyền.
  [ROUTES.bookingTrips, 'create_trip'],
  [ROUTES.bookingTrips, 'edit_trip'],
  [ROUTES.bookingTrips, 'delete_trip'],
  [ROUTES.bookingTrips, 'manage_trip_templates'],
];

/** Vào được trang `path` không. Trang không có trong bảng (chưa gắn quyền, vd mục giữ chỗ) → chỉ admin gốc. */
export function canAccessPath(s: Session | null, path: string): boolean {
  if (!s || s.user.mustChangePassword) return false;
  if (isRootAdmin(s)) return true;
  const target = path.replace(/\/+$/, '');
  return ADMIN_PAGE_PERMISSIONS.some(([p, key]) => p === target && hasPermission(s, key));
}

/** Trang vào khi mở /admin hoặc sau đăng nhập (ERD: suy từ quyền hiệu lực, không lưu). null = không có trang nào. */
export function firstAllowedPath(s: Session | null): string | null {
  if (!s || s.user.mustChangePassword) return null;
  if (isRootAdmin(s)) return ROUTES.adminStaff;
  return ADMIN_PAGE_PERMISSIONS.find(([, key]) => hasPermission(s, key))?.[0] ?? null;
}

/** Phiên hiện tại (null nếu chưa đăng nhập) — tiện cho các hàm trên trong component. */
export function useSession(): Session | null {
  const state = useSessionState();
  return state.status === 'authenticated' ? state.session : null;
}

export function usePermission(key: KnownPermission): boolean {
  return hasPermission(useSession(), key);
}
