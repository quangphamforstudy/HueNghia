/** Báo trước khi hết còn ngần này. */
export const WARN_BEFORE_MS = 5 * 60_000;
/**
 * Backend chỉ ghi lại lần thao tác tối đa 1 lần / phút nên phiên có thể hết sớm tới ~1 phút so với mốc ta tính; trừ sẵn để đồng hồ không lạc quan.
 */
export const SAFETY_MS = 60_000;

export interface IdleState {
  /** ms còn lại tới lúc phiên có thể hết (≤ 0: có thể đã hết). */
  remainingMs: number;
  /** Đã vào khoảng cần báo. */
  warn: boolean;
}

/** Còn bao lâu tới lúc hết phiên do không thao tác, tính từ lần thao tác cuối (`lastActivityAt`). Hàm thuần để kiểm thử. */
export function idleState(now: number, lastActivityAt: number, idleMinutes: number): IdleState {
  const remainingMs = lastActivityAt + idleMinutes * 60_000 - SAFETY_MS - now;
  return { remainingMs, warn: remainingMs <= WARN_BEFORE_MS };
}

/** 4:05 / 0:09; ≤ 0 → 0:00. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
