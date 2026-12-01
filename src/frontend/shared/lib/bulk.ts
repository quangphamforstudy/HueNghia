/** Số request ghi chạy cùng lúc khi một thao tác hàng loạt được phép chạy song song (đủ nhanh mà không dồn tải lên máy chủ). */
export const BULK_CONCURRENCY = 4;

/**
 * Chạy `run` cho từng mục, tối đa `concurrency` mục cùng lúc (mặc định 1 = lần lượt). Mục lỗi không dừng cả lô; kết quả theo ĐÚNG thứ tự `items`.
 * Chỉ cho chạy song song (`BULK_CONCURRENCY`) khi các mục độc lập: không đụng tới tiền / công nợ, không đánh lại thứ tự (sort_order) của danh sách.
 */
export async function settleEach<T>(items: readonly T[], run: (item: T) => Promise<unknown>, concurrency = 1): Promise<Array<{ item: T; error: unknown }>> {
  const results: Array<{ item: T; error: unknown }> = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        await run(items[i]);
        results[i] = { item: items[i], error: null };
      } catch (error) {
        results[i] = { item: items[i], error: error ?? new Error('Lỗi không rõ') };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
  return results;
}

/**
 * Tổng hợp kết quả một lô (từ settleEach hoặc endpoint hàng loạt settleBulk): số mục thành công và danh sách `tên (lý do)` của mục thất bại,
 * theo thứ tự đã chọn.
 */
export function summarizeBulk<T>(results: ReadonlyArray<{ item: T; error: unknown }>, label: (t: T) => string, why: (e: unknown) => string) {
  // Bỏ dấu chấm cuối lý do: câu tổng hợp còn nối tiếp ("A (lý do); B (lý do). Gợi ý...").
  const failed = results.filter((r) => r.error).map((r) => `${label(r.item)} (${why(r.error).replace(/\.\s*$/, '')})`);
  return { ok: results.length - failed.length, failed };
}

/**
 * Xoá (hoặc tắt) từng mục bằng API đơn — cho loại chưa có endpoint hàng loạt (phơi mẫu, tắt thay vì xoá). Mục bị từ chối không làm hỏng
 * cả lô. `concurrency` như settleEach (mặc định lần lượt).
 */
export async function deleteEach<T>(items: T[], label: (t: T) => string, remove: (t: T) => Promise<void>, why: (e: unknown) => string, concurrency = 1) {
  return summarizeBulk(await settleEach(items, remove, concurrency), label, why);
}
