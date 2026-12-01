import { describe, expect, it } from 'vitest';
import { deleteEach, settleEach } from './bulk';

/** Hàm chạy giả: ghi lại số mục đang chạy cùng lúc nhiều nhất, mỗi mục chờ một nhịp rồi xong (`fail` → ném lỗi). */
function tracker(fail: (x: number) => boolean = () => false) {
  let running = 0;
  const stats = { max: 0, started: [] as number[] };
  const run = async (x: number) => {
    stats.started.push(x);
    stats.max = Math.max(stats.max, ++running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    if (fail(x)) throw new Error(`lỗi ${x}`);
  };
  return { run, stats };
}

describe('settleEach', () => {
  it('mặc định chạy LẦN LƯỢT (an toàn cho thao tác đụng tới tiền / thứ tự)', async () => {
    const { run, stats } = tracker();
    await settleEach([1, 2, 3], run);
    expect(stats.max).toBe(1);
  });

  it('song song không quá `concurrency`; mục lỗi không dừng cả lô; kết quả đúng thứ tự đã chọn', async () => {
    const { run, stats } = tracker((x) => x % 3 === 0);
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const results = await settleEach(items, run, 4);
    expect(stats.max).toBe(4);
    expect(stats.started.sort((a, b) => a - b)).toEqual(items);
    expect(results.map((r) => r.item)).toEqual(items);
    expect(results.filter((r) => r.error).map((r) => r.item)).toEqual([3, 6, 9]);
  });

  it('lô rỗng / ít mục hơn concurrency vẫn chạy đúng', async () => {
    expect(await settleEach([], async () => undefined, 4)).toEqual([]);
    const { run, stats } = tracker();
    await settleEach([1, 2], run, 4);
    expect(stats.max).toBe(2);
  });
});

describe('deleteEach', () => {
  it('đếm mục xoá được, ghi `tên (lý do)` cho mục lỗi và bỏ dấu chấm cuối lý do', async () => {
    const r = await deleteEach(
      ['A', 'B', 'C'],
      (x) => x,
      async (x) => {
        if (x !== 'A') throw new Error(x);
      },
      (e) => (e instanceof Error && e.message === 'B' ? 'Đang được dùng.' : 'Máy chủ lỗi'),
    );
    expect(r).toEqual({ ok: 1, failed: ['B (Đang được dùng)', 'C (Máy chủ lỗi)'] });
  });
});
