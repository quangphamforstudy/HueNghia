import { request } from '@/shared/api';
import { toSession } from '@/entities/session';
import type { Session } from '@/entities/session';

/**
 * POST /auth/change-password  body: { current_password, new_password }   (cần cookie phiên)
 *
 * Backend (theo ERD) cần:
 *  1. Xác định user từ phiên hiện tại (user_sessions, chưa revoked_at, chưa quá expires_at).
 *  2. So current_password với users.password_hash; áp chính sách mật khẩu cho new_password.
 *  3. Ghi password_hash mới, đặt users.must_change_password = false.
 *  4. Thu hồi các phiên KHÁC của user (user_sessions.revoked_at, revoke_reason = 'password_changed'),
 *     giữ phiên hiện tại.
 *  5. Không ghi nhật ký đăng nhập riêng: các phiên khác kết thúc bằng user_sessions.revoke_reason = 'password_changed' (ERD_NhatKyHoatDong v4.2).
 *  6. Trả về SessionDto của phiên hiện tại (must_change_password lúc này = false).
 *
 * Lỗi: 400 { error: { code: 'INVALID_CURRENT_PASSWORD' } } · 422 { error: { code: 'WEAK_PASSWORD', message } }
 *      · 401 khi phiên không còn hiệu lực.
 */
export async function changePassword(input: { currentPassword: string; newPassword: string }, signal?: AbortSignal): Promise<Session> {
  const data = await request('/auth/change-password', {
    method: 'POST',
    body: { current_password: input.currentPassword, new_password: input.newPassword },
    signal,
  });
  return toSession(data);
}
