import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryObserver } from '@tanstack/react-query';
import { openServerEvents, SERVER_EVENTS_DEBOUNCE_MS } from './serverEvents';
import { isServerEventsHealthy, SSE_SILENT_MS } from './serverEventsHealth';
import { OPERATION_WRITES, queryClient, refreshActiveQueries } from './queryClient';

/** EventSource giả: test tự phát sự kiện. */
class FakeEventSource {
  static last: FakeEventSource | null = null;
  readonly handlers = new Map<string, Array<() => void>>();
  closed = false;
  constructor(
    readonly url: string,
    readonly init?: { withCredentials?: boolean },
  ) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: () => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
  }
  emit(type: string) {
    (this.handlers.get(type) ?? []).forEach((fn) => fn());
  }
  close() {
    this.closed = true;
  }
}

describe('openServerEvents (một luồng SSE cho cả app)', () => {
  let visibility: Array<() => void> = [];
  const doc = { visibilityState: 'visible', addEventListener: (_: string, fn: () => void) => visibility.push(fn), removeEventListener: (_: string, fn: () => void) => (visibility = visibility.filter((x) => x !== fn)) };
  beforeEach(() => {
    vi.useFakeTimers();
    visibility = [];
    doc.visibilityState = 'visible';
    FakeEventSource.last = null;
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('document', doc);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('mở /events kèm cookie; nhiều sự kiện change dồn dập gom thành MỘT lần tải lại', () => {
    const refresh = vi.fn();
    openServerEvents(refresh);
    const es = FakeEventSource.last!;
    expect(es.url).toBe('/api/events');
    expect(es.init?.withCredentials).toBe(true);
    es.emit('change');
    es.emit('change');
    es.emit('change');
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SERVER_EVENTS_DEBOUNCE_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('open lần đầu không tải lại; tự nối lại (open từ lần thứ hai) và tab hiện lại thì tải lại để bù phần đã lỡ', () => {
    const refresh = vi.fn();
    openServerEvents(refresh);
    const es = FakeEventSource.last!;
    es.emit('open');
    vi.advanceTimersByTime(1000);
    expect(refresh).not.toHaveBeenCalled();
    es.emit('open');
    vi.advanceTimersByTime(SERVER_EVENTS_DEBOUNCE_MS);
    expect(refresh).toHaveBeenCalledTimes(1);
    visibility.forEach((fn) => fn());
    vi.advanceTimersByTime(SERVER_EVENTS_DEBOUNCE_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
    doc.visibilityState = 'hidden';
    visibility.forEach((fn) => fn());
    vi.advanceTimersByTime(1000);
    expect(refresh).toHaveBeenCalledTimes(2); // tab ẩn: không tải
  });

  it('đóng: ngắt luồng, bỏ lượt tải đang chờ và bỏ nghe tab', () => {
    const refresh = vi.fn();
    const close = openServerEvents(refresh);
    const es = FakeEventSource.last!;
    es.emit('change');
    close();
    vi.advanceTimersByTime(1000);
    expect(es.closed).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    expect(visibility).toHaveLength(0);
  });

  it('sức khỏe luồng: khỏe khi nối / nhận ping, hỏng khi lỗi hoặc im lặng quá lâu, đóng thì hỏng', () => {
    const close = openServerEvents(vi.fn());
    const es = FakeEventSource.last!;
    expect(isServerEventsHealthy()).toBe(false);
    es.emit('open');
    expect(isServerEventsHealthy()).toBe(true);
    vi.advanceTimersByTime(SSE_SILENT_MS - 1000);
    es.emit('ping');
    vi.advanceTimersByTime(SSE_SILENT_MS - 1000);
    expect(isServerEventsHealthy()).toBe(true); // ping làm mới
    vi.advanceTimersByTime(10_000);
    expect(isServerEventsHealthy()).toBe(false); // im lặng quá SSE_SILENT_MS
    es.emit('change');
    expect(isServerEventsHealthy()).toBe(true);
    es.emit('error');
    expect(isServerEventsHealthy()).toBe(false);
    es.emit('ping');
    close();
    expect(isServerEventsHealthy()).toBe(false);
  });

  it('trình duyệt không có EventSource thì bỏ qua, không lỗi', () => {
    vi.stubGlobal('EventSource', undefined);
    expect(() => openServerEvents(vi.fn())()).not.toThrow();
  });
});

describe('refreshActiveQueries (máy khác vừa ghi)', () => {
  afterEach(() => queryClient.clear());
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('tải lại ngay truy vấn đang có màn dùng, trừ danh mục keepOnWrite; truy vấn không màn nào dùng chỉ bị đánh dấu cũ', async () => {
    const ops = vi.fn(async () => 'phơi');
    const catalog = vi.fn(async () => 'trạm');
    const idle = vi.fn(async () => 'cũ');
    const o1 = new QueryObserver(queryClient, { queryKey: ['ops'], queryFn: ops, staleTime: 60_000 });
    const o2 = new QueryObserver(queryClient, { queryKey: ['catalog'], queryFn: catalog, staleTime: 60_000, meta: { keepOnWrite: OPERATION_WRITES } });
    const u1 = o1.subscribe(() => undefined);
    const u2 = o2.subscribe(() => undefined);
    await queryClient.fetchQuery({ queryKey: ['idle'], queryFn: idle });
    await flush();
    expect([ops.mock.calls.length, catalog.mock.calls.length, idle.mock.calls.length]).toEqual([1, 1, 1]);

    refreshActiveQueries();
    await flush();
    expect(ops).toHaveBeenCalledTimes(2); // đang mở → tải lại ngay
    expect(catalog).toHaveBeenCalledTimes(1); // danh mục Admin: không đổi khi làm nghiệp vụ
    expect(idle).toHaveBeenCalledTimes(1); // không màn nào dùng → chưa tải
    expect(queryClient.getQueryState(['idle'])?.isInvalidated).toBe(true);
    u1();
    u2();
  });
});
