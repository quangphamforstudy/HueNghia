import { mockApiError } from '@/shared/api';
import { deepClone } from '@/shared/lib';

/**
 * Kho dữ liệu CỤC BỘ của màn Tài khoản (users) khi dev chạy không có backend (VITE_DEV_MOCK_DATA): đọc/ghi trong bộ nhớ trang
 * (F5 là về dữ liệu ban đầu). Trả đúng hình dạng JSON của hợp đồng ở accountApi.ts.
 * Tài khoản gắn nhân viên qua users.employee_id (u-hr → NV00001, u-an → NV00002...); trang ghép với hồ sơ nhân viên theo cột này.
 */

type Row = Record<string, unknown>;

const err = mockApiError;
const clone = deepClone;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const user = (user_id: string, employee_id: number | null, username: string, over: Row = {}): Row => ({
  user_id,
  employee_id,
  username,
  is_active: true,
  lock_reason: null,
  must_change_password: false,
  failed_login_locked: false,
  last_login_at: null,
  created_by: 'dev-admin',
  created_at: ago(120 * DAY),
  ...over,
});

const users: Row[] = [
  user('dev-admin', null, 'admin', { last_login_at: ago(HOUR), created_by: null, created_at: ago(400 * DAY) }),
  user('u-hr', 1, 'ha.hr', { last_login_at: ago(3 * HOUR) }),
  user('u-an', 2, 'an.tongdai', { must_change_password: true, created_at: ago(2 * DAY) }),
  user('u-bich', 3, 'bich.phongve', { is_active: false, lock_reason: 'Nghi lộ mật khẩu', last_login_at: ago(9 * DAY) }),
  user('u-em', 6, 'em.phuxe', { last_login_at: ago(30 * DAY), failed_login_locked: true }),
];

const findUser = (id: string) => {
  const row = users.find((u) => u.user_id === decodeURIComponent(id));
  if (!row) throw err(404, 'NOT_FOUND', 'Không tìm thấy tài khoản.');
  return row;
};
/** Xử lý một "request" của màn này; trả undefined nếu đường dẫn không thuộc màn này. */
export function handleAccountRequest(path: string, method: string, body: unknown): unknown {
  const b = (body ?? {}) as Row;
  if (path === '/admin/users') {
    if (method === 'GET') return clone(users);
    if (method === 'POST') {
      const employee_id = Number(b.employee_id);
      if (!Number.isInteger(employee_id) || employee_id <= 0) throw err(400, 'EMPLOYEE_REQUIRED', 'Chọn nhân viên cần tạo tài khoản.');
      if (users.some((u) => u.employee_id === employee_id)) throw err(409, 'EMPLOYEE_HAS_ACCOUNT', 'Nhân viên này đã có tài khoản.');
      const username = str(b.username);
      if (!username) throw err(400, 'USERNAME_REQUIRED', 'Nhập tên tài khoản.');
      if (users.some((u) => String(u.username).toLowerCase() === username.toLowerCase())) throw err(409, 'USERNAME_EXISTS', 'Tên tài khoản đã tồn tại.');
      if (!b.password) throw err(400, 'PASSWORD_REQUIRED', 'Nhập mật khẩu tạm.');
      users.push(user(`u-${Date.now()}`, employee_id, username, { must_change_password: true, created_at: new Date().toISOString() }));
      return null;
    }
  }
  // Mở khóa nhập sai (hợp đồng ở entities/activity-log): chỉ xử lý tài khoản của kho này, còn lại để request đi tiếp.
  const unlock = /^\/admin\/auth-log\/locked-accounts\/([^/]+)\/unlock$/.exec(path);
  if (unlock && users.some((u) => u.user_id === unlock[1])) {
    Object.assign(findUser(unlock[1]), { failed_login_locked: false });
    return null;
  }
  let m = /^\/admin\/users\/([^/]+)$/.exec(path);
  if (m && method === 'PATCH') {
    const row = findUser(m[1]);
    const username = str(b.username);
    if (!username) throw err(400, 'USERNAME_REQUIRED', 'Nhập tên tài khoản.');
    if (users.some((u) => u !== row && String(u.username).toLowerCase() === username.toLowerCase()))
      throw err(409, 'USERNAME_EXISTS', 'Tên tài khoản đã tồn tại.');
    Object.assign(row, { username }, b.password ? { must_change_password: true } : {});
    return null;
  }
  m = /^\/admin\/users\/([^/]+)\/(status)$/.exec(path);
  if (m) {
    const row = findUser(m[1]);
    if (m[2] === 'status' && method === 'PATCH') {
      // Khóa bắt buộc lý do và lưu lại; mở khóa không cần lý do, xóa lý do cũ (ERD: lock_reason NOT NULL khi is_active = false).
      if (b.is_active) Object.assign(row, { is_active: true, lock_reason: null });
      else {
        const reason = str(b.reason);
        if (!reason) throw err(400, 'REASON_REQUIRED', 'Nhập lý do khóa.');
        Object.assign(row, { is_active: false, lock_reason: reason });
      }
      return null;
    }
  }
  return undefined;
}
