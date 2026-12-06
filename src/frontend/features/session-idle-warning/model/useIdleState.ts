import { useEffect, useState } from 'react';
import { getLastApiActivityAt, subscribeApiActivity } from '@/shared/api';
import { SESSION_IDLE_MINUTES } from '@/shared/config';
import { idleState } from './idle';
import type { IdleState } from './idle';

/**
 * Đồng hồ "hết phiên do không thao tác" của phiên đang đăng nhập. `enabled` = false → null, không chạy bộ đếm.
 * Chạy mỗi giây; ngoài khoảng báo thì giữ null (không render lại), trong khoảng báo thì cập nhật từng giây.
 * Có thao tác mới (kể cả ở tab khác) thì tính lại ngay.
 */
export function useIdleState(enabled: boolean): IdleState | null {
  const [state, setState] = useState<IdleState | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const tick = () => {
      const s = idleState(Date.now(), getLastApiActivityAt(), SESSION_IDLE_MINUTES);
      setState((prev) => (s.warn ? s : prev === null ? prev : null));
    };
    tick();
    const timer = setInterval(tick, 1000);
    const off = subscribeApiActivity(tick);
    return () => {
      clearInterval(timer);
      off();
    };
  }, [enabled]);
  return enabled ? state : null; // tắt (đăng xuất) thì ẩn ngay, không chờ bộ đếm dọn
}
