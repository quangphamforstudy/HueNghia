import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryObserver } from '@tanstack/react-query';
import { clearQueryCache, markQueriesStale, OPERATION_WRITES, queryClient } from './queryClient';

/** Promise điều khiển được: test tự quyết lúc nào request "trả về". */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => queryClient.clear());

describe('mặc định của queryClient', () => {
  it('lỗi không tự thử lại; dữ liệu còn mới thì không tải lại', async () => {
    const fail = vi.fn().mockRejectedValue(new Error('mất mạng'));
    await queryClient.fetchQuery({ queryKey: ['fail'], queryFn: fail }).catch(() => undefined);
    expect(fail).toHaveBeenCalledTimes(1);

    const load = vi.fn(async () => 'x');
    await queryClient.fetchQuery({ queryKey: ['ok'], queryFn: load });
    await queryClient.fetchQuery({ queryKey: ['ok'], queryFn: load });
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('markQueriesStale (sau request ghi)', () => {
  it('đánh dấu cũ → lần dùng tới tải lại', async () => {
    const load = vi.fn(async () => 'x');
    await queryClient.fetchQuery({ queryKey: ['k'], queryFn: load });
    markQueriesStale('/admin/stations');
    await queryClient.fetchQuery({ queryKey: ['k'], queryFn: load });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keepOnWrite: ghi nghiệp vụ (bán vé...) giữ danh mục; ghi Admin vẫn đánh dấu cũ; không khai báo = luôn đánh dấu cũ', async () => {
    const meta = { keepOnWrite: OPERATION_WRITES };
    await queryClient.fetchQuery({ queryKey: ['catalog'], queryFn: async () => 'trạm', meta });
    await queryClient.fetchQuery({ queryKey: ['ops'], queryFn: async () => 'phơi' });
    markQueriesStale('/booking/tickets/sell');
    expect(queryClient.getQueryState(['catalog'])?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(['ops'])?.isInvalidated).toBe(true);
    markQueriesStale('/admin/stations/3');
    expect(queryClient.getQueryState(['catalog'])?.isInvalidated).toBe(true);
  });

  it('lần tải đang chạy của danh mục không bị huỷ bởi ghi nghiệp vụ', async () => {
    const pending = deferred<string>();
    const load = vi.fn().mockReturnValueOnce(pending.promise);
    const observer = new QueryObserver(queryClient, { queryKey: ['catalog-race'], queryFn: load, meta: { keepOnWrite: OPERATION_WRITES } });
    const unsubscribe = observer.subscribe(() => undefined);
    markQueriesStale('/transship/legs/1');
    pending.resolve('danh mục');
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(observer.getCurrentResult().data).toBe('danh mục');
    unsubscribe();
  });

  it('lần tải bắt đầu TRƯỚC khi ghi bị thay bằng lần tải mới; màn đang xem nhận dữ liệu sau khi ghi', async () => {
    const before = deferred<string>();
    const load = vi.fn().mockReturnValueOnce(before.promise).mockResolvedValueOnce('sau khi ghi');
    const observer = new QueryObserver(queryClient, { queryKey: ['race'], queryFn: load });
    const unsubscribe = observer.subscribe(() => undefined);
    markQueriesStale('/booking/tickets');
    before.resolve('trước khi ghi');
    await flush();
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(observer.getCurrentResult().data).toBe('sau khi ghi');
    unsubscribe();
  });
});

describe('clearQueryCache (đổi người đăng nhập)', () => {
  it('bỏ dữ liệu không còn màn nào dùng; màn đang mở thì bị đánh dấu cũ', async () => {
    await queryClient.fetchQuery({ queryKey: ['unused'], queryFn: async () => 'của người trước' });
    const observer = new QueryObserver(queryClient, { queryKey: ['used'], queryFn: async () => 'đang xem' });
    const unsubscribe = observer.subscribe(() => undefined);
    await flush();
    clearQueryCache();
    expect(queryClient.getQueryData(['unused'])).toBeUndefined();
    expect(queryClient.getQueryState(['used'])?.isInvalidated).toBe(true);
    unsubscribe();
  });
});
