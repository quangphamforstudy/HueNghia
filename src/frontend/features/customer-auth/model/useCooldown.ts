import { useState } from 'react';
import { useNow } from '@/shared/lib';

/** Đếm ngược "gửi lại sau N giây" cho nút gửi lại OTP: `start(sec)` đặt mốc, `left` là số giây còn lại (0 = gửi lại được). */
export function useCooldown() {
  const [until, setUntil] = useState(0);
  const now = useNow(1000);
  return {
    left: Math.max(0, Math.ceil((until - now) / 1000)),
    start: (sec: number) => setUntil(Date.now() + sec * 1000),
  };
}
