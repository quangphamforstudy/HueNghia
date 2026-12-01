/** 1234567 → "1.234.567đ" (như fmtMoney của source cũ). */
export function formatMoney(n: number): string {
  return `${(Number(n) || 0).toLocaleString('vi-VN')}đ`;
}

/** Thời điểm → "dd/MM/yyyy HH:mm" (như fmtStamp của source cũ). Rỗng/lỗi → "—". */
export function formatDateTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Ngày "YYYY-MM-DD" (cột date) → "dd/MM/yyyy"; rỗng → "—". Không qua Date để tránh lệch múi giờ. */
export function formatDate(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—';
}

/**
 * Tên phơi / phơi mẫu KHÔNG kèm giờ chạy ở cuối: "A - B (18:00)" → "A - B". Giờ đã hiện riêng trên thẻ phơi; tên cũ (sinh trước khi
 * bỏ giờ) vẫn còn đuôi này trong dữ liệu nên cắt khi đọc từ API.
 */
export function stripTimeSuffix(name: string): string {
  return name.replace(/\s*\(\d{1,2}:\d{2}\)\s*$/, '');
}

/** Ngày theo giờ địa phương dạng YYYY-MM-DD — để so với giá trị <input type="date">. */
export function toLocalDateStr(value: string | number | Date): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
