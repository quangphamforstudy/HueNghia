import { request, isApiError } from '@/shared/api';
import { DEV_MOCK_SESSION } from '@/shared/config';
import type { Session } from '../model/types';
import { toSession } from './sessionDto';

/**
 * GET /auth/session — hỏi backend phiên hiện tại (dựa trên cookie httpOnly).
 * 401 = chưa đăng nhập / phiên hết hạn / đã bị thu hồi (user_sessions.revoked_at) → trả về null.
 * Lỗi khác (mạng, 5xx) ném ra để nơi gọi quyết định.
 */
export async function getCurrentSession(signal?: AbortSignal): Promise<Session | null> {
  if (DEV_MOCK_SESSION) return DEV_SESSION;
  try {
    const data = await request('/auth/session', { signal });
    return toSession(data);
  } catch (err) {
    if (isApiError(err) && err.status === 401) return null;
    throw err;
  }
}

/** Phiên admin giả — CHỈ khi DEV_MOCK_SESSION bật (dev, chưa có backend). Không có dữ liệu nghiệp vụ nào kèm theo. */
const DEV_SESSION: Session = {
  id: 'dev-session',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  permissions: [],
  grantablePermissions: [],
  user: { id: 'dev-admin', username: 'admin', mustChangePassword: false, role: { id: 0, code: 'admin', name: 'Quản trị viên hệ thống' } },
};
