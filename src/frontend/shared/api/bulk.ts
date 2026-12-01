import { UserFacingError } from './apiError';
import { asRow, optRows } from './dto';
import { request } from './httpClient';

/**
 * Endpoint hàng loạt của backend (A3): POST …/delete-many, …/cancel-many, …/status-many → 200 `{ results: [{ id, ok, error?: { code, message } }] }`,
 * chạy LẦN LƯỢT ở backend, HTTP 200 kể cả khi có mục lỗi. Tối đa 200 mục một lần.
 */
export const BULK_MAX = 200;

/** Kết quả từng mục theo `String(id)`: null = thành công, lỗi = câu backend báo cho mục đó. */
export type BulkResults = ReadonlyMap<string, Error | null>;

/** Gửi một lô và đọc `results`. */
export async function bulkCall(path: string, body: object): Promise<BulkResults> {
  const rows = optRows(asRow(await request(path, { method: 'POST', body })), 'results');
  return new Map(
    rows.map((r) => {
      const err = r.error as { message?: unknown } | null | undefined;
      const message = typeof err?.message === 'string' && err.message ? err.message : 'Máy chủ từ chối mục này.';
      return [String(r.id), r.ok === true ? null : new UserFacingError(message)] as const;
    }),
  );
}

/**
 * Chạy một thao tác hàng loạt cho `items` (chia lô BULK_MAX) và trả kết quả ĐÚNG thứ tự `items`, cùng dạng `settleEach` để chỗ gọi đọc như cũ.
 * `key` = id mà backend trả lại trong `results[].id`. Cả lô lỗi (mất mạng, 403…) → mọi mục của lô mang lỗi đó; backend không trả mục nào → báo riêng.
 */
export async function settleBulk<T>(
  items: readonly T[],
  key: (item: T) => string | number,
  run: (chunk: T[]) => Promise<BulkResults>,
): Promise<Array<{ item: T; error: unknown }>> {
  const out: Array<{ item: T; error: unknown }> = [];
  for (let i = 0; i < items.length; i += BULK_MAX) {
    const chunk = items.slice(i, i + BULK_MAX);
    let results: BulkResults | null = null;
    let failure: unknown = null;
    try {
      results = await run(chunk);
    } catch (e) {
      failure = e ?? new Error('Lỗi không rõ');
    }
    for (const item of chunk) {
      if (!results) out.push({ item, error: failure });
      else {
        const k = String(key(item));
        out.push({ item, error: results.has(k) ? results.get(k) : new UserFacingError('Máy chủ không trả kết quả cho mục này — hãy tải lại để kiểm tra.') });
      }
    }
  }
  return out;
}
