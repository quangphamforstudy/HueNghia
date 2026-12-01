import { useCallback, useMemo, useRef, useState } from 'react';
import { useQuery as useTanstackQuery } from '@tanstack/react-query';
import { describeError } from './apiError';
import { queryClient } from './queryClient';
import type { QueryDef } from './queryClient';

export type QueryState<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'success'; data: T };
/** `fetching`: đang tải (kể cả tải lại ngầm khi đang hiện dữ liệu cũ) — quyết định tự động dựa trên dữ liệu thì chờ hết `fetching`. */
type QueryResult<T> = QueryState<T> & { reload: () => void; fetching: boolean };

/**
 * Tải dữ liệu của một truy vấn khai báo ở entity (`useQuery(ticketQueries.seatMap(tripId))`, xem defineQuery) — chạy trên TanStack Query
 * (queryClient.ts): mọi màn / modal cùng khoá dùng chung dữ liệu và chung một request; quay lại màn đã xem hiện ngay bản cũ rồi tải lại ngầm
 * (nếu quá staleTime). `reload()` để tải lại sau khi thao tác thành công; trong lúc tải lại vẫn hiện dữ liệu cũ.
 */
export function useQuery<T>(def: QueryDef<T>): QueryResult<T> {
  // queryFn của lần render gần nhất được TanStack dùng khi tải; khoá đã chứa mọi biến của nó nên cùng khoá thì cùng kết quả.
  const { queryFn } = def;
  const q = useTanstackQuery(
    {
      queryKey: def.queryKey,
      // Bọc trong { value }: TanStack không nhận dữ liệu `undefined`, còn hàm tải của app được phép trả về bất kỳ giá trị nào.
      queryFn: async ({ signal }) => ({ value: await queryFn({ signal }) }),
      meta: { keepOnWrite: def.keepOnWrite },
      ...(def.staleTime != null ? { staleTime: def.staleTime } : {}),
      ...(def.refetchOnFocus ? { refetchOnWindowFocus: true } : {}),
      ...(def.refetchInterval ? { refetchInterval: def.refetchInterval } : {}),
    },
    queryClient,
  );
  const { refetch, data, status, error, isFetching } = q;
  const reload = useCallback(() => void refetch(), [refetch]);

  // Cùng một đối tượng cho tới khi dữ liệu / trạng thái thật sự đổi: nơi gọi đặt kết quả vào deps của useMemo / useEffect được
  // (đối tượng mới mỗi lần render làm mọi useMemo phụ thuộc vào nó tính lại ở MỌI lần render).
  return useMemo(() => {
    let state: QueryState<T>;
    // Đã có dữ liệu thì giữ (kể cả khi lần tải ngầm lỗi); lỗi mà đang thử lại → "đang tải".
    if (data) state = { status: 'success', data: data.value };
    else if (status === 'error' && !isFetching) state = { status: 'error', message: describeError(error) };
    else state = { status: 'loading' };
    return { ...state, reload, fetching: isFetching };
  }, [data, status, error, isFetching, reload]);
}

/** Mọi truy vấn đều đã tải xong thành công (không còn đang tải, không lỗi). */
export const allLoaded = (...queries: QueryState<unknown>[]) => queries.every((q) => q.status === 'success');

/** Dữ liệu nếu đã tải xong, ngược lại `fallback` — tiện cho danh sách phụ (ô chọn trong modal). */
export function dataOr<T>(q: QueryState<T>, fallback: T): T {
  return q.status === 'success' ? q.data : fallback;
}

/**
 * Chạy 1 thao tác ghi (thêm/sửa/khoá...). Chỉ báo thành công khi API trả về thành công; lỗi được giữ
 * lại thành câu thông báo để hiển thị. `run` trả về true/false.
 */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    setPending(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setError(describeError(err));
      return false;
    } finally {
      setPending(false);
    }
  }, []);

  return { pending, error, setError, run };
}

/**
 * Thao tác nhanh chạy LẦN LƯỢT (vd ▲▼ đổi thứ tự): đang chạy thì bỏ qua lần bấm tiếp — tránh nhiều request đổi thứ tự cùng lúc
 * đè nhau. Kiểm bằng ref nên chặn được cả bấm đúp trước khi giao diện kịp vẽ lại; `busy` để khoá nút.
 */
export function useExclusiveAction() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, run };
}
