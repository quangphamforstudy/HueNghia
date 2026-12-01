/** Bộ lọc 3 trạng thái cho cột Có/Không: '' = tất cả, 'true' = có, 'false' = không. */
export type TriState = '' | 'true' | 'false';

/**
 * Các lựa chọn cho ô lọc TriState. Mặc định thứ tự: Tất cả, Có, Không; `falseFirst` đảo thành Tất cả, Không, Có
 * (dùng cho "Đã xóa": Chưa xóa đứng trước).
 */
export function triOptions(all: string, yes: string, no: string, opts: { falseFirst?: boolean } = {}): { value: TriState; label: string }[] {
  const yesOpt = { value: 'true' as const, label: yes };
  const noOpt = { value: 'false' as const, label: no };
  return [{ value: '' as const, label: all }, ...(opts.falseFirst ? [noOpt, yesOpt] : [yesOpt, noOpt])];
}

/** Giá trị boolean có khớp bộ lọc TriState không ('' = khớp tất cả). */
export const matchTri = (state: TriState, value: boolean): boolean => !state || String(value) === state;
