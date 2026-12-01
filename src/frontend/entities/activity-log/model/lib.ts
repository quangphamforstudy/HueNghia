import type { AuthEvent, EventType, RevokeReason } from './types';

export const REVOKE_REASON_LABEL: Record<RevokeReason, string> = {
  logout: 'Tự đăng xuất',
  expired: 'Hết hạn phiên',
  idle_timeout: 'Không hoạt động quá lâu',
  browser_closed: 'Đóng hết tab',
  relogin: 'Đăng nhập lại cùng thiết bị',
  admin_revoke: 'Quản trị thu hồi',
  account_locked: 'Tài khoản bị khóa',
  employee_status: 'Nhân viên nghỉ việc',
  password_changed: 'Đổi mật khẩu',
  username_changed: 'Đổi tên đăng nhập',
  device_blocked: 'Thiết bị bị chặn',
};

export const EVENT_TYPE_LABEL: Record<EventType, string> = {
  login_failed: 'Đăng nhập sai',
  login_blocked: 'Bị chặn đăng nhập',
  account_unlocked: 'Mở khóa tài khoản',
  device_unblocked: 'Mở chặn thiết bị',
};

/** Lý do login_blocked / account_unlocked (detail.reason). Giá trị lạ hiển thị nguyên văn. */
export const BLOCK_REASON_LABEL: Record<string, string> = {
  employee_locked: 'Nhân viên đã nghỉ việc',
  manual_locked: 'Tài khoản bị khóa thủ công',
  failed_login_locked: 'Tài khoản bị khóa do nhập sai mật khẩu',
  device_blocked: 'Thiết bị bị chặn',
  session_active_other_device: 'Tài khoản đang có phiên sống ở thiết bị khác',
  root_auto_unlock: 'Admin gốc tự hết khóa sau thời gian quy định',
};

/** Câu mô tả một dòng sự kiện, dựng từ các trường backend trả (không tự đoán thêm). */
export function eventSummary(e: AuthEvent): string {
  switch (e.eventType) {
    case 'login_failed':
      return `Sai mật khẩu hoặc tên đăng nhập${e.failedCount != null ? ` (lần ${e.failedCount})` : ''}${e.locked ? ' — tài khoản bị khóa' : ''}`;
    case 'login_blocked':
      return BLOCK_REASON_LABEL[e.reason] ?? (e.reason || 'Bị chặn đăng nhập');
    case 'account_unlocked':
      return `${e.byName ? `${e.byName} mở khóa` : (BLOCK_REASON_LABEL[e.reason] ?? 'Tự mở khóa')}`;
    case 'device_unblocked':
      return e.byName ? `${e.byName} mở chặn thiết bị` : 'Mở chặn thiết bị';
  }
}

/** "2 giờ 5 phút" / "12 phút" / "dưới 1 phút" — thời lượng phiên; `end` = giờ kết thúc hoặc hiện tại nếu đang hoạt động. */
export function formatDuration(startMs: number, endMs: number): string {
  const min = Math.max(0, Math.floor((endMs - startMs) / 60_000));
  if (min < 1) return 'dưới 1 phút';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  return [d && `${d} ngày`, h && `${h} giờ`, m && `${m} phút`].filter(Boolean).join(' ');
}
