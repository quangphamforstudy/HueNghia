import { describe, expect, it } from 'vitest';
import { ApiError } from '@/shared/api';
import { bulkAdapter } from './mockBulk';

describe('bulkAdapter (dev mock)', () => {
  it('tách delete-many / cancel-many / status-many / price-frames thành request đơn, gom results', async () => {
    const seen: string[] = [];
    const adapter = bulkAdapter((path, method, body) => {
      seen.push(`${method} ${path} ${JSON.stringify(body ?? null)}`);
      if (path.endsWith('/2') || path.includes('/2/')) throw new ApiError(409, 'IN_USE', 'Đang dùng.');
      return null;
    });
    expect(await adapter('/admin/routes/delete-many', 'POST', { ids: [1, 2] })).toEqual({
      results: [
        { id: 1, ok: true },
        { id: 2, ok: false, error: { code: 'IN_USE', message: 'Đang dùng.' } },
      ],
    });
    await adapter('/admin/trips/cancel-many', 'POST', { ids: [5], cancel_reason_id: 7, cancel_note: null });
    await adapter('/admin/users/status-many', 'POST', { ids: ['u1'], is_active: false, reason: 'x' });
    await adapter('/admin/price-frames/delete-many', 'POST', { items: [{ route_id: 4, frame_id: 'f 1' }] });
    expect(seen).toEqual([
      'DELETE /admin/routes/1 null',
      'DELETE /admin/routes/2 null',
      'POST /admin/trips/5/cancel {"cancel_reason_id":7,"cancel_note":null}',
      'PATCH /admin/users/u1/status {"is_active":false,"reason":"x"}',
      'DELETE /admin/price-frames/4/f%201 null',
    ]);
    expect(adapter('/admin/routes', 'POST', {})).toBeUndefined();
  });
});
