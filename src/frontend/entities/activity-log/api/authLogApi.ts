import { asRow, asRows, optNum, optStr, optTime, reqBool, reqEnum, reqId, reqNum, reqStr, reqTime, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { EVENT_TYPES, REVOKE_REASONS } from '../model/types';
import type { AuthEvent, EventFilters, LockedAccount, LoginSession, Page, SessionFilters, UserDevice } from '../model/types';

/**
 * API Nhật ký đăng nhập (Plan/ERD_NhatKyHoatDong v4.2). HỢP ĐỒNG ĐỀ XUẤT cho backend — tên trường JSON theo cột ERD (snake_case).
 * Phạm vi CHỈ đăng nhập (user_sessions, user_devices, auth_events); không còn nhật ký thao tác chung (activity_logs đã bỏ) và KHÔNG còn duyệt đăng nhập (login_approvals đã bỏ):
 * tài khoản đang có phiên sống ở thiết bị này thì bị từ chối đăng nhập ở thiết bị khác (xem POST /auth/login ở loginByUsername.ts).
 * Mọi thao tác ghi: backend lấy người thao tác từ phiên, TỰ KIỂM khóa quyền rồi ghi một giao dịch. API KHÔNG BAO GIỜ trả token_hash /
 * device_token_hash. Danh sách lọc + phân trang ở backend (limit/offset, mới nhất trước) để không tải nhật ký không giới hạn.
 *
 * XEM (khóa view_activity_logs — nhãn "Xem nhật ký đăng nhập")
 *   GET  /admin/auth-log/sessions?q&reason&from&to&limit&offset
 *          → { items[{ session_id, username, full_name, device_label, platform, ip, created_at, revoked_at, revoke_reason, revoked_by_name, last_seen_at }], total }
 *          q tìm theo tài khoản / họ tên / thiết bị / IP; reason = 'active' (đang hoạt động) hoặc một revoke_reason. "Đang hoạt động" backend tính theo
 *          cùng quy tắc bước 4 của luồng đăng nhập (đã quá expires_at / idle / closing thì trả revoked_at + revoke_reason tương ứng, không chờ job 5 phút).
 *          Ngày lọc theo created_at (giờ đăng nhập).
 *   GET  /admin/auth-log/events?q&event_type&reason&from&to&limit&offset   (reason = detail.reason của login_blocked, vd session_active_other_device)
 *          → { items[{ event_id, occurred_at, username, event_type login_failed|login_blocked|account_unlocked|device_unblocked, device_label, ip, user_agent,
 *                      reason, failed_count, locked, by_name }], total }   (reason / failed_count / locked / by_name tách từ auth_events.detail)
 *   GET  /admin/auth-log/locked-accounts     → [{ user_id, username, full_name, is_root, failed_login_count, failed_login_locked_at }] (users.failed_login_locked_at IS NOT NULL)
 *
 * THU HỒI PHIÊN (khóa revoke_sessions; người bấm cần thêm view_activity_logs để thấy dòng)
 *   POST /admin/auth-log/sessions/:id/revoke → revoke_reason = admin_revoke, revoked_by = người gọi. 403 nếu phiên của chính mình, của admin gốc hoặc nhóm HR được bảo vệ;
 *                                              409 NOT_ACTIVE nếu phiên đã kết thúc.
 * MỞ KHÓA NHẬP SAI (khóa manage_accounts; tài khoản HR chỉ admin gốc mở, tài khoản admin gốc chỉ admin gốc khác mở)
 *   POST /admin/auth-log/locked-accounts/:user_id/unlock → đặt failed_login_count = 0, failed_login_locked_at = NULL, ghi auth_events account_unlocked.
 *
 * THIẾT BỊ (khóa manage_devices — nhãn "Chặn và mở chặn thiết bị"; thay approve_devices của v4.1)
 *   GET  /admin/auth-log/devices?q&status        → [{ device_id, username, full_name, label, platform, first_ip, last_ip, first_seen_at, last_seen_at, status active|blocked,
 *                                                     blocked_by_name, blocked_at, block_note, shared_with }]  (shared_with = số tài khoản KHÁC dùng chung trình duyệt)
 *   POST /admin/auth-log/devices/:id/block       { note } (bắt buộc; thu hồi phiên đang sống của thiết bị với device_blocked)
 *   POST /admin/auth-log/devices/:id/unblock     — ghi auth_events device_unblocked (detail.by)
 */

const qs = (params: Record<string, string | number>) => {
  const s = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
  return s ? `?${s}` : '';
};
const post = async (path: string, body?: unknown) => void (await request(path, { method: 'POST', body }));
const page = <T>(data: unknown, map: (r: Row) => T): Page<T> => {
  const r = asRow(data);
  return { items: asRows(r.items ?? []).map(map), total: reqNum(r, 'total') };
};
const paging = (p: { page: number; pageSize: number }) => ({ limit: p.pageSize, offset: (p.page - 1) * p.pageSize });

const toSession = (r: Row): LoginSession => ({
  id: reqId(r, 'session_id'),
  username: reqStr(r, 'username'),
  fullName: optStr(r, 'full_name'),
  deviceLabel: optStr(r, 'device_label'),
  platform: optStr(r, 'platform'),
  ip: optStr(r, 'ip'),
  createdAt: reqTime(r, 'created_at'),
  revokedAt: optTime(r, 'revoked_at'),
  revokeReason: r.revoke_reason == null ? null : reqEnum(r, 'revoke_reason', REVOKE_REASONS),
  revokedByName: optStr(r, 'revoked_by_name'),
  lastSeenAt: optTime(r, 'last_seen_at'),
});
export async function listSessions(f: SessionFilters, p: { page: number; pageSize: number }, signal?: AbortSignal): Promise<Page<LoginSession>> {
  const data = await request(`/admin/auth-log/sessions${qs({ q: f.q.trim(), reason: f.reason, from: f.from, to: f.to, ...paging(p) })}`, { signal });
  return page(data, toSession);
}
export const revokeSession = (id: string) => post(`/admin/auth-log/sessions/${id}/revoke`);

const toEvent = (r: Row): AuthEvent => ({
  id: reqId(r, 'event_id'),
  occurredAt: reqTime(r, 'occurred_at'),
  username: optStr(r, 'username'),
  eventType: reqEnum(r, 'event_type', EVENT_TYPES),
  deviceLabel: optStr(r, 'device_label'),
  ip: optStr(r, 'ip'),
  userAgent: optStr(r, 'user_agent'),
  reason: optStr(r, 'reason'),
  failedCount: optNum(r, 'failed_count'),
  locked: r.locked == null ? false : reqBool(r, 'locked'),
  byName: optStr(r, 'by_name'),
});
export async function listEvents(f: EventFilters, p: { page: number; pageSize: number }, signal?: AbortSignal): Promise<Page<AuthEvent>> {
  const data = await request(
    `/admin/auth-log/events${qs({ q: f.q.trim(), event_type: f.eventType, reason: f.reason, from: f.from, to: f.to, ...paging(p) })}`,
    { signal },
  );
  return page(data, toEvent);
}

export const listLockedAccounts = async (signal?: AbortSignal): Promise<LockedAccount[]> =>
  asRows(await request('/admin/auth-log/locked-accounts', { signal })).map((r) => ({
    userId: reqId(r, 'user_id'),
    username: reqStr(r, 'username'),
    fullName: optStr(r, 'full_name'),
    isRoot: r.is_root === true,
    failedCount: optNum(r, 'failed_login_count') ?? 0,
    lockedAt: reqTime(r, 'failed_login_locked_at'),
  }));
export const unlockAccount = (userId: string) => post(`/admin/auth-log/locked-accounts/${userId}/unlock`);

export const listDevices = async (q: string, status: string, signal?: AbortSignal): Promise<UserDevice[]> =>
  asRows(await request(`/admin/auth-log/devices${qs({ q: q.trim(), status })}`, { signal })).map((r) => ({
    id: reqId(r, 'device_id'),
    username: reqStr(r, 'username'),
    fullName: optStr(r, 'full_name'),
    label: optStr(r, 'label'),
    platform: optStr(r, 'platform'),
    firstIp: optStr(r, 'first_ip'),
    lastIp: optStr(r, 'last_ip'),
    firstSeenAt: reqTime(r, 'first_seen_at'),
    lastSeenAt: optTime(r, 'last_seen_at'),
    status: reqEnum(r, 'status', ['active', 'blocked'] as const),
    blockedByName: optStr(r, 'blocked_by_name'),
    blockedAt: optTime(r, 'blocked_at'),
    blockNote: optStr(r, 'block_note'),
    sharedWith: optNum(r, 'shared_with') ?? 0,
  }));
export const blockDevice = (id: string, note: string) => post(`/admin/auth-log/devices/${id}/block`, { note: note.trim() });
export const unblockDevice = (id: string) => post(`/admin/auth-log/devices/${id}/unblock`);
