// Quy tắc THUẦN của module Nhân sự (không phụ thuộc Nest/Prisma), bám Plan/ERD_NhanSu_PhanQuyen.mmd v3.1 và
// src/frontend/entities/{staff,account}/model/* — câu chữ lỗi khớp frontend để hiện nguyên văn.

/** users.username: chữ thường, số, . _ - ; 3–32 ký tự (CHECK trong migration). API đổi về chữ thường trước khi kiểm. */
export const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;
export const normalizeUsername = (s: string) => s.trim().toLowerCase();
export const usernameFormatError = (u: string): string | null => (USERNAME_RE.test(u) ? null : 'Chỉ gồm chữ thường, số, dấu . _ -; dài 3 đến 32 ký tự.');

export const PASSWORD_MIN = 8;
/** Mật khẩu do người khác đặt (tạo tài khoản, đặt lại): tối thiểu 8 ký tự, không trùng tên tài khoản (ERD mục MẬT KHẨU). */
export function accountPasswordError(password: string, username: string): string | null {
  if (password.length < PASSWORD_MIN) return `Mật khẩu tối thiểu ${PASSWORD_MIN} ký tự.`;
  if (password.length > 128) return 'Mật khẩu tối đa 128 ký tự.';
  if (password.toLowerCase() === username.toLowerCase()) return 'Mật khẩu không được trùng tên tài khoản.';
  return null;
}

export const emailError = (e: string): string | null => (/^\S+@\S+\.\S+$/.test(e) ? null : 'Email không hợp lệ.');

/** employees.employee_code = 'NV' + số thứ tự, tối thiểu 5 chữ số (NV00001); từ 100000 thì giữ nguyên số. */
export const employeeCode = (n: number | bigint) => `NV${n < 100000 ? String(n).padStart(5, '0') : String(n)}`;

/**
 * Sinh employee_types.code từ tên: bỏ dấu, chữ thường, ký tự khác thành "_", đúng CHECK ^[a-z][a-z0-9_]{1,31}$ (không bắt đầu bằng chữ thì
 * thêm tiền tố loai_); trùng mã đã có thì thêm _2, _3...
 */
export function typeCodeFromName(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!/^[a-z]/.test(base)) base = `loai_${base}`.replace(/_+$/, '');
  base = base.slice(0, 32);
  let code = base;
  for (let n = 2; used.has(code); n++) code = `${base.slice(0, 32 - String(n).length - 1)}_${n}`;
  return code;
}

export const sameSet = <T>(a: Iterable<T>, b: Iterable<T>) => {
  const x = new Set(a);
  const y = new Set(b);
  return x.size === y.size && [...x].every((v) => y.has(v));
};

/** Phần tử có ở `a` mà không có ở `b`. */
export const minus = <T>(a: Iterable<T>, b: Iterable<T>) => {
  const y = new Set(b);
  return [...new Set(a)].filter((v) => !y.has(v));
};
