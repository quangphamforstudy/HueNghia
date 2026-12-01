/**
 * Chỉ chấp nhận đường dẫn NỘI BỘ (bắt đầu bằng "/" nhưng không phải "//" hay "/\") để chặn
 * open-redirect qua query `?returnTo=https://trang-gia-mao`. Không hợp lệ → trả về fallback.
 */
export function safeReturnPath(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return fallback;
  return value;
}
