// Quy tắc nghiệp vụ THUẦN (không phụ thuộc Nest/Prisma) — các điểm 1–4 "chưa chốt" trong hợp đồng
// đang theo đề xuất; đổi ở đây là đủ.

/** Trả thông báo lỗi, hoặc null nếu hợp lệ. */
export function passwordError(p: string): string | null {
  if (p.length < 8 || p.length > 128) return 'Mật khẩu phải dài từ 8 đến 128 ký tự.';
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'Mật khẩu phải có cả chữ và số.';
  return null;
}

// Kiểm định dạng tên đăng nhập; trả thông báo lỗi hoặc null.
export function usernameError(u: string): string | null {
  return /^[A-Za-z0-9._-]{3,50}$/.test(u) ? null : 'Tên đăng nhập gồm 3–50 ký tự: chữ, số, dấu chấm, gạch dưới hoặc gạch ngang.';
}

/** Chỉ số, dấu cách, dấu + đầu; tối đa 15 chữ số. */
export function phoneError(p: string): string | null {
  const digits = p.replace(/\D/g, '').length;
  return /^\+?[0-9 ]+$/.test(p) && digits >= 8 && digits <= 15 ? null : 'Số điện thoại không hợp lệ.';
}

/** 'YYYY-MM-DD' → Date (UTC, nửa đêm); null nếu sai định dạng/ngày không tồn tại. */
export function parseDate(s: string): Date | null {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s) ? d : null;
}

export const fmtDate = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Chuỗi trống → null. */
export const blankToNull = (s: string | null | undefined): string | null => (s?.trim() ? s.trim() : null);

// Tự kiểm tra nhanh các hàm kiểm tra dữ liệu (chạy bằng tay).
export function selfCheck() {
  const ok = (c: boolean, m: string) => { if (!c) throw new Error(`rules self-check: ${m}`); };
  ok(passwordError('abc12345') === null, 'password ok');
  ok(passwordError('abcdefgh') !== null && passwordError('a1') !== null, 'password weak');
  ok(usernameError('lan.td') === null && usernameError('a b') !== null, 'username');
  ok(phoneError('0912 345 678') === null && phoneError('12ab') !== null && phoneError('1234567890123456') !== null, 'phone');
  ok(parseDate('2026-10-16') !== null && parseDate('2026-02-30') === null && parseDate('16/10/2026') === null, 'date');
  ok(blankToNull('  ') === null && blankToNull(' x ') === 'x', 'blank');
}

/** Tiền tố mã vai trò = chữ cái đầu mỗi từ của tên, bỏ dấu, tối đa 5 ký tự ("Nhân viên phòng vé" → NVPV). Không có chữ cái → VT. */
export function rolePrefix(name: string): string {
  const words = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').split(/[^A-Za-z]+/).filter(Boolean);
  return words.map((w) => w[0].toUpperCase()).join('').slice(0, 5) || 'VT';
}

// Tự kiểm tra nhanh rolePrefix (chạy bằng tay).
export function rolePrefixSelfCheck() {
  const eq = (a: string, b: string) => { if (a !== b) throw new Error(`rolePrefix: ${a} !== ${b}`); };
  eq(rolePrefix('Ticket Staff'), 'TS');
  eq(rolePrefix('Nhân viên phòng vé'), 'NVPV');
  eq(rolePrefix('Đội trưởng'), 'DT');
  eq(rolePrefix('Vai trò test 068258'), 'VTT');
  eq(rolePrefix('một hai ba bốn năm sáu bảy'), 'MHBBN');
  eq(rolePrefix('123'), 'VT');
}
