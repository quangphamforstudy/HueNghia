const SHOWN = 3;

/** Tối đa 3 tên, còn nữa thì thêm "…": "a, b, c, …". */
export const shortList = (names: string[]) => `${names.slice(0, SHOWN).join(', ')}${names.length > SHOWN ? ', …' : ''}`;

/** "Không thể xóa <đối tượng>: <ai đang dùng> (a, b, c, …)." — dùng chung cho các quy tắc chặn xoá và dữ liệu giả. */
export function inUseMessage(subject: string, usedBy: string, names: string[]): string {
  return `Không thể xóa ${subject}: ${usedBy} (${shortList(names)}).`;
}
