import { afterEach, describe, expect, it } from 'vitest';
import { ApiError, describeError } from './apiError';
import { BULK_MAX, bulkCall, settleBulk } from './bulk';
import { setRequestInterceptor } from './httpClient';

afterEach(() => setRequestInterceptor(null));

describe('settleBulk (A3)', () => {
  it('kết quả đúng thứ tự items, lỗi từng mục mang câu của backend', async () => {
    setRequestInterceptor((_path, _method, body) => ({
      results: (body as { ids: number[] }).ids.map((id) => (id === 2 ? { id, ok: false, error: { code: 'IN_USE', message: 'Đang dùng.' } } : { id, ok: true })),
    }));
    const items = [{ id: 3 }, { id: 2 }, { id: 1 }];
    const r = await settleBulk(
      items,
      (x) => x.id,
      (c) => bulkCall('/admin/x/delete-many', { ids: c.map((x) => x.id) }),
    );
    expect(r.map((x) => [x.item.id, x.error && describeError(x.error)])).toEqual([
      [3, null],
      [2, 'Đang dùng.'],
      [1, null],
    ]);
  });

  it('chia lô BULK_MAX; cả lô lỗi → mọi mục của lô mang lỗi đó; thiếu mục trong results → báo riêng', async () => {
    const calls: number[] = [];
    const items = Array.from({ length: BULK_MAX + 2 }, (_, i) => ({ id: i + 1 }));
    const r = await settleBulk(
      items,
      (x) => x.id,
      async (c) => {
        calls.push(c.length);
        if (calls.length === 1) throw new ApiError(403, 'FORBIDDEN', 'x', 'Không có quyền.');
        return new Map([[String(c[0].id), null]]);
      },
    );
    expect(calls).toEqual([BULK_MAX, 2]);
    expect(describeError(r[0].error)).toBe('Không có quyền.');
    expect(r[BULK_MAX].error).toBeNull();
    expect(describeError(r[BULK_MAX + 1].error)).toMatch(/không trả kết quả/);
  });
});
