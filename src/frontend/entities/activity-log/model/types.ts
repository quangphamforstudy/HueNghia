/** Nhật ký đăng nhập (Plan/ERD_NhatKyHoatDong v4.2). Thời điểm là epoch ms. Chỉ phạm vi đăng nhập — không ghi thao tác trên web. */

export const REVOKE_REASONS = [
  'logout',
  'expired',
  'idle_timeout',
  'browser_closed',
  'relogin',
  'admin_revoke',
  'account_locked',
  'employee_status',
  'password_changed',
  'username_changed',
  'device_blocked',
] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

export interface LoginSession {
  id: string;
  username: string;
  fullName: string;
  deviceLabel: string;
  platform: string;
  ip: string;
  createdAt: number;
  /** null = đang hoạt động (đã tính theo quy tắc bước 4, không chờ job 5 phút). */
  revokedAt: number | null;
  revokeReason: RevokeReason | null;
  revokedByName: string;
  lastSeenAt: number | null;
}

export interface SessionFilters {
  q: string;
  /** '' = tất cả; 'active' = đang hoạt động; còn lại là một RevokeReason. */
  reason: string;
  from: string;
  to: string;
}

export const EVENT_TYPES = ['login_failed', 'login_blocked', 'account_unlocked', 'device_unblocked'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface AuthEvent {
  id: string;
  occurredAt: number;
  username: string;
  eventType: EventType;
  deviceLabel: string;
  ip: string;
  userAgent: string;
  /** Lý do / số lần sai / người mở — backend trả sẵn dạng đã tách, frontend chỉ dựng câu hiển thị. */
  reason: string;
  failedCount: number | null;
  locked: boolean;
  byName: string;
}

export interface EventFilters {
  q: string;
  eventType: string;
  /** '' = tất cả; một lý do của login_blocked (vd session_active_other_device). */
  reason: string;
  from: string;
  to: string;
}

export interface LockedAccount {
  userId: string;
  username: string;
  fullName: string;
  isRoot: boolean;
  failedCount: number;
  lockedAt: number;
}

export interface UserDevice {
  id: string;
  username: string;
  fullName: string;
  label: string;
  platform: string;
  firstIp: string;
  lastIp: string;
  firstSeenAt: number;
  lastSeenAt: number | null;
  status: 'active' | 'blocked';
  blockedByName: string;
  blockedAt: number | null;
  blockNote: string;
  /** Số tài khoản khác từng dùng chung trình duyệt này (cùng device_token_hash). */
  sharedWith: number;
}

export interface Page<T> {
  items: T[];
  total: number;
}
