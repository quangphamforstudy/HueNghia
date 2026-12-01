export type AccountField = 'employee' | 'username' | 'password';
export type AccountErrors = Partial<Record<AccountField, string>>;

export interface AccountFormValues {
  isNew: boolean;
  employeeId: number | '';
  username: string;
  /** Mật khẩu tạm — KHÔNG trim (khoảng trắng có thể là một phần mật khẩu). Khi sửa: rỗng = giữ mật khẩu cũ. */
  password: string;
}

/** users.username: CHECK ^[a-z0-9._-]{3,32}$ (ERD v3.2; API đổi về chữ thường). */
export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
/** Chính sách mật khẩu ở API (ERD mục MẬT KHẨU): tối thiểu 8 ký tự, không trùng username. */
export const PASSWORD_MIN = 8;

/**
 * Kiểm tra form Thêm / Sửa tài khoản theo ERD v3.2:
 *  - Nhân viên: bắt buộc khi tạo.
 *  - Tên tài khoản: bắt buộc (cả khi sửa — form Sửa cho đổi tên); chữ thường, số, . _ -; 3 đến 32 ký tự (chữ hoa tự đổi về chữ thường).
 *  - Mật khẩu: bắt buộc khi tạo; khi sửa để trống = giữ cũ. Có nhập thì tối thiểu 8 ký tự, không trùng tên tài khoản. Không trim.
 */
export function validateAccount(v: AccountFormValues): AccountErrors {
  const e: AccountErrors = {};
  const username = v.username.trim().toLowerCase();
  if (v.isNew && v.employeeId === '') e.employee = 'Chọn nhân viên cần tạo tài khoản.';
  if (!username) e.username = 'Nhập tên tài khoản.';
  else if (!USERNAME_RE.test(username)) e.username = 'Chỉ gồm chữ thường, số, dấu . _ -; dài 3 đến 32 ký tự.';
  if (v.isNew && !v.password) e.password = 'Nhập mật khẩu tạm.';
  else if (v.password && v.password.length < PASSWORD_MIN) e.password = `Mật khẩu tối thiểu ${PASSWORD_MIN} ký tự.`;
  else if (v.password && v.password.toLowerCase() === username) e.password = 'Mật khẩu không được trùng tên tài khoản.';
  return e;
}
