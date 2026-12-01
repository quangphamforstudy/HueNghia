import { ApiError } from './api-error';

// ponytail: bộ nhớ trong tiến trình — chạy 2 bản api (api1/api2) thì giới hạn nhân đôi; chuyển sang Redis khi cần chặt hơn.
const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60_000;
const fails = new Map<string, { n: number; until: number }>();

/** Ném 429 nếu `key` đã sai quá nhiều lần trong cửa sổ 15 phút. */
export function assertNotLimited(key: string) {
  const f = fails.get(key);
  if (f && f.until > Date.now() && f.n >= MAX_FAILS) {
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Bạn thử quá nhiều lần, vui lòng thử lại sau 15 phút.');
  }
}

// Ghi nhận một lần thất bại cho `key` (đăng nhập sai, đổi mật khẩu sai) để tính giới hạn thử lại.
export function recordFailure(key: string) {
  const now = Date.now();
  const f = fails.get(key);
  fails.set(key, f && f.until > now ? { n: f.n + 1, until: f.until } : { n: 1, until: now + WINDOW_MS });
  if (fails.size > 10_000) for (const [k, v] of fails) if (v.until <= now) fails.delete(k);
}

export const clearFailures = (key: string) => void fails.delete(key);

/** Xóa mọi bộ đếm thử sai của một tên đăng nhập (mọi IP) — gọi khi admin mở khóa nhập sai. */
export function clearFailuresFor(username: string) {
  const suffix = `|${username.toLowerCase()}`;
  for (const k of fails.keys()) if (k.startsWith('login|') && k.endsWith(suffix)) fails.delete(k);
}
