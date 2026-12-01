/**
 * Tài khoản truy cập hệ thống — bảng `users` của ERD v3.2. Quyền lấy từ LOẠI nhân viên của hồ sơ
 * (không có vai trò, không có quyền riêng); SĐT, email, loại nằm ở hồ sơ nhân viên, trang Tài khoản chỉ hiển thị.
 */

export interface Account {
  /** users.user_id */
  id: string;
  /** users.employee_id — hồ sơ nhân viên của tài khoản; null chỉ với admin gốc (không có hồ sơ). */
  employeeId: number | null;
  username: string;
  /** false = khóa thủ công (khóa ở menu Cập nhật). */
  isActive: boolean;
  /** users.lock_reason — lý do khóa thủ công; rỗng khi đang hoạt động. */
  lockReason: string;
  /** true khi admin vừa cấp/đặt lại mật khẩu → người dùng phải đổi ở lần đăng nhập tới. */
  mustChangePassword: boolean;
  /** Đang bị khóa nhập sai (users.failed_login_locked_at IS NOT NULL, ERD v3.2). Backend trả giá trị HIỆU LỰC: admin gốc quá root_failed_lock_minutes thì false. */
  failedLoginLocked: boolean;
  lastLoginAt: number | null;
  createdBy: string | null;
  createdAt: number | null;
}
