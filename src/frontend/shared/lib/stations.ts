/** Thông báo chung khi Trạm đi trùng Trạm đến — mọi form đặt / bán / đặt lại / rước liền dùng cùng một câu. */
export const SAME_STATION_MESSAGE = 'Trạm đến phải khác trạm đi.';

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

/**
 * Trạm đi và trạm đến có trùng nhau không: trùng mã trạm, hoặc (khi chưa có mã) trùng tên. Ô trống không bao giờ tính là trùng.
 * Dùng cho kiểm form (chặn lưu), gợi ý dưới ô và để ẩn trạm đối diện khỏi danh sách chọn.
 */
export function isSameStation(from: { id?: number | null; name?: string | null }, to: { id?: number | null; name?: string | null }): boolean {
  if (from.id != null && to.id != null) return from.id === to.id;
  const a = norm(from.name);
  return a !== '' && a === norm(to.name);
}
