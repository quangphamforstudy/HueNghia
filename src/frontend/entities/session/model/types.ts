/**
 * Phiên đăng nhập phía frontend — ánh xạ từ ERD "Đăng nhập - Đăng xuất":
 *
 *   users           → SessionUser: chỉ phần cần cho phiên (user_id, username, must_change_password,
 *                     role_id → Role). KHÔNG mang password_hash, phone_number, email, address.
 *   roles           → Role { id: smallint, code: text UK, name }
 *   user_sessions   → Session.id / Session.expiresAt. token_hash (UK) KHÔNG bao giờ tới frontend:
 *                     backend giữ token trong cookie httpOnly, DB chỉ lưu hash.
 *   permissions,
 *   role_permissions,
 *   user_permission_overrides
 *                   → Session.permissions: danh sách permissions.key HIỆU LỰC (quyền của role, đã áp
 *                     override `effect` của riêng user). Backend tính sẵn — frontend không tự ghép
 *                     role_permissions + overrides để tránh 2 nơi giữ 2 luật khác nhau.
 *   auth_events     → chỉ ghi ở backend (login_failed / login_blocked / account_unlocked / device_unblocked; ERD_NhatKyHoatDong v4.2).
 */

/** permissions.key (TEXT, PK) — vd 'sell_ticket'. Danh mục cụ thể do backend quản lý. */
export type PermissionKey = string;

export interface Role {
  /** roles.id (SMALLINT) */
  id: number;
  /** roles.code (TEXT, UK) — dùng để so sánh trong code, không dùng `name`. */
  code: string;
  /** roles.name — nhãn hiển thị. */
  name: string;
}

export interface SessionUser {
  /** users.user_id (UUID) */
  id: string;
  /** users.username (CITEXT, UK) */
  username: string;
  /**
   * users.must_change_password — true khi tài khoản đang dùng mật khẩu tạm (vd admin vừa cấp/đặt lại).
   * Luồng đổi mật khẩu chưa nằm trong phạm vi Login; giá trị được giữ sẵn để route guard dùng sau này.
   */
  mustChangePassword: boolean;
  role: Role;
}

export interface Session {
  /** user_sessions.id (UUID) */
  id: string;
  /** user_sessions.expires_at (ISO 8601) */
  expiresAt: string;
  user: SessionUser;
  permissions: PermissionKey[];
  /** C2: quyền người này được phép cấp cho người khác (trần ủy quyền) — backend tính sẵn; admin gốc = cả danh mục. */
  grantablePermissions: PermissionKey[];
}

export type SessionState =
  | { status: 'unknown' } // đang hỏi backend xem đã có phiên chưa (lúc khởi động app)
  | { status: 'error'; message: string } // không hỏi được (mất mạng, máy chủ lỗi) — KHÔNG phải chưa đăng nhập; chỉ có lúc khởi động
  | { status: 'anonymous' }
  | { status: 'authenticated'; session: Session };
