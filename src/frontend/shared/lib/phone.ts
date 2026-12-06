/** SĐT chuẩn hoá 0xxxxxxxxx (luôn lưu / so khớp dạng này): bỏ ký tự lạ, +84 / 84 → 0. Dùng chung cho đặt vé, tra cứu và tài khoản khách. */
export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const only = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('+84')) return `0${only.slice(2)}`;
  return only.startsWith('84') && only.length >= 11 ? `0${only.slice(2)}` : only;
}

export const isValidPhone = (raw: string): boolean => /^0\d{8,10}$/.test(normalizePhone(raw));

/** Câu báo lỗi chuẩn khi SĐT sai định dạng. */
export const PHONE_FORMAT_MESSAGE = 'Số điện thoại gồm 9–11 chữ số, bắt đầu bằng 0.';
