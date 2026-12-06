// Đường dẫn route của ứng dụng — dùng chung để không gõ chuỗi tay ở nhiều nơi.
export const ROUTES = {
  login: '/login',
  changePassword: '/change-password',
  home: '/',
  // Màn Đặt vé chạy TOÀN MÀN HÌNH ngoài khung Admin (như ticketstaff.html của bản cũ) — menu Admin > Vận hành vé > Đặt vé chuyển sang đây.
  booking: '/dat-ve',
  // Các trang khác của khu Đặt vé — cùng khung thanh trên (widgets/booking-layout), mỗi nút một route.
  bookingTransship: '/dat-ve/trung-chuyen',
  bookingHistory: '/dat-ve/lich-su',
  bookingTrips: '/dat-ve/phoi-xe',
  // "Tìm kiếm vé khách hàng" — Enter / bấm kết quả ở ô tìm kiếm trên thanh trên (?q=từ khoá), như customerHistoryView của bản cũ.
  bookingSearch: '/dat-ve/tim-kiem',
  // Kết ca của nhân viên (ERD_KetCa) — mở từ menu tài khoản, không phải nút trên thanh chuyển màn.
  bookingShift: '/dat-ve/ket-ca',
  // Lơ xe / tài xế quét QR vé để xác nhận khách lên xe (C18) — trang toàn màn hình, dùng được trên điện thoại.
  boardingScan: '/quet-ve',
  // Trang KHÁCH HÀNG (đặt vé online, KHÔNG cần đăng nhập — ngoài khung Admin và khu Đặt vé của nhân viên).
  customer: '/khach',
  customerBooking: '/khach/dat-ve',
  customerLookup: '/khach/tra-cuu-ve',
  /** Đăng nhập / đăng ký tài khoản khách (`?mode=register`, `?returnTo=` đường dẫn nội bộ). */
  customerLogin: '/khach/dang-nhap',
  /** "Vé của tôi": các đơn online của khách đang đăng nhập. */
  customerOrders: '/khach/ve-cua-toi',
  /** VNPAY chuyển khách về đây sau khi thanh toán: `?ma=<mã đơn>`. */
  customerPaymentResult: '/khach/thanh-toan/ket-qua',
  // Tuyển dụng của khách: danh sách theo khối (?khoi=office|driver) và trang chi tiết /khach/tuyen-dung/:id.
  customerRecruitment: '/khach/tuyen-dung',
  admin: '/admin',
  adminStaffConfig: '/admin/nhan-su/cau-hinh',
  adminStaff: '/admin/nhan-su/nhan-vien',
  adminAccounts: '/admin/nhan-su/tai-khoan',
  adminStaffStats: '/admin/nhan-su/thong-ke',
  adminRecruitment: '/admin/nhan-su/tuyen-dung',
  adminSiteSettings: '/admin/nhan-su/cai-dat-trang-khach',
  adminStations: '/admin/quan-ly-van-tai/tram-xe',
  adminRoutes: '/admin/quan-ly-van-tai/tuyen-xe',
  adminTrips: '/admin/quan-ly-van-tai/phoi-xe',
  adminPricing: '/admin/quan-ly-van-tai/quan-ly-gia',
  adminTransship: '/admin/quan-ly-van-tai/trung-chuyen',
  adminTicketOffice: '/admin/quan-ly-van-tai/phong-ve',
  adminCustomers: '/admin/quan-ly-van-tai/khach-hang',
  // Đơn thanh toán online của khách (chỉ xem, khóa view_online_orders).
  adminOnlineOrders: '/admin/quan-ly-van-tai/don-online',
  adminVehicles: '/admin/thiet-lap-van-tai/quan-ly-xe',
  adminVehicleTypes: '/admin/thiet-lap-van-tai/loai-xe',
  adminSeatLayouts: '/admin/thiet-lap-van-tai/so-do-ghe',
  adminAgentSetup: '/admin/dai-ly/thiet-lap',
  adminAgentStats: '/admin/dai-ly/thong-ke',
  adminAgentDebt: '/admin/dai-ly/cong-no',
  adminParking: '/admin/giu-xe',
  adminExpenseRequests: '/admin/ke-toan/yeu-cau-chi',
  adminRevenue: '/admin/ke-toan/doanh-thu',
  adminExpenses: '/admin/ke-toan/chi-phi',
  adminAccountingReports: '/admin/ke-toan/bao-cao',
  adminLedgers: '/admin/ke-toan/so-nghiep-vu',
  adminActivity: '/admin/he-thong/nhat-ky',
} as const;

// Tên query param mang theo trang người dùng định vào trước khi bị chuyển sang đăng nhập.
export const RETURN_TO_PARAM = 'returnTo';

// Từ khoá của ô tìm kiếm trên thanh trên khu Đặt vé, truyền xuống trang qua URL (?q=) — trang Tìm kiếm vé đọc để tìm, trang Trung chuyển /
// Lịch sử / Phơi xe đọc để lọc danh sách của mình (ô tìm kiếm chung lọc luôn trang đang mở, như bản cũ).
export const KEYWORD_PARAM = 'q';
