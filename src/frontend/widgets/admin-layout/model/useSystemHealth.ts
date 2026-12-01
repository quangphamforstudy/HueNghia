import { useEffect, useState } from 'react';
import { isAbortError, isApiError, request } from '@/shared/api';

/** Chu kỳ hỏi lại tình trạng hệ thống (ms). */
const POLL_MS = 60_000;

/** ok = máy chủ + CSDL bình thường; degraded = máy chủ chạy nhưng CSDL hỏng (503); down = không gọi được máy chủ; null = chưa biết. */
export type SystemHealth = 'ok' | 'degraded' | 'down' | null;

/**
 * Nhãn trạng thái hệ thống trên thanh trên (C5): GET /api/health (không cần đăng nhập) → 200 { status: 'ok' } hoặc 503 { status: 'degraded', db: 'down' }.
 * Hỏi lúc mở trang và mỗi POLL_MS khi tab đang hiện; quay lại tab thì hỏi ngay.
 */
export function useSystemHealth(): SystemHealth {
  const [health, setHealth] = useState<SystemHealth>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => {
      if (document.hidden) return;
      request('/health', { signal: controller.signal })
        .then((r) => setHealth((r as { status?: unknown } | null)?.status === 'ok' ? 'ok' : 'degraded'))
        .catch((e: unknown) => {
          if (isAbortError(e)) return;
          // 503 = máy chủ trả lời nhưng CSDL hỏng; không có phản hồi (status 0) hoặc lỗi khác = mất kết nối máy chủ.
          setHealth(isApiError(e) && e.status === 503 ? 'degraded' : 'down');
        });
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, []);

  return health;
}
