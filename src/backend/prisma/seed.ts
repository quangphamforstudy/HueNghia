// Dữ liệu khởi đầu: danh mục quyền, trạng thái làm việc, loại nhân viên, admin gốc và dữ liệu mẫu.
// SEED_MINIMAL=1 chỉ tạo danh mục quyền/trạng thái và admin gốc; SEED_DEMO=0 bỏ dữ liệu mẫu nhân sự.
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { employeeCode, typeCodeFromName } from '../src/common/hr-rules';
import { directionCode, regionCode, stationCode, stopCode } from '../src/common/network-rules';
import { seedClosing } from './seed-closing';

try {
  process.loadEnvFile();
} catch {
  /* biến môi trường do hệ thống cấp */
}

const prisma = new PrismaClient();

const GROUPS: [key: string, label: string][] = [
  ['ticket_seat', 'Vé & ghế'], ['trip_management', 'Chuyến / phơi xe'], ['catalog_admin', 'Quản lý danh mục (Admin)'], ['accounting', 'Kế toán'], ['hr_system', 'Nhân sự & hệ thống'], ['agent', 'Đại lý'], ['parking', 'Giữ xe'],
];

// [key, nhóm, nhãn, mô tả, protects_holder]; thứ tự trong nhóm = thứ tự khai báo. 27 key (không có quyền xem mọi trạm: chỉ admin gốc xem mọi trạm).
// Khớp entities/staff/api/employeeTypeStore.ts của frontend.
const PERMISSIONS: [string, string, string, string | null, boolean][] = [
  ['book_ticket', 'ticket_seat', 'Đặt vé', null, false],
  ['sell_ticket', 'ticket_seat', 'Bán vé', null, false],
  ['change_price', 'ticket_seat', 'Đổi giá vé', null, false],
  ['assign_depart_reopen', 'ticket_seat', 'Chỉ định xe, khởi hành, re-open', null, false],
  ['view_transship', 'ticket_seat', 'Xem màn Trung chuyển', 'Vào và xem màn Trung chuyển, ghi ghi chú Phòng vé; các quyền trung chuyển và Bán vé đều bao gồm quyền này', false],
  ['transship_pickup', 'ticket_seat', 'Rước trung chuyển', null, false],
  ['transship_assign', 'ticket_seat', 'Chỉ định xe rước', null, false],
  ['print_transship_list', 'ticket_seat', 'In rước (in danh sách rước)', null, false],
  ['print_transship_ticket', 'ticket_seat', 'In vé trung chuyển', null, false],
  // ERD_DatVe B16, quyết định 17: khóa xem + khóa sửa sau khởi hành. KHÔNG gán mặc định cho loại nhân viên nào (HR cấp).
  ['view_tickets', 'ticket_seat', 'Xem danh sách vé', null, false],
  ['view_customers', 'ticket_seat', 'Xem khách hàng', null, false],
  ['view_ticket_history', 'ticket_seat', 'Xem phiên bản cũ của vé', null, false],
  ['scan_boarding', 'ticket_seat', 'Quét QR xác nhận khách lên xe', 'Chỉ tài xế / phụ xe của phơi (hoặc admin gốc) quét được', false],
  ['undo_boarding', 'ticket_seat', 'Hoàn tác khách đã lên xe', null, false],
  ['cancel_sold_ticket', 'ticket_seat', 'Hủy vé đã bán', 'Hủy ghế của vé đã bán (vé đặt chưa bán không cần khóa này); luôn bắt buộc, không phụ thuộc cờ kiểm quyền; admin gốc luôn có', false],
  ['edit_after_departure', 'ticket_seat', 'Mở Re-open và sửa / hủy / chuyển / hoàn vé đã bán trong Re-open', null, false],
  ['access_parking', 'parking', 'Dùng Giữ xe', 'Xem sổ giữ xe và bảng giá, nhận xe, trả xe, in tem; admin gốc luôn có', false],
  ['manage_parking_rates', 'parking', 'Sửa bảng giá Giữ xe', 'Tạo / sửa / sắp thứ tự các khoảng giá theo số ngày gửi; admin gốc luôn có', false],
  ['create_trip', 'trip_management', 'Tạo chuyến', null, false],
  ['print_trip', 'trip_management', 'In chuyến', null, false],
  ['edit_trip', 'trip_management', 'Sửa chuyến', null, false],
  ['delete_trip', 'trip_management', 'Xóa chuyến', null, false],
  ['manage_trip_templates', 'trip_management', 'Quản lý phơi mẫu', 'Tạo / sửa / xóa phơi mẫu và sinh phơi từ phơi mẫu; admin gốc luôn có', false],
  // ERD_KetPhoi P1: khóa RIÊNG cho Đóng băng / Kết phơi (admin gốc luôn có). KHÔNG gán mặc định cho loại nhân viên nào (HR cấp).
  ['freeze_trip', 'trip_management', 'Đóng băng / Kết phơi', 'Kết phơi = đóng băng phơi một lần, vĩnh viễn (ERD_KetPhoi P1); admin gốc luôn có', false],
  ['manage_stations', 'catalog_admin', 'Quản lý trạm', null, false],
  ['manage_routes', 'catalog_admin', 'Quản lý tuyến', null, false],
  ['manage_prices', 'catalog_admin', 'Quản lý giá', null, false],
  ['manage_schedule', 'catalog_admin', 'Quản lý lịch chạy', null, false],
  ['manage_vehicles', 'catalog_admin', 'Quản lý xe', null, false],
  ['manage_vehicle_types', 'catalog_admin', 'Quản lý loại xe', null, false],
  ['manage_seat_layouts', 'catalog_admin', 'Quản lý sơ đồ ghế', null, false],
  ['view_revenue_overview', 'accounting', 'Xem tổng quan doanh thu', null, false],
  ['manage_thu_ledger', 'accounting', 'Quản lý sổ thu', null, false],
  ['manage_chi_ledger', 'accounting', 'Quản lý sổ chi', null, false],
  ['view_ledgers', 'accounting', 'Xem sổ kế toán', null, false],
  ['manage_hr', 'hr_system', 'Quản lý nhân sự', 'Thêm, sửa nhân viên', true],
  ['manage_accounts', 'hr_system', 'Quản lý tài khoản', 'Tạo tài khoản, khóa, đặt lại mật khẩu', true],
  ['view_staff_stats', 'hr_system', 'Xem thống kê nhân sự', null, false],
  ['view_activity_logs', 'hr_system', 'Xem nhật ký', null, false],
  // ERD_NhatKyHoatDong v4.2 / ERD_DaiLy A11 / ERD_KeToan K15: khóa MỚI, KHÔNG gán mặc định cho loại nhân viên nào (HR cấp).
  ['view_trip_history', 'trip_management', 'Xem lịch sử phơi xe', 'Trang Phòng vé: lịch sử khởi hành, Re-open, diễn biến phơi trong ngày, phơi đã hủy', false],
  ['revoke_sessions', 'hr_system', 'Thu hồi (đá) phiên của người dùng', null, false],
  ['manage_devices', 'hr_system', 'Chặn và mở chặn thiết bị', null, false],
  ['manage_agents', 'agent', 'Thiết lập đại lý', null, false],
  ['view_agent_stats', 'agent', 'Xem thống kê đại lý', null, false],
  ['close_agent_period', 'agent', 'Chốt kỳ thống kê đại lý', null, false],
  ['manage_agent_debt', 'agent', 'Quản lý công nợ đại lý', null, false],
  ['approve_revenue', 'accounting', 'Duyệt doanh thu phơi đã đóng băng', null, false],
  ['create_expense_request', 'accounting', 'Tạo yêu cầu chi', null, false],
  ['approve_expense_request', 'accounting', 'Duyệt yêu cầu chi', null, false],
  ['manage_chi_categories', 'accounting', 'Quản lý nhóm và hạng mục chi', null, false],
  ['manage_ledgers', 'accounting', 'Nhập các sổ nghiệp vụ', null, false],
  // ERD_ThanhToanOnline T6 (C32): khóa MỚI, không gán mặc định cho loại nhân viên nào; admin gốc luôn có. Khớp migration 20261203090000_online_payment.
  ['view_online_orders', 'ticket_seat', 'Xem đơn thanh toán online', 'Xem đơn, giao dịch, hoàn tiền, IPN và nhật ký gọi API của vé đặt online; admin gốc luôn có', false],
  // C35: khóa MỚI cho tài khoản khách. Khớp migration 20261204090000_customer_accounts.
  ['manage_customer_accounts', 'ticket_seat', 'Quản lý tài khoản khách', 'Khóa / mở khóa tài khoản khách, buộc đặt lại mật khẩu, đổi SĐT khi khách mất số, gửi lại tin Zalo; admin gốc luôn có', false],
];

const STATUSES: [code: string, name: string, locks: boolean][] = [['working', 'Đang làm việc', false], ['suspended', 'Tạm ngưng', true], ['left', 'Nghỉ việc', true]];

// 10 loại gốc của dữ liệu demo (quyền rỗng, admin gán sau; 0 quyền hợp lệ) + loại nhóm HR — lấy từ dữ liệu giả của frontend (employeeTypeStore.ts).
const TYPES: { name: string; permissions: string[]; grantable?: string[]; license?: boolean; active?: boolean; note?: string }[] = [
  { name: 'Nhân sự', permissions: ['manage_hr', 'manage_accounts', 'view_staff_stats', 'view_activity_logs'], grantable: ['book_ticket', 'sell_ticket'] },
  { name: 'Nhân viên vé', permissions: [] },
  { name: 'Tài xế tuyến', permissions: [], license: true },
  { name: 'Phụ xe', permissions: [] },
  { name: 'Tài xế trung chuyển', permissions: [], license: true },
  { name: 'Nhân viên tổng đài', permissions: ['book_ticket'] },
  { name: 'Nhân viên phòng vé', permissions: ['sell_ticket'] },
  { name: 'Điều hành trung chuyển', permissions: ['transship_assign'] },
  { name: 'Quản lý điều hành', permissions: [], active: false, note: 'Đã ngừng dùng' },
  { name: 'Kế toán', permissions: ['view_ledgers'] },
  { name: 'Thu ngân', permissions: [] },
];
// Mã loại của dữ liệu demo cũ: giữ để tương thích (phụ xe do M06 chọn theo mã 'helper', xem VehiclesService.staff).
const LEGACY_TYPE_CODE: Record<string, string> = { 'Nhân sự': 'hr', 'Nhân viên vé': 'ticket', 'Tài xế tuyến': 'driver', 'Phụ xe': 'helper', 'Tài xế trung chuyển': 'shuttle_driver', 'Nhân viên tổng đài': 'call_center', 'Nhân viên phòng vé': 'ticket_office', 'Điều hành trung chuyển': 'shuttle_dispatch', 'Quản lý điều hành': 'dispatch_manager', 'Kế toán': 'accountant', 'Thu ngân': 'cashier' };

// Nhân viên + tài khoản mẫu (dữ liệu giả của frontend: employeeStore.ts + accountStore.ts). Trạm theo TÊN trạm (khớp seedNetwork), khu vực theo mã.
const EMPLOYEES: {
  name: string; type: string; phone: string; email?: string; license?: string; expiry?: string; status?: string; left?: string; note?: string;
  stations?: string[]; primary?: string; regions?: string[]; user?: { username: string; mustChange?: boolean; lockReason?: string; lastLoginDaysAgo?: number };
}[] = [
  { name: 'Phạm Thu Hà', type: 'Nhân sự', phone: '0901000001', email: 'ha.pham@huenghia.vn', stations: ['Bến xe Miền Đông'], primary: 'Bến xe Miền Đông', regions: ['SG', 'BD', 'CT', 'AG'], user: { username: 'ha.hr', lastLoginDaysAgo: 0 } },
  { name: 'Nguyễn Văn An', type: 'Nhân viên tổng đài', phone: '0901000002', stations: ['Bến xe Miền Đông'], primary: 'Bến xe Miền Đông', user: { username: 'an.tongdai', mustChange: true } },
  { name: 'Trần Thị Bích', type: 'Nhân viên phòng vé', phone: '0901000003', email: 'bich.tran@huenghia.vn', stations: ['Bến xe Miền Đông'], primary: 'Bến xe Miền Đông', regions: ['SG'], user: { username: 'bich.phongve', lockReason: 'Nghi lộ mật khẩu', lastLoginDaysAgo: 9 } },
  { name: 'Lê Văn Cường', type: 'Tài xế tuyến', phone: '0901000004', license: 'FC', expiry: '2027-05-20', stations: ['Bến xe Bình Dương'], primary: 'Bến xe Bình Dương' },
  { name: 'Võ Minh Dũng', type: 'Tài xế tuyến', phone: '0901000005', license: 'E', expiry: '2026-11-02', stations: ['Bến xe Long Xuyên'], primary: 'Bến xe Long Xuyên' },
  { name: 'Đặng Quốc Em', type: 'Phụ xe', phone: '0901000006', status: 'suspended', note: 'Nghỉ ốm dài ngày', stations: ['Bến xe Long Xuyên'], primary: 'Bến xe Long Xuyên', user: { username: 'em.phuxe', lastLoginDaysAgo: 30 } },
  { name: 'Hoàng Thị Phương', type: 'Nhân viên vé', phone: '0901000007', status: 'left', left: '2026-08-31' },
  { name: 'Phạm Văn Giang', type: 'Phụ xe', phone: '0901000008', stations: ['Bến xe Miền Đông'], primary: 'Bến xe Miền Đông' }, // phụ xe đang làm việc, để gán cho phơi mẫu
];

// ---- Dữ liệu mẫu Thiết lập vận tải (lấy từ dữ liệu giả cũ của frontend). Chỉ thêm cái còn thiếu, không ghi đè dữ liệu đã sửa. ----
const LAYOUTS: [id: number, name: string, seats: number, deck: boolean, content: string][] = [
  [1, 'Sơ đồ xe 34 giường', 34, true, '34 giường 2 tầng'], [2, 'Sơ đồ xe 36 giường', 36, true, '36 giường 2 tầng'],
  [3, 'Sơ đồ xe 40 giường', 40, true, '40 giường 2 tầng'], [4, 'Sơ đồ xe 41 giường', 41, true, '41 giường 2 tầng'],
  [5, 'Sơ đồ xe 44 giường', 44, true, '44 giường 2 tầng'], [6, 'Sơ đồ xe limousine 11 chỗ', 11, false, 'Limousine 11 chỗ 1 tầng'],
  [7, 'Sơ đồ xe limousine 19 chỗ', 19, false, 'Limousine 19 chỗ 1 tầng'], [8, 'Sơ đồ xe limousine 28 chỗ', 28, false, 'Limousine 28 chỗ 1 tầng'],
  [9, 'Sơ đồ xe limousine 9 chỗ', 9, false, 'Limousine 9 chỗ 1 tầng'], [10, 'Sơ đồ xe thường 16 chỗ', 16, false, 'Xe thường 16 chỗ'],
  [11, 'Sơ đồ xe thường 26 chỗ', 26, false, 'Xe thường 26 chỗ'], [12, 'Sơ đồ xe thường 28 chỗ', 28, false, 'Xe thường 28 chỗ'],
  [13, 'Sơ đồ xe thường 47 chỗ', 47, true, '47 chỗ 2 tầng'], [14, 'Sơ đồ xe VIP 24 phòng', 24, true, 'VIP 24 phòng 2 tầng'],
  [17, 'Sơ đồ xe limousine 18 chỗ', 18, false, 'Limousine 18 chỗ 1 tầng'], [18, 'Sơ đồ xe ghế ngồi 45 chỗ', 45, false, 'Ghế ngồi 45 chỗ 1 tầng'],
];

const VEHICLE_TYPES: [name: string, seats: number, scope: 'line' | 'shuttle'][] = [
  ['Limousine 24 Phòng', 24, 'line'], ['Giường nằm 34 chỗ', 34, 'line'], ['Ghế ngồi 45 chỗ', 45, 'line'],
  ['Limousine 34 giường', 34, 'line'], ['Xe thường 36 giường', 36, 'line'], ['Xe thường 40 giường', 40, 'line'],
  ['Xe thường 41 giường', 41, 'line'], ['Xe VIP 24 phòng', 24, 'line'], ['Xe 44 giường', 44, 'line'],
  ['Xe Limousine 9 chỗ', 9, 'line'], ['Xe Limousine 11 chỗ', 11, 'line'], ['Xe Limousine 19 chỗ', 19, 'line'],
  ['Xe Limousine 28 chỗ', 28, 'line'], ['Xe thường 16 chỗ', 16, 'line'], ['Xe thường 26 chỗ', 26, 'line'],
  ['Xe thường 28 chỗ', 28, 'line'], ['Xe thường 47 chỗ', 47, 'line'], ['Xe Limousine 18 chỗ', 18, 'line'],
  ['Xe 16 chỗ', 16, 'shuttle'], ['Xe 7 chỗ', 7, 'shuttle'], ['Xe 29 chỗ', 29, 'shuttle'], ['Xe Limousine 9 chỗ (trung chuyển)', 9, 'shuttle'],
];

const VEHICLES: [plate: string, type: string][] = [
  ['51F-123.45', 'Limousine 24 Phòng'], ['50H-678.90', 'Giường nằm 34 chỗ'], ['50H-345.67', 'Ghế ngồi 45 chỗ'],
  ['51F-234.56', 'Limousine 24 Phòng'], ['50H-789.01', 'Giường nằm 34 chỗ'], ['51F-222.33', 'Limousine 24 Phòng'],
  ['51B-666.66', 'Xe 16 chỗ'], ['51B-777.77', 'Xe 16 chỗ'], ['50H-888.88', 'Xe 29 chỗ'],
  ['51B-999.99', 'Xe 7 chỗ'], ['51B-111.11', 'Xe 16 chỗ'], ['51B-222.22', 'Xe Limousine 9 chỗ (trung chuyển)'],
];

/** 2 tầng → A1..A⌈n/2⌉ (tầng 1) + B1.. (tầng 2); 1 tầng → A1..An. */
function layoutSeatCodes(count: number, deck: boolean) {
  const down = deck ? Math.ceil(count / 2) : count;
  return [
    ...Array.from({ length: down }, (_, i) => ({ code: `A${i + 1}`, floor: 1 })),
    ...Array.from({ length: count - down }, (_, i) => ({ code: `B${i + 1}`, floor: 2 })),
  ];
}

async function seedTransport() {
  const layoutIds = new Map<number, bigint>(); // id cũ → id mới
  for (const [oldId, name, n, deck, content] of LAYOUTS) {
    const l =
      (await prisma.seatLayout.findFirst({ where: { name, deleted_at: null } })) ??
      (await prisma.seatLayout.create({
        data: {
          name, description: content, is_double_deck: deck, cols_per_row: n > 24 ? 3 : 2, driver_seat_label: 'Tài xế',
          seats: { create: layoutSeatCodes(n, deck).map((s, i) => ({ seat_code: s.code, floor: s.floor, sort_order: i })) },
        },
      }));
    layoutIds.set(oldId, l.id);
  }

  // Sơ đồ mặc định: cùng số chỗ, ưu tiên cùng kiểu xe (thường / limousine / vip); không có sơ đồ cùng số chỗ thì không dùng sơ đồ (số chỗ nhập tay).
  const layoutFor = (name: string, seats: number) => {
    const kind = /limousine/i.test(name) ? 'limousine' : /thường/i.test(name) ? 'thường' : /vip/i.test(name) ? 'vip' : '';
    const same = LAYOUTS.filter(([, , n]) => n === seats);
    const pick = same.find(([, ln]) => kind && ln.toLowerCase().includes(kind)) ?? same[0];
    return pick ? layoutIds.get(pick[0])! : null;
  };
  const typeIds = new Map<string, bigint>();
  for (const [name, seats, scope] of VEHICLE_TYPES) {
    const layout = layoutFor(name, seats);
    const t =
      (await prisma.vehicleType.findFirst({ where: { name, deleted_at: null } })) ??
      (await prisma.vehicleType.create({
        data: {
          name, scope, is_passenger: true, is_cargo: false, default_layout_id: layout, seat_count: layout == null ? seats : null,
          description: `${name} — ${seats} chỗ, ${scope === 'line' ? 'chạy tuyến cố định' : 'chạy trung chuyển'}`,
        },
      }));
    typeIds.set(name, t.id);
  }

  for (const [plate, type] of VEHICLES) {
    const p = plate.replace(/\s+/g, '').toUpperCase();
    if (!(await prisma.vehicle.findUnique({ where: { plate: p } }))) await prisma.vehicle.create({ data: { plate: p, vehicle_type_id: typeIds.get(type)! } });
  }
}

// ---- Dữ liệu mẫu Mạng lưới tuyến (lấy từ dữ liệu giả cũ entities/network/api/mock/networkMock.ts). Chỉ thêm cái còn thiếu theo tên. ----
const REGIONS = ['Sài Gòn', 'Bình Dương', 'Cần Thơ', 'An Giang'];
const STATIONS: [name: string, region: string, address: string, cargo: string, ticket: string][] = [
  ['508 Kinh Dương Vương', 'Sài Gòn', '508 Kinh Dương Vương, Bình Tân', '028 3750 1111', '028 3750 2222'],
  ['Bến xe Miền Đông', 'Sài Gòn', '292 Đinh Bộ Lĩnh, Bình Thạnh', '028 3899 1111', '028 3899 2222'],
  ['Bến xe Bình Dương', 'Bình Dương', 'Đại lộ Bình Dương, Thủ Dầu Một', '0274 382 1111', '0274 382 2222'],
  ['Bến xe Cần Thơ', 'Cần Thơ', 'QL1A, Cái Răng', '0292 391 1111', '0292 391 2222'],
  ['Bến xe Long Xuyên', 'An Giang', 'Trần Hưng Đạo, Long Xuyên', '0296 385 1111', '0296 385 2222'],
  ['Bến xe Tân Châu', 'An Giang', 'Trần Hưng Đạo, Tân Châu', '0296 386 1111', '0296 386 2222'],
];
const STOPS: [station: string, name: string, address: string][] = [
  ['Bến xe Miền Đông', 'Ngã tư Thủ Đức', 'Xa lộ Hà Nội, Thủ Đức'],
  ['Bến xe Long Xuyên', 'Chợ Long Xuyên', 'Nguyễn Huệ, Long Xuyên'],
  ['Bến xe Tân Châu', 'Chợ Tân Châu', 'Nguyễn Văn Thạnh, Tân Châu'],
];
const DIRECTIONS: [label: string, from: string, via: string[], to: string][] = [
  ['Sài Gòn - An Giang', 'Sài Gòn', ['Cần Thơ'], 'An Giang'],
  ['Bình Dương - An Giang', 'Bình Dương', [], 'An Giang'],
];
const ROUTES: [label: string, abbr: string, direction: string, from: string[], to: string[], pickup: string[]][] = [
  ['Sài Gòn - Long Xuyên', 'SG-LX', 'Sài Gòn - An Giang', ['Bến xe Miền Đông'], ['Bến xe Long Xuyên'], ['508 Kinh Dương Vương', 'Bến xe Cần Thơ', 'Bến xe Long Xuyên']],
  ['Sài Gòn - Tân Châu', 'SG-TC', 'Sài Gòn - An Giang', ['Bến xe Miền Đông'], ['Bến xe Tân Châu'], []],
  ['Bình Dương - Tân Châu', 'BD-TC', 'Bình Dương - An Giang', ['Bến xe Bình Dương'], ['Bến xe Tân Châu'], []],
];

async function seedNetwork() {
  const insensitive = (name: string) => ({ equals: name, mode: 'insensitive' as const });
  const orderOf = async (max: Promise<{ _max: { sort_order: number | null } }>) => ((await max)._max.sort_order ?? -1) + 1;

  const region = new Map<string, { id: bigint; code: string }>();
  for (const name of REGIONS) {
    const r =
      (await prisma.region.findFirst({ where: { name: insensitive(name) } })) ??
      (await prisma.region.create({
        data: { name, code: regionCode(name, (await prisma.region.findMany({ select: { code: true } })).map((x) => x.code)), sort_order: await orderOf(prisma.region.aggregate({ _max: { sort_order: true } })) },
      }));
    region.set(name, r);
  }
  const station = new Map<string, bigint>();
  for (const [name, regionName, address, hotline_cargo, hotline_ticket] of STATIONS) {
    const reg = region.get(regionName)!;
    const s =
      (await prisma.station.findFirst({ where: { name: insensitive(name) } })) ??
      (await prisma.station.create({
        data: {
          name, address, hotline_cargo, hotline_ticket, region_id: reg.id, sort_order: await orderOf(prisma.station.aggregate({ _max: { sort_order: true } })),
          code: stationCode(reg.code, (await prisma.station.findMany({ where: { region_id: reg.id }, select: { code: true } })).map((x) => x.code)),
        },
      }));
    station.set(name, s.id);
  }
  for (const [stationName, name, address] of STOPS) {
    const station_id = station.get(stationName)!;
    if (await prisma.stopStation.findFirst({ where: { station_id, name: insensitive(name) } })) continue;
    await prisma.stopStation.create({
      data: { station_id, name, address, sort_order: await orderOf(prisma.stopStation.aggregate({ _max: { sort_order: true } })), code: stopCode((await prisma.stopStation.findMany({ select: { code: true } })).map((x) => x.code)) },
    });
  }
  const direction = new Map<string, bigint>();
  for (const [label, from, via, to] of DIRECTIONS) {
    const code = directionCode([from, ...via, to].map((n) => region.get(n)!.code));
    const d =
      (await prisma.direction.findUnique({ where: { code } })) ??
      (await prisma.direction.create({
        data: {
          code, label, from_region_id: region.get(from)!.id, to_region_id: region.get(to)!.id, sort_order: await orderOf(prisma.direction.aggregate({ _max: { sort_order: true } })),
          via: { create: via.map((n, seq) => ({ region_id: region.get(n)!.id, seq })) },
        },
      }));
    direction.set(label, d.id);
  }
  for (const [label, abbr, dir, from, to, pickup] of ROUTES) {
    if (await prisma.route.findFirst({ where: { label: insensitive(label) } })) continue;
    const rows = (names: string[]) => ({ create: names.map((n) => ({ station_id: station.get(n)! })) });
    await prisma.route.create({
      data: { label, abbr, direction_id: direction.get(dir)!, sort_order: await orderOf(prisma.route.aggregate({ _max: { sort_order: true } })), from: rows(from), to: rows(to), pickup: rows(pickup) },
    });
  }
}

// ---- Dữ liệu mẫu Giá vé (lấy từ dữ liệu giả cũ entities/pricing/api/mock/pricingMock.ts). Mock gọi loại xe "Giường nằm 34/36" —
// ở backend là 2 loại xe tuyến cùng số chỗ: "Giường nằm 34 chỗ" và "Xe thường 36 giường". Chỉ seed khi chưa có khung giá nào. ----
const FRAMES: { route: string; from: string[]; to: string[]; vehicles: { type: string; price: number; dbl: number }[]; pending?: boolean }[] = [
  {
    route: 'Sài Gòn - Long Xuyên', from: ['Bến xe Miền Đông', '508 Kinh Dương Vương'], to: ['Bến xe Long Xuyên'],
    vehicles: [{ type: 'Giường nằm 34 chỗ', price: 250000, dbl: 450000 }, { type: 'Xe thường 36 giường', price: 230000, dbl: 0 }],
  },
  { route: 'Sài Gòn - Long Xuyên', from: ['Bến xe Miền Đông'], to: ['Bến xe Cần Thơ'], vehicles: [{ type: 'Giường nằm 34 chỗ', price: 180000, dbl: 0 }] },
  // Khung chưa có trạm: giá giữ ở dạng "chờ áp".
  { route: 'Sài Gòn - Tân Châu', from: [], to: [], pending: true, vehicles: [{ type: 'Giường nằm 34 chỗ', price: 280000, dbl: 0 }] },
];

async function seedPricing(rootId: string) {
  if (await prisma.priceFrame.count()) return;
  for (const f of FRAMES) {
    const route = await prisma.route.findFirst({ where: { label: f.route } });
    const from = await prisma.station.findMany({ where: { name: { in: f.from } } });
    const to = await prisma.station.findMany({ where: { name: { in: f.to } } });
    const types = await prisma.vehicleType.findMany({ where: { name: { in: f.vehicles.map((v) => v.type) }, scope: 'line', deleted_at: null } });
    if (!route || from.length !== f.from.length || to.length !== f.to.length || types.length !== f.vehicles.length) continue;
    const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('price_frame_seq') AS n`;
    const frame_id = `pf${n}`;
    const typeOf = (name: string) => types.find((t) => t.name === name)!.id;
    await prisma.priceFrame.create({
      data: {
        route_id: route.id, frame_id,
        froms: { create: from.map((s) => ({ station_id: s.id })) },
        tos: { create: to.map((s) => ({ station_id: s.id })) },
        vehicles: { create: f.vehicles.map((v) => ({ vehicle_type_id: typeOf(v.type), pending_price: f.pending ? v.price : null, pending_double_seat_price: f.pending ? v.dbl : null })) },
      },
    });
    if (f.pending) continue;
    await prisma.stationPrice.createMany({
      data: f.vehicles.flatMap((v) => from.flatMap((a) => to.filter((b) => b.id !== a.id).map((b) => ({
        from_station_id: a.id, to_station_id: b.id, vehicle_type_id: typeOf(v.type), price: v.price, double_seat_price: v.dbl, created_by: rootId, updated_by: rootId,
      })))),
      skipDuplicates: true,
    });
  }
}

// ---- Dữ liệu mẫu Phơi xe (lấy từ dữ liệu giả cũ entities/trip/api/mock/tripMock.ts). Mock gọi loại xe "1 / 2" (34 / 36 chỗ) —
// ở backend là "Giường nằm 34 chỗ" và "Xe thường 36 giường". Trạm nhận thêm phải khác trạm đi / đến và thuộc tỉnh đi hoặc đến của hướng.
// Chỉ seed khi chưa có phơi mẫu đầu tiên của bộ này; ngày tính từ hôm nay như mock. ----
type Plan = { name: string; direction: string; route: string; from: string; to: string; time: string; type: string; note?: string; pickups: string[] };
const T34 = 'Giường nằm 34 chỗ';
const T36 = 'Xe thường 36 giường';
const TRIP_TEMPLATES: Plan[] = [
  { name: 'Bến xe Miền Đông - Bến xe Long Xuyên (07:30)', direction: 'Sài Gòn - An Giang', route: 'Sài Gòn - Long Xuyên', from: 'Bến xe Miền Đông', to: 'Bến xe Long Xuyên', time: '07:30', type: T34, pickups: ['508 Kinh Dương Vương'] },
  { name: 'Bến xe Miền Đông - Bến xe Tân Châu (21:00)', direction: 'Sài Gòn - An Giang', route: 'Sài Gòn - Tân Châu', from: 'Bến xe Miền Đông', to: 'Bến xe Tân Châu', time: '21:00', type: T36, note: 'Chuyến đêm', pickups: [] },
  { name: 'Bến xe Bình Dương - Bến xe Tân Châu (13:00)', direction: 'Bình Dương - An Giang', route: 'Bình Dương - Tân Châu', from: 'Bến xe Bình Dương', to: 'Bến xe Tân Châu', time: '13:00', type: T34, pickups: ['Bến xe Long Xuyên'] },
];
type TripSeed = Plan & { tpl?: number; day: number; plate?: string; driver?: string; helper?: string; state?: 'departed' | 'reopened' | 'cancelled'; cancelNote?: string };
const TRIPS: TripSeed[] = [
  { ...TRIP_TEMPLATES[0], tpl: 0, day: 0, plate: '50H-678.90', driver: 'Lê Văn Cường', helper: 'Phạm Văn Giang' },
  { ...TRIP_TEMPLATES[1], tpl: 1, day: 0 },
  { name: '508 Kinh Dương Vương - Bến xe Long Xuyên (09:00)', direction: 'Sài Gòn - An Giang', route: 'Sài Gòn - Long Xuyên', from: '508 Kinh Dương Vương', to: 'Bến xe Long Xuyên', time: '09:00', type: T34, pickups: [], day: -1, plate: '50H-789.01', driver: 'Võ Minh Dũng', helper: 'Phạm Văn Giang', state: 'departed' },
  { ...TRIP_TEMPLATES[2], day: -1, plate: '50H-678.90', driver: 'Lê Văn Cường', state: 'reopened' },
  { name: 'Bến xe Miền Đông - Bến xe Tân Châu (15:00)', direction: 'Sài Gòn - An Giang', route: 'Sài Gòn - Tân Châu', from: 'Bến xe Miền Đông', to: 'Bến xe Tân Châu', time: '15:00', type: T36, pickups: [], day: 1, state: 'cancelled', cancelNote: 'Gộp sang chuyến 21:00' },
];

async function seedTrips(rootId: string) {
  if (await prisma.trip.findFirst({ where: { is_template: true, name: TRIP_TEMPLATES[0].name } })) return; // đã seed
  const station = new Map((await prisma.station.findMany()).map((s) => [s.name, s]));
  const need = <T>(v: T | null | undefined, what: string): T => {
    if (v == null) throw new Error(`seedTrips: thiếu ${what} (chạy seedNetwork / seedTransport trước)`);
    return v;
  };
  const day = (offset: number) => new Date(`${new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
  const at = (hhmm: string) => new Date(`1970-01-01T${hhmm}:00Z`);

  const seatsOf = new Map<bigint, { seat_code: string; floor_type: string; is_hidden: boolean; price: number }[]>();
  async function seats(typeId: bigint) {
    if (!seatsOf.has(typeId)) {
      const t = await prisma.vehicleType.findUnique({ where: { id: typeId }, select: { default_layout_id: true } });
      const rows = t?.default_layout_id == null ? [] : await prisma.layoutSeat.findMany({ where: { layout_id: t.default_layout_id }, orderBy: { sort_order: 'asc' } });
      seatsOf.set(typeId, rows.map((s) => ({ seat_code: s.seat_code, floor_type: s.floor === 2 ? 'up' : 'down', is_hidden: s.is_hidden, price: 0 })));
    }
    return seatsOf.get(typeId)!;
  }

  async function plan(p: Plan) {
    const direction = need(await prisma.direction.findFirst({ where: { label: p.direction } }), `hướng "${p.direction}"`);
    const route = need(await prisma.route.findFirst({ where: { label: p.route } }), `tuyến "${p.route}"`);
    const type = need(await prisma.vehicleType.findFirst({ where: { name: p.type, deleted_at: null } }), `loại xe "${p.type}"`);
    const from = need(station.get(p.from), `trạm "${p.from}"`);
    const to = need(station.get(p.to), `trạm "${p.to}"`);
    const price = await prisma.stationPrice.findUnique({ where: { from_station_id_to_station_id_vehicle_type_id: { from_station_id: from.id, to_station_id: to.id, vehicle_type_id: type.id } }, select: { price: true } });
    return {
      type,
      data: {
        name: p.name, departure_time: at(p.time), direction_id: direction.id, route_id: route.id, from_station_id: from.id, to_station_id: to.id, vehicle_type_id: type.id, base_price: price?.price ?? null,
        note: p.note ?? null, created_by: rootId, pickups: { create: p.pickups.map((n) => ({ station_id: need(station.get(n), `trạm "${n}"`).id })) },
      },
    };
  }

  const templateIds: bigint[] = [];
  for (const t of TRIP_TEMPLATES) {
    const { data } = await plan(t);
    templateIds.push((await prisma.trip.create({ data: { ...data, trip_date: day(0), is_template: true, is_active: true } })).id);
  }

  for (const t of TRIPS) {
    const { type, data } = await plan(t);
    const vehicle = t.plate ? await prisma.vehicle.findUnique({ where: { plate: t.plate.replace(/\s+/g, '').toUpperCase() } }) : null;
    const driver = t.driver ? await prisma.employee.findFirst({ where: { full_name: t.driver } }) : null;
    const helper = t.helper ? await prisma.employee.findFirst({ where: { full_name: t.helper } }) : null;
    const cancelled = t.state === 'cancelled';
    const trip = await prisma.trip.create({
      data: {
        ...data, trip_date: day(t.day), template_id: t.tpl == null ? null : templateIds[t.tpl], vehicle_id: vehicle?.id ?? null, driver_id: driver?.id ?? null, helper_id: helper?.id ?? null,
        ...(cancelled ? { status: 'cancelled', cancel_reason: `Ít khách, gộp chuyến: ${t.cancelNote}`, cancelled_at: new Date(), cancelled_by: rootId } : {}),
        seats: { create: (await seats(type.id)).map((s) => ({ ...s, price: data.base_price ?? 0 })) },
      },
    });
    // Phơi đã khởi hành / đang Re-open (state departed | reopened): manifest, phần gốc, tiền ứng do seedClosing tạo qua đúng luồng Khởi hành (sau khi vé đã được seed).
  }
}

async function seedCatalog() {
  for (const [i, [key, label]] of GROUPS.entries()) {
    await prisma.permissionGroup.upsert({ where: { key }, update: { label, sort_order: i + 1 }, create: { key, label, sort_order: i + 1 } });
  }
  const inGroup = new Map<string, number>();
  for (const [key, group_key, label, description, protects_holder] of PERMISSIONS) {
    const sort_order = (inGroup.get(group_key) ?? 0) + 1;
    inGroup.set(group_key, sort_order);
    await prisma.permission.upsert({ where: { key }, update: { group_key, label, description, protects_holder, sort_order }, create: { key, group_key, label, description, protects_holder, sort_order } });
  }
  for (const [i, [code, name, locks_account]] of STATUSES.entries()) {
    await prisma.employmentStatus.upsert({ where: { code }, update: {}, create: { code, name, locks_account, is_system: true, sort_order: i + 1 } });
  }
}

/** Loại nhân viên: chỉ thêm loại còn thiếu (theo tên); quyền của loại đã có (admin đã chỉnh trên giao diện) không bị ghi đè khi seed lại. */
async function seedTypes() {
  for (const t of TYPES) {
    if (await prisma.employeeType.findFirst({ where: { name: { equals: t.name, mode: 'insensitive' } } })) continue;
    const taken = (await prisma.employeeType.findMany({ select: { code: true } })).map((x) => x.code);
    await prisma.employeeType.create({
      data: {
        code: LEGACY_TYPE_CODE[t.name] ?? typeCodeFromName(t.name, taken), name: t.name, requires_license: t.license ?? false, is_active: t.active ?? true, note: t.note ?? null,
        permissions: { create: t.permissions.map((permission_key) => ({ permission_key })) },
        grantable: { create: (t.grantable ?? []).map((permission_key) => ({ permission_key })) },
      },
    });
  }
}

/** Nhân viên + tài khoản mẫu; sau seedNetwork (cần trạm, khu vực). Mật khẩu chung của tài khoản mẫu: SEED_DEMO_PASSWORD (mặc định Demo12345). */
async function seedHr(rootId: string) {
  const hash = await argon2.hash(process.env.SEED_DEMO_PASSWORD ?? 'Demo12345');
  const day = (s: string) => new Date(`${s}T00:00:00Z`);
  for (const e of EMPLOYEES) {
    if (await prisma.employee.findFirst({ where: { full_name: e.name } })) continue;
    const type = await prisma.employeeType.findFirstOrThrow({ where: { name: e.type } });
    const status_code = e.status ?? 'working';
    const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('employee_code_seq') AS n`;
    const stations = await prisma.station.findMany({ where: { name: { in: e.stations ?? [] } } });
    const regions = await prisma.region.findMany({ where: { code: { in: e.regions ?? [] } } });
    const emp = await prisma.employee.create({
      data: {
        employee_code: employeeCode(n), employee_type_id: type.id, full_name: e.name, phone_number: e.phone, email: e.email ?? null,
        license: e.license ?? null, license_expiry: e.expiry ? day(e.expiry) : null, hired_date: day('2025-03-01'), left_date: e.left ? day(e.left) : null,
        status_code, note: e.note ?? null, created_by: rootId, updated_by: rootId,
        typeHistory: { create: { employee_type_id: type.id, changed_by: rootId } },
        statusHistory: { create: { status_code, changed_by: rootId } },
        stations: { create: stations.map((s) => ({ station_id: s.id, is_primary: s.name === e.primary, changed_by: rootId })) },
        regions: { create: regions.map((r) => ({ region_id: r.id, changed_by: rootId })) },
      },
    });
    if (!e.user) continue;
    const locked = !!e.user.lockReason;
    await prisma.user.create({
      data: {
        employee_id: emp.id, username: e.user.username, password_hash: hash, must_change_password: e.user.mustChange ?? false, created_by: rootId,
        is_active: !locked, locked_at: locked ? new Date() : null, locked_by: locked ? rootId : null, lock_reason: e.user.lockReason ?? null,
        last_login_at: e.user.lastLoginDaysAgo == null ? null : new Date(Date.now() - e.user.lastLoginDaysAgo * 86_400_000),
      },
    });
  }
}

// ---- Dữ liệu mẫu Đặt vé (lấy từ dữ liệu giả cũ entities/ticket/api/mock/ticketMock.ts). Phơi theo TÊN phơi thật của seedTrips; hai vé của phơi 7 (không có trong
// seedTrips) bỏ qua. Mỗi vé có 1 dòng lịch sử event_type = migrated (C25). Người đặt = an.tongdai, người bán = bich.phongve (thiếu thì admin gốc). ----
const DL = [{ code: 'DL001', name: 'Đại lý Phương Trang', rate: 5 }, { code: 'DL002', name: 'Đại lý Kim Long', rate: 7.5 }];
const MD = 'Bến xe Miền Đông - Bến xe Long Xuyên (07:30)';
const KDV = '508 Kinh Dương Vương - Bến xe Long Xuyên (09:00)';
const BD = 'Bến xe Bình Dương - Bến xe Tân Châu (13:00)';
const DONG = 'Bến xe Miền Đông', KD = '508 Kinh Dương Vương', CT = 'Bến xe Cần Thơ', LX = 'Bến xe Long Xuyên', BDG = 'Bến xe Bình Dương', TC = 'Bến xe Tân Châu';
type SeedTicket = {
  trip: string; seats: string[]; status: 'hold' | 'sold'; name: string; phone: string; from: string; to: string; price: number; guest?: string; pickup?: string; dropoff?: string; luggage?: string;
  note?: string; zero?: string; agent?: number; deposit?: [number, string]; paid?: [number, string]; group?: string; cancelled?: string;
};
const TICKETS: SeedTicket[] = [
  { trip: MD, seats: ['A1'], status: 'sold', name: 'Nguyễn Văn Long', phone: '0901234567', from: DONG, to: LX, note: 'Ngồi gần cửa', price: 270000, paid: [270000, 'Tiền mặt'] },
  { trip: MD, seats: ['A2', 'A3'], status: 'hold', name: 'Trần Thị Mai', phone: '0912345678', from: KD, to: LX, luggage: '1 vali lớn', price: 280000, deposit: [200000, 'Chuyển khoản'], group: 'mai' },
  { trip: MD, seats: ['A6'], status: 'hold', name: 'Trần Thị Mai', phone: '0912345678', from: KD, to: LX, price: 280000, group: 'mai' },
  { trip: MD, seats: ['A5'], status: 'hold', name: 'Phạm Quốc Bảo', phone: '0987654321', from: DONG, to: LX, guest: 'Trung chuyển', pickup: '12 Lê Lợi, Q1', dropoff: '45 Trần Hưng Đạo, Long Xuyên', price: 270000 },
  { trip: MD, seats: ['B1'], status: 'sold', name: 'Lê Thị Thu', phone: '0934567890', from: CT, to: LX, guest: 'Rước đường', pickup: 'Ngã ba Lộ Tẻ', price: 120000, paid: [120000, 'Chuyển khoản'] },
  { trip: MD, seats: ['B4'], status: 'sold', name: 'Hồ Văn Tài', phone: '0978111222', from: DONG, to: LX, price: 0, zero: 'Vé mời', agent: 0 },
  { trip: BD, seats: ['A1', 'A4'], status: 'sold', name: 'Võ Thanh Tâm', phone: '0909888777', from: BDG, to: TC, price: 300000, paid: [600000, 'Tiền mặt'] },
  { trip: KDV, seats: ['A2'], status: 'sold', name: 'Đỗ Minh Khang', phone: '0911222333', from: DONG, to: LX, price: 270000, paid: [270000, 'Tiền mặt'] },
  { trip: MD, seats: ['A9'], status: 'hold', name: 'Lý Gia Hân', phone: '0966555444', from: KD, to: LX, note: 'Khách hẹn gọi lại', price: 280000, cancelled: 'Khách đổi ngày đi' },
];

async function seedBooking(rootId: string) {
  // Đại lý (khớp hn_agents_v1 / mock): idempotent theo mã; dãy agent_code_seq đi tiếp sau mã lớn nhất.
  for (const g of DL) await prisma.agent.upsert({ where: { code: g.code }, update: {}, create: { code: g.code, name: g.name, commission_rate: g.rate } });
  await prisma.$executeRaw`SELECT setval('agent_code_seq', GREATEST((SELECT count(*) FROM agents), (SELECT last_value FROM agent_code_seq)))`;
  // Đại lý của dữ liệu giả module Đại lý (entities/agent/api/mock/agentMock.ts): idempotent theo TÊN; mã lấy tiếp từ agent_code_seq; Hoàng Gia đã ngừng (xoá mềm, ERD_DaiLy A1).
  for (const g of [{ name: 'Đại lý Thanh Hà', phone: '0903111222', note: 'Đại lý Long Xuyên', rate: 10, on: true }, { name: 'Đại lý Minh Phát', phone: '0903333444', note: '', rate: 8.5, on: true }, { name: 'Đại lý Hoàng Gia', phone: '', note: 'Đã ngừng hợp tác', rate: 12, on: false }]) {
    if (await prisma.agent.findFirst({ where: { name: g.name } })) continue;
    const [{ code }] = await prisma.$queryRaw<{ code: string }[]>`SELECT 'DL' || lpad(nextval('agent_code_seq')::text, 3, '0') AS code`;
    await prisma.agent.create({ data: { code, name: g.name, phone: g.phone || null, note: g.note || null, commission_rate: g.rate, active: g.on, deactivated_at: g.on ? null : new Date() } });
  }
  if (await prisma.ticket.count()) return; // vé mẫu đã seed

  const adminStation = (await prisma.station.findFirst({ where: { is_system: true } }))!.id;
  async function who(username: string) {
    const u = await prisma.user.findUnique({ where: { username }, include: { employee: { include: { stations: { where: { is_primary: true, valid_to: null } } } } } });
    const station = u?.employee?.stations[0]?.station_id;
    return u && station ? { id: u.user_id, station } : { id: rootId, station: adminStation };
  }
  const booker = await who('an.tongdai');
  const seller = await who('bich.phongve');
  const stations = new Map((await prisma.station.findMany()).map((s) => [s.name, s.id]));
  const agents = new Map((await prisma.agent.findMany()).map((g) => [g.code, g]));
  const groups = new Map<string, bigint>();

  await prisma.$transaction(
    async (tx) => {
      let i = 0;
      for (const d of TICKETS) {
        i += 1;
        const trip = await tx.trip.findFirst({ where: { name: d.trip, is_template: false }, orderBy: { id: 'asc' } });
        if (!trip) throw new Error(`seedBooking: thiếu phơi "${d.trip}" (chạy seedTrips trước)`);
        const seatRows = await tx.tripSeat.findMany({ where: { trip_id: trip.id, seat_code: { in: d.seats } }, orderBy: { id: 'asc' } });
        if (seatRows.length !== d.seats.length || seatRows.some((s) => s.ticket_id != null)) throw new Error(`seedBooking: ghế ${d.seats.join(',')} của "${d.trip}" không trống`);
        const sold = d.status === 'sold';
        const by = sold ? seller : booker;
        const agent = d.agent == null ? null : agents.get(DL[d.agent].code)!;
        const at = new Date(Date.now() - (240 - i * 12) * 60_000); // giờ thao tác giả cách nhau vài phút để tab Lịch sử có thứ tự rõ
        const [{ n }] = await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ticket_no_seq') AS n`;
        const [{ id: customer_id }] = await tx.$queryRaw<{ id: bigint }[]>`
          INSERT INTO customers (customer_code, phone, full_name) VALUES ('KH' || lpad(nextval('customer_code_seq')::text, 4, '0'), ${d.phone}, ${d.name})
          ON CONFLICT (phone) DO UPDATE SET full_name = EXCLUDED.full_name RETURNING id`;
        const head = d.group ? groups.get(d.group) : undefined;
        const t = await tx.ticket.create({
          data: {
            trip_id: trip.id, ticket_no: `SGCD-${String(n).padStart(4, '0')}`, status: d.status, group_ticket_id: head ?? null, customer_id, customer_name: d.name, phone: d.phone, phone_extra: [],
            guest_type: d.guest ?? 'Khách trạm', first_stop: d.from, last_stop: d.to, from_station_id: stations.get(d.from), to_station_id: stations.get(d.to), pickup_address: d.pickup ?? null,
            dropoff_address: d.dropoff ?? null, has_luggage: !!d.luggage, luggage_note: d.luggage ?? null, note: d.note ?? null, unit_price: d.price, zero_price_reason: d.zero ?? null,
            sold_at: sold ? at : null, agent_id: agent?.id ?? null, agent_name: agent?.name ?? null, agent_commission_rate: agent?.commission_rate ?? null, selling_station_id: by.station,
            sold_by: by.id, booked_station_id: booker.station, booked_by: booker.id, sold_phase: 'PRE_DEPART', created_at: at, updated_at: at,
          },
        });
        if (d.group && !head) {
          groups.set(d.group, t.id); // vé đầu nhóm mang group_ticket_id = chính nó (B8, B30)
          await tx.ticket.update({ where: { id: t.id }, data: { group_ticket_id: t.id } });
        }
        await tx.tripSeat.updateMany({ where: { id: { in: seatRows.map((s) => s.id) } }, data: { ticket_id: t.id } });
        const pays: { kind: 'deposit' | 'payment'; amount: number; method: string }[] = [];
        if (d.deposit) pays.push({ kind: 'deposit', amount: d.deposit[0], method: d.deposit[1] });
        if (d.paid) pays.push({ kind: 'payment', amount: d.paid[0], method: d.paid[1] });
        for (const p of pays) await tx.ticketPayment.create({ data: { ticket_id: t.id, ...p, station_id: by.station, created_by: by.id, paid_at: at } });

        let cancelId: bigint | null = null;
        if (d.cancelled) {
          cancelId = (await tx.seatCancellation.create({ data: { ticket_id: t.id, trip_id: trip.id, seat_code: d.seats[0], prev_status: 'hold', unit_price: d.price, reason: d.cancelled, cancelled_at: new Date(Date.now() - 30 * 60_000), cancelled_by: booker.id } })).id;
          await tx.tripSeat.updateMany({ where: { id: { in: seatRows.map((s) => s.id) } }, data: { ticket_id: null } });
          await tx.ticket.update({ where: { id: t.id }, data: { status: 'cancelled' } });
        }

        // C25: mỗi vé 1 dòng event_type = migrated, version_no = 1, acted_by = người đặt (hold) / người bán (sold).
        const cur = await tx.ticket.findUniqueOrThrow({ where: { id: t.id } });
        const seatsNow = await tx.tripSeat.findMany({ where: { ticket_id: t.id }, select: { seat_code: true, floor_type: true } });
        const route = trip.route_id == null ? null : await tx.route.findUnique({ where: { id: trip.route_id }, select: { label: true } });
        const vehicle = trip.vehicle_id == null ? null : await tx.vehicle.findUnique({ where: { id: trip.vehicle_id }, select: { plate: true } });
        const { id: _id, created_at: _c, updated_at: _u, hold_expires_at: _h, booked_at: _ba, booked_origin_id: _bo, sold_origin_id: _so, pax_order: _po, payment_order_id: _pi, ...snap } = cur;
        await tx.ticketHistory.create({
          data: {
            ...snap, ticket_id: t.id, version_no: 1, event_type: 'migrated', cancellation_id: cancelId, seat_codes: seatsNow.map((s) => s.seat_code).join(','), seat_count: seatsNow.length,
            sub_seat_count: seatsNow.filter((s) => s.floor_type === 'sub').length, total_amount: d.price * seatsNow.length, paid_amount: pays.reduce((a, p) => a + p.amount, 0),
            trip_depart_at: new Date(`${trip.trip_date.toISOString().slice(0, 10)}T${trip.departure_time.toISOString().slice(11, 19)}+07:00`), trip_route_name: route?.label ?? trip.name,
            vehicle_plate: vehicle?.plate ?? null, acted_by: by.id, acted_station_id: by.station, acted_at: at,
          },
        });
      }
    },
    { timeout: 60_000 },
  );
}


// Kế toán (ERD_KeToan): dữ liệu mẫu lấy từ entities/accounting/api/mock/accountingMock.ts. Idempotent: bỏ qua khi đã có nhóm chi (đã seed); dùng vài xe đang hoạt động đầu tiên thay cho biển số giả của mock.
async function seedAccounting(rootId: string) {
  if (await prisma.expenseGroup.count()) return;
  const day = (off: number) => new Date(new Date(Date.now() + off * 86_400_000).toISOString().slice(0, 10) + 'T00:00:00Z');
  const groups: [string, [string, boolean][]][] = [
    ['Chi phí trực tiếp vận hành', [['Nhiên liệu (Dầu DIESEL)', true], ['Bến bãi và BOT', true], ['Rửa xe', true]]],
    ['Chi phí cố định', [['Bảo hiểm xe', true], ['Thuê văn phòng bến bãi', true]]],
    ['Chi phí khác', [['Phạt vi phạm giao thông', true], ['Lương nhân viên văn phòng (cũ)', false]]],
  ];
  const cat = new Map<string, bigint>();
  for (const [gi, [gname, cats]] of groups.entries()) {
    const g = await prisma.expenseGroup.create({ data: { name: gname, sort_order: gi + 1 } });
    for (const [ci, [cname, on]] of cats.entries()) cat.set(cname, (await prisma.expenseCategory.create({ data: { group_id: g.id, name: cname, sort_order: ci + 1, is_active: on } })).id);
  }
  const stations = await prisma.station.findMany({ where: { is_system: false, active: true }, orderBy: { id: 'asc' }, take: 3 });
  const vehicles = await prisma.vehicle.findMany({ where: { is_active: true }, orderBy: { id: 'asc' }, take: 3 });
  const staff = await prisma.user.findFirst({ where: { username: 'an.tongdai' } }); // người nhập yêu cầu chi (khác admin gốc để admin duyệt được)
  const requester = staff?.user_id ?? rootId;
  let seqV = 0;
  const voucher = async (source: 'DIRECT' | 'REQUEST', category: string, station: bigint, payee: string, amount: number, off: number, method: string, note: string | null, request_id: bigint | null = null) =>
    prisma.expenseVoucher.create({ data: { voucher_code: 'CHI-' + String(++seqV).padStart(4, '0'), source, request_id, category_id: cat.get(category)!, station_id: station, payee, amount: BigInt(amount), voucher_date: day(off), payment_method: method, note, created_by: rootId } });
  if (stations[0] && stations[1]) {
    await voucher('DIRECT', 'Thuê văn phòng bến bãi', stations[0].id, 'Chủ nhà bến', 12_000_000, -5, 'Chuyển khoản', 'Thuê văn phòng');
    await voucher('DIRECT', 'Nhiên liệu (Dầu DIESEL)', stations[1].id, 'Cây xăng An Giang', 4_200_000, -3, 'Tiền mặt', null);
    const reqs: [string, number, string, number, string, string, 'PENDING' | 'REJECTED', number][] = [
      ['Nhiên liệu (Dầu DIESEL)', 0, 'Cây xăng Petrolimex', 2_500_000, 'Đổ dầu xe tuyến Miền Đông', '', 'PENDING', 0],
      ['Rửa xe', 0, 'Tiệm rửa xe Sáu Hùng', 350_000, 'Rửa xe cuối tuần', '', 'PENDING', 1],
      ['Bến bãi và BOT', 1, 'Trạm BOT', 1_200_000, 'Phí BOT tháng này', '', 'PENDING', 2],
      ['Phạt vi phạm giao thông', 0, 'CSGT', 800_000, 'Nộp phạt', 'Thiếu biên bản', 'REJECTED', 0],
    ];
    for (const [i, [c, st, payee, amount, reason, rej, status, vi]] of reqs.entries()) {
      await prisma.expenseRequest.create({
        data: {
          request_code: 'YCC-' + String(i + 1).padStart(4, '0'), requester_user_id: requester, station_id: stations[st].id, category_id: cat.get(c)!, vehicle_id: vehicles[vi]?.id ?? null, payee, amount: BigInt(amount), reason, status,
          ...(status === 'REJECTED' ? { decided_by: rootId, decided_at: new Date(), reject_reason: rej } : {}), is_legacy: requester === rootId,
        },
      });
    }
    await prisma.$executeRaw`SELECT setval('expense_request_seq', 4), setval('expense_voucher_seq', ${seqV})`;
  }
  const fuel: [number, number, string, number, number, number, number, string | null][] = [[-4, 0, 'PHOI-301', 330, 82, 22, 1_886_000, 'Petrolimex Long An'], [-2, 1, 'PHOI-304', 400, 84, 22, 1_932_000, null]];
  for (const [off, vi, trip, km, l, std, cost, fs] of fuel) if (vehicles[vi]) await prisma.fuelLog.create({ data: { log_date: day(off), vehicle_id: vehicles[vi].id, trip_code_text: trip, distance_km: km, fuel_liters: l, standard_l_per_100km: std, fuel_cost: cost, fuel_station: fs, created_by: rootId } });
  const assets: [string, string, string, number, number, number, string, number | null][] = [
    ['XE-51B66666', 'Xe Limousine 51B-666.66', 'Phương tiện vận tải', 1_800_000_000, 120, -400, 'Đang hoạt động', 0],
    ['TB-MAYIN01', 'Máy in vé nhiệt', 'Thiết bị công nghệ', 12_000_000, 24, -200, 'Đang sử dụng', null],
  ];
  for (const [code, name, category, value, months, off, status, vi] of assets) await prisma.fixedAsset.create({ data: { asset_code: code, name, category, vehicle_id: vi == null ? null : (vehicles[vi]?.id ?? null), original_value: BigInt(value), useful_months: months, in_service_date: day(off), status, created_by: rootId } });
  const debts: [string, string, string, string, number, number, number | null][] = [
    ['PAYABLE', 'Cây xăng Petrolimex', 'Tiền dầu nợ gối đầu', '', 20_000_000, 10, 5_000_000],
    ['RECEIVABLE', 'Công ty Du lịch Á Châu', 'Thuê xe hợp đồng', '', 9_000_000, -2, null],
  ];
  for (const [i, [direction, partner, category, note, total, due, paid]] of debts.entries()) {
    const d = await prisma.partnerDebt.create({ data: { debt_code: 'CN-' + String(i + 1).padStart(3, '0'), direction, partner_name: partner, category, total_amount: BigInt(total), due_date: day(due), note: note || null, created_by: rootId } });
    if (paid) await prisma.partnerDebtPayment.create({ data: { debt_id: d.id, paid_at: day(-3), amount: BigInt(paid), method: 'Chuyển khoản', created_by: rootId } });
  }
  await prisma.$executeRaw`SELECT setval('partner_debt_seq', 2)`;
  for (const [i, v] of vehicles.entries()) {
    const d = { inspection_due_date: day([-3, 20, 200][i]), compulsory_insurance_due_date: day([100, 15, 300][i]), hull_insurance_due_date: day(150), badge_due_date: day(250), updated_by: rootId };
    await prisma.vehicleCompliance.upsert({ where: { vehicle_id: v.id }, update: d, create: { vehicle_id: v.id, ...d } });
  }
}

async function main() {
  const minimal = process.env.SEED_MINIMAL === '1';
  await seedCatalog();
  if (!minimal) await seedTypes();

  // Admin gốc (users.is_root): chỉ tạo khi chưa có; migration hr_v31 đã giữ admin cũ thành admin gốc nên không ghi đè mật khẩu.
  let root = await prisma.user.findFirst({ where: { is_root: true } });
  if (!root) {
    const username = (process.env.SEED_ADMIN_USERNAME ?? 'admin').toLowerCase();
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!password) throw new Error('Thiếu SEED_ADMIN_PASSWORD trong .env');
    root = await prisma.user.create({ data: { username, is_root: true, display_name: 'Quản trị viên hệ thống', password_hash: await argon2.hash(password), must_change_password: true } });
    console.log(`Đã tạo tài khoản admin gốc "${username}" — sẽ bị bắt đổi mật khẩu khi đăng nhập lần đầu.`);
  }
  if (minimal) return;

  await seedTransport(); // sau khi có permissions (khoá ngoại permission_key)
  await seedNetwork();
  await seedPricing(root.user_id); // sau seedTransport + seedNetwork: cần tuyến, trạm, loại xe
  if (process.env.SEED_DEMO !== '0') await seedHr(root.user_id); // sau seedNetwork: cần trạm, khu vực
  await seedTrips(root.user_id); // sau seedTransport + seedNetwork + seedHr: cần hướng, tuyến, trạm, loại xe, xe, tài xế
  await seedBooking(root.user_id); // sau seedTrips + seedHr: cần phơi, ghế, nhân viên
  await seedClosing(prisma, root.user_id); // sau seedBooking: manifest, phần, tiền ứng, kết phơi, kết ca (dữ liệu mẫu từ entities/closing/api/mock)
  await seedAccounting(root.user_id); // dữ liệu mẫu kế toán (entities/accounting/api/mock)
}

main().finally(() => prisma.$disconnect());
