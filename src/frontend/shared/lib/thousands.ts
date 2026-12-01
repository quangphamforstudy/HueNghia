/**
 * Tiền nhập theo NGHÌN đồng (ô có đuôi ".000đ" cố định): người dùng gõ "280" = 280.000đ. Giá trị lưu / gửi API vẫn là ĐỒNG —
 * hai hàm dưới chuyển qua lại giữa chuỗi đồng (của form, vd "280000") và chữ hiển thị trong ô (vd "280").
 */

/**
 * Đồng → chữ trong ô: "280000" → "280", "1250000" → "1.250". Số không chẵn nghìn (bản ghi cũ) giữ phần lẻ sau dấu phẩy để KHÔNG
 * làm tròn ngầm: "1523450" → "1.523,45". Rỗng / không phải số → "".
 */
export function dongToThousandText(dong: string | number): string {
  const text = String(dong).trim();
  const neg = text.startsWith('-');
  const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  if (!digits) return neg ? '-' : '';
  const whole = digits.length > 3 ? digits.slice(0, -3) : '0';
  const rest = digits.slice(-3).padStart(3, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${Number(whole).toLocaleString('vi-VN')}${rest ? `,${rest}` : ''}`;
}

/**
 * Chữ người dùng vừa gõ → đồng: "280" → "280000", "1.250" → "1250000", "-50" → "-50000" (nếu cho số âm). Gõ vào ô đang có phần lẻ
 * (",45") thì bỏ phần lẻ: chỉ nhập được số chẵn nghìn. Ô trống → ""; chỉ có dấu "-" → "-" (đang gõ số âm).
 */
export function thousandTextToDong(text: string, allowNegative = false): string {
  const neg = allowNegative && text.trim().startsWith('-');
  const digits = text
    .split(',')[0]
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '');
  if (!digits) return neg ? '-' : '';
  return digits === '0' ? '0' : `${neg ? '-' : ''}${digits}000`;
}
