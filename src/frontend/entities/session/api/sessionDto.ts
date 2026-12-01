import type { Session } from '../model/types';

/**
 * Hình dạng JSON backend trả về khi đăng nhập thành công và khi hỏi phiên hiện tại.
 * Tên trường bám theo cột trong ERD (users / roles / user_sessions). Đây là HỢP ĐỒNG ĐỀ XUẤT cho
 * backend — đổi ở đây thì chỉ cần sửa `toSession` bên dưới, phần còn lại của frontend không đổi.
 *
 * {
 *   "session":     { "id": "<user_sessions.id>", "expires_at": "2026-10-07T12:00:00Z" },
 *   "user":        { "user_id": "<uuid>", "username": "tongdai01", "must_change_password": false,
 *                    "role": { "id": 2, "code": "call_center", "name": "Nhân viên tổng đài" } },
 *   "permissions": ["book_ticket", "sell_ticket"],
 *   "grantable_permissions": ["book_ticket"]   // C2: quyền được phép cấp cho người khác (admin gốc = cả danh mục)
 * }
 */
export interface SessionDto {
  session: { id: string; expires_at: string };
  user: {
    user_id: string;
    username: string;
    must_change_password: boolean;
    role: { id: number; code: string; name: string };
  };
  permissions: string[];
  /** C2 — thiếu (backend cũ) thì coi như không cấp được gì. */
  grantable_permissions?: string[];
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isSessionDto(v: unknown): v is SessionDto {
  if (!isObject(v) || !isObject(v.session) || !isObject(v.user) || !isObject(v.user.role)) return false;
  const { session, user, permissions, grantable_permissions: grantable } = v;
  const role = user.role as Record<string, unknown>;
  return (
    typeof session.id === 'string' &&
    typeof session.expires_at === 'string' &&
    typeof user.user_id === 'string' &&
    typeof user.username === 'string' &&
    typeof user.must_change_password === 'boolean' &&
    typeof role.id === 'number' &&
    typeof role.code === 'string' &&
    typeof role.name === 'string' &&
    Array.isArray(permissions) &&
    permissions.every((p) => typeof p === 'string') &&
    (grantable === undefined || (Array.isArray(grantable) && grantable.every((p) => typeof p === 'string')))
  );
}

/** Kiểm tra + chuyển DTO sang model. Phản hồi sai hình dạng → ném lỗi thay vì để dữ liệu hỏng lọt vào app. */
export function toSession(data: unknown): Session {
  if (!isSessionDto(data)) {
    throw new Error('Phản hồi phiên đăng nhập từ máy chủ không đúng định dạng.');
  }
  return {
    id: data.session.id,
    expiresAt: data.session.expires_at,
    user: {
      id: data.user.user_id,
      username: data.user.username,
      mustChangePassword: data.user.must_change_password,
      role: { id: data.user.role.id, code: data.user.role.code, name: data.user.role.name },
    },
    permissions: [...data.permissions],
    grantablePermissions: [...(data.grantable_permissions ?? [])],
  };
}
