import { bulkCall, asRows, optNum, optStr, optStrOrNull, optTime, reqBool, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import type { Account } from '../model/types';

/**
 * API Tài khoản (users). HỢP ĐỒNG ĐỀ XUẤT cho backend —
 * tên trường JSON bám đúng tên cột ERD. Mật khẩu chỉ gửi lên 1 lần; backend băm thành password_hash.
 * Dev chạy không có backend (VITE_DEV_MOCK_DATA): kho cục bộ accountStore.ts trả lời qua bộ chặn request do tầng app đăng ký (app/index.tsx).
 */

const toAccount = (r: Row): Account => ({
  id: reqStr(r, 'user_id'),
  employeeId: optNum(r, 'employee_id'),
  username: reqStr(r, 'username'),
  isActive: reqBool(r, 'is_active'),
  lockReason: optStr(r, 'lock_reason'),
  mustChangePassword: reqBool(r, 'must_change_password'),
  failedLoginLocked: r.failed_login_locked == null ? false : reqBool(r, 'failed_login_locked'),
  lastLoginAt: optTime(r, 'last_login_at'),
  createdBy: optStrOrNull(r, 'created_by'),
  createdAt: optTime(r, 'created_at'),
});

/**
 * GET /admin/users → [{ user_id, employee_id, username, is_active, lock_reason, must_change_password, failed_login_locked, last_login_at, created_by, created_at }]
 * (không bao giờ trả password_hash). failed_login_locked = boolean HIỆU LỰC của khóa nhập sai (users.failed_login_locked_at IS NOT NULL, admin gốc quá
 * root_failed_lock_minutes thì false) để trang hiện trạng thái và nút "Mở khóa nhập sai" (ERD_NhanSu v3.2, bậc 3 của account_login_state).
 * Mở khóa nhập sai dùng POST /admin/auth-log/locked-accounts/:user_id/unlock (khóa manage_accounts) — xem entities/activity-log.
 */
export async function listAccounts(signal?: AbortSignal): Promise<Account[]> {
  return asRows(await request('/admin/users', { signal })).map(toAccount);
}

/** Form Sửa: tên đăng nhập và mật khẩu mới (rỗng = giữ mật khẩu cũ). SĐT, email, loại sửa ở hồ sơ nhân viên; trạng thái qua setAccountActive. */
export interface AccountInput {
  username: string;
  password: string;
}

/**
 * POST /admin/users { employee_id, username, password } — tạo tài khoản CHO 1 NHÂN VIÊN ĐÃ CÓ (thêm ở
 * Quản lý nhân viên trước). Backend, trong cùng 1 giao dịch: tạo users (is_active = true, must_change_password = true,
 * created_by = người tạo, employee_id = nhân viên đã chọn; ERD: liên kết nằm ở users.employee_id, bảng employees không có cột user_id);
 * từ chối nếu nhân viên đã có tài khoản.
 */
export async function createAccount(employeeId: number, username: string, password: string): Promise<void> {
  await request('/admin/users', { method: 'POST', body: { employee_id: employeeId, username: username.trim(), password } });
}

/**
 * PATCH /admin/users/:id { username, password? } — đổi tên đăng nhập (thu hồi phiên, ghi username_changed) và/hoặc
 * đặt mật khẩu mới (must_change_password = true). Không gửi password khi để trống.
 */
export async function updateAccount(id: string, input: AccountInput): Promise<void> {
  await request(`/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { username: input.username.trim(), ...(input.password ? { password: input.password } : {}) },
  });
}

/**
 * PATCH /admin/users/:id/status { is_active, reason? } — khóa thì bắt buộc reason (ERD: users.lock_reason NOT NULL khi khóa; backend đặt
 * locked_at, locked_by và thu hồi các phiên đang mở). Mở khóa không gửi reason.
 */
export async function setAccountActive(id: string, isActive: boolean, reason = ''): Promise<void> {
  await request(`/admin/users/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: { is_active: isActive, ...(isActive ? {} : { reason: reason.trim() }) },
  });
}

/** A3: khóa / mở khóa nhiều tài khoản trong MỘT request (POST /admin/users/status-many) → kết quả từng user_id. */
export const setAccountsActive = (ids: string[], isActive: boolean, reason = '') =>
  bulkCall('/admin/users/status-many', { ids, is_active: isActive, ...(isActive ? {} : { reason: reason.trim() }) });
