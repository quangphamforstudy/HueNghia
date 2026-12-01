import { request } from '@/shared/api';
import { toSession } from '@/entities/session';
import type { Session } from '@/entities/session';
import type { LoginCredentials } from '../model/types';

/**
 * POST /auth/login  body: { username, password }
 *
 * Backend (theo ERD) cần:
 *  1. Tìm users theo username (citext), so mật khẩu với password_hash, kiểm tra is_active.
 *  2. Tạo user_sessions (token ngẫu nhiên → lưu token_hash, expires_at, ip, user_agent),
 *     cập nhật users.last_login_at.
 *  3. Ghi auth_events CHỈ cho lần thất bại / bị chặn (login_failed, login_blocked; occurred_at, username, user_id, session_id, device_id, ip,
 *     user_agent, detail). Đăng nhập thành công KHÔNG ghi auth_events: dòng user_sessions đã là bản ghi (ERD_NhatKyHoatDong v4.2, luồng 6 bước).
 *  4. Đặt token vào cookie httpOnly + Secure + SameSite, trả về body dạng SessionDto
 *     (gồm users.must_change_password để frontend biết có phải bắt đổi mật khẩu không).
 *
 * Lỗi: 401 { error: { code: 'INVALID_CREDENTIALS' } } · 403 { error: { code: 'ACCOUNT_INACTIVE' } }
 *      · 409 { error: { code: 'SESSION_ACTIVE_OTHER_DEVICE' } } (ERD_NhatKyHoatDong v4.2 bước 5c: tài khoản đang có phiên sống ở thiết bị khác thì TỪ CHỐI,
 *        không cấp phiên, không ngoại lệ kể cả admin gốc; ghi auth_events login_blocked; message chung chung, không lộ thiết bị / IP / giờ phiên kia).
 *      Đăng nhập lại ở CÙNG thiết bị đang có phiên (mất cookie phiên) vẫn được: phiên cũ đóng với revoke_reason = relogin.
 */
export async function loginByUsername(credentials: LoginCredentials, signal?: AbortSignal): Promise<Session> {
  const data = await request('/auth/login', {
    method: 'POST',
    body: { username: credentials.username.trim(), password: credentials.password },
    signal,
  });
  return toSession(data);
}
