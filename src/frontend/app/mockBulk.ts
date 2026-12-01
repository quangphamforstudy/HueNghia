import type { RequestInterceptor } from '@/shared/api';

/**
 * Dev mock (VITE_DEV_MOCK_DATA): endpoint hàng loạt (A3) chưa có trong các kho giả → tách thành từng request đơn và chạy qua chính các kho đó,
 * gom lại đúng dạng backend `{ results: [{ id, ok, error?: { code, message } }] }` (lần lượt, mục lỗi không dừng cả lô).
 */
export function bulkAdapter(single: RequestInterceptor): RequestInterceptor {
  return (path, method, body) => {
    if (method !== 'POST') return undefined;
    const b = (body ?? {}) as Record<string, unknown>;
    const ids = Array.isArray(b.ids) ? (b.ids as Array<string | number>) : [];

    const del = /^(\/admin\/(?:vehicles|vehicle-types|seat-layouts|stations|stop-stations|routes|recruitment-posts))\/delete-many$/.exec(path);
    if (del) return run(ids, (id) => single(`${del[1]}/${id}`, 'DELETE', undefined));
    if (path === '/admin/price-frames/delete-many') {
      const items = Array.isArray(b.items) ? (b.items as Array<{ route_id: number; frame_id: string }>) : [];
      return run(
        items.map((x) => `${x.route_id}/${x.frame_id}`),
        (k) => {
          const [r, f] = k.split('/');
          return single(`/admin/price-frames/${r}/${encodeURIComponent(f)}`, 'DELETE', undefined);
        },
      );
    }
    if (path === '/admin/trips/cancel-many') {
      const one = { cancel_reason_id: b.cancel_reason_id, cancel_note: b.cancel_note };
      return run(ids, (id) => single(`/admin/trips/${id}/cancel`, 'POST', one));
    }
    if (path === '/admin/users/status-many') {
      const one = { is_active: b.is_active, ...(b.reason === undefined ? {} : { reason: b.reason }) };
      return run(ids, (id) => single(`/admin/users/${encodeURIComponent(String(id))}/status`, 'PATCH', one));
    }
    return undefined;
  };
}

async function run<T extends string | number>(ids: T[], call: (id: T) => unknown) {
  const results: Array<{ id: T; ok: boolean; error?: { code: string; message: string } }> = [];
  for (const id of new Set(ids)) {
    try {
      await call(id);
      results.push({ id, ok: true });
    } catch (e) {
      const err = e as { code?: unknown; message?: unknown };
      results.push({ id, ok: false, error: { code: typeof err?.code === 'string' ? err.code : 'ERROR', message: String(err?.message ?? 'Lỗi') } });
    }
  }
  return { results };
}
