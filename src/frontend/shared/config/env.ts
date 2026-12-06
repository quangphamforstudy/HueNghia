// Đọc biến môi trường build-time ở MỘT chỗ — các layer khác không đọc import.meta.env trực tiếp.
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '');

// CHỈ khi chạy dev (`npm run dev`) và đặt VITE_DEV_MOCK_SESSION=true: dùng phiên admin giả thay vì hỏi
// backend — để xem giao diện khi không chạy backend. Bản build production luôn là false.
export const DEV_MOCK_SESSION = import.meta.env.DEV && import.meta.env.VITE_DEV_MOCK_SESSION === 'true';

// CHỈ khi chạy dev và đặt VITE_DEV_MOCK_DATA=true: Mạng lưới tuyến (trạm, tuyến; đăng ký ở app/index.tsx) và Nhân sự
// (nhân viên, loại nhân viên, tài khoản) được trả bằng dữ liệu giả trong bộ nhớ — chạy giao diện không cần backend. Bản build production luôn là false.
export const DEV_MOCK_DATA = import.meta.env.DEV && import.meta.env.VITE_DEV_MOCK_DATA === 'true';

// Phiên hết sau ngần này phút KHÔNG thao tác — khớp biến IDLE_TIMEOUT_MINUTES của backend (mặc định 30). Chỉ dùng để cảnh báo trước; backend mới là nơi quyết định.
const idleMinutes = Number(import.meta.env.VITE_SESSION_IDLE_MINUTES ?? 30);
export const SESSION_IDLE_MINUTES = Number.isFinite(idleMinutes) && idleMinutes > 0 ? idleMinutes : 30;

// Thời gian chờ tối đa cho 1 request API (ms).
export const API_TIMEOUT_MS = 15_000;
// Ghi (POST / PUT / PATCH / DELETE): backend cho một giao dịch tối đa 30 giây — frontend phải chờ LÂU HƠN, nếu không máy chủ chậm (vd Render + DB từ xa)
// sẽ bị cắt giữa chừng: người dùng thấy "không kết nối được" dù thao tác vẫn được ghi, rồi bấm lại và vướng khóa của lần trước.
export const API_WRITE_TIMEOUT_MS = 35_000;
