import { QueryClient } from '@tanstack/react-query';
import type { Query } from '@tanstack/react-query';

/**
 * QueryClient DUY NHẤT của app (TanStack Query). Mặc định giữ đúng hành vi cũ của useQuery:
 *  - không tự thử lại (lỗi hiện ngay kèm nút Thử lại), không tự tải lại khi quay lại tab / có mạng lại;
 *  - dữ liệu coi là mới trong 30 giây — quay lại màn đã xem hiện ngay, quá hạn thì tải lại ngầm;
 *  - dữ liệu không còn màn nào dùng được giữ 5 phút rồi dọn (gcTime mặc định).
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, staleTime: 30_000 },
  },
});

/** Truy vấn khai báo ở entity (defineQuery) — dùng với `useQuery(def)`. */
export interface QueryDef<T> {
  queryKey: readonly unknown[];
  queryFn: (ctx: { signal: AbortSignal }) => Promise<T>;
  /** Ghi đè staleTime mặc định (30 giây). 0 = mỗi lần mở đều tải lại (vẫn hiện ngay bản đã có trong lúc chờ). */
  staleTime?: number;
  /** Tiền tố đường dẫn của các request GHI chắc chắn KHÔNG đổi dữ liệu này (xem markQueriesStale). Bỏ trống = mọi lần ghi đều đánh dấu cũ. */
  keepOnWrite?: readonly string[];
  /**
   * Quay lại tab trình duyệt thì tải lại NẾU đã quá staleTime — để theo kịp thay đổi làm ở tab khác (tab khác không báo được cho bộ đệm
   * của tab này). Đặt theo từng màn: `useQuery({ ...networkQueries.routes(), refetchOnFocus: true })`.
   */
  refetchOnFocus?: boolean;
  /**
   * Tự tải lại ngầm mỗi N mili giây, CHỈ khi tab đang hiện (TanStack không chạy khi tab ẩn) — cho danh sách người khác có thể đổi mà không
   * có sự kiện realtime báo về (vd Zone 1 Đặt vé). Bỏ trống = không tự tải lại.
   */
  refetchInterval?: number;
}

/**
 * Khai báo truy vấn ở entity. `queryKey` bắt đầu bằng tên entity rồi tới tên truy vấn và MỌI biến dùng trong `queryFn` — thiếu biến thì
 * hai màn khác tham số dùng nhầm dữ liệu của nhau; ESLint (@tanstack/query/exhaustive-deps) bắt lỗi này vì đối số có dạng { queryKey, queryFn }.
 * Vd `defineQuery({ queryKey: ['ticket', 'seatMap', tripId], queryFn: ({ signal }) => getSeatMap(tripId, signal), staleTime: 0 })`.
 */
export function defineQuery<T>(def: QueryDef<T>): QueryDef<T> {
  return def;
}

/**
 * Nhóm API nghiệp vụ hằng ngày (bán vé, trung chuyển, kết phơi / kết ca, kế toán): ghi ở đây KHÔNG đổi danh mục do Admin khai báo
 * (trạm, tuyến, xe, nhân viên, khung giá...) — danh mục khai báo `keepOnWrite: OPERATION_WRITES` để không phải tải lại sau mỗi vé bán.
 */
export const OPERATION_WRITES = ['/booking/', '/transship/', '/closing/', '/accounting/'] as const;

/** Truy vấn có thể đổi sau một lần ghi tới `path`: mọi truy vấn trừ danh mục khai báo `keepOnWrite` khớp `path`. */
const affectedByWrite = (path: string) => (q: Query) => !(q.meta?.keepOnWrite as readonly string[] | undefined)?.some((prefix) => path.startsWith(prefix));

/**
 * Máy KHÁC (hoặc tab khác) vừa ghi dữ liệu nghiệp vụ (đặt / giữ / hủy ghế, tạo phơi, trung chuyển, kết phơi...): đánh dấu cũ VÀ tải lại ngay các
 * truy vấn đang có màn dùng, trừ danh mục Admin (keepOnWrite: OPERATION_WRITES) không đổi khi làm nghiệp vụ. Truy vấn không màn nào dùng chỉ bị đánh dấu cũ.
 */
export function refreshActiveQueries(): void {
  void queryClient.invalidateQueries({ refetchType: 'active', predicate: affectedByWrite(OPERATION_WRITES[0]) });
}

/**
 * Sau một request ghi (httpClient) tới `path`: dữ liệu có thể đã đổi → đánh dấu cũ (lần dùng tới tải lại, trong lúc chờ vẫn hiện bản cũ),
 * trừ truy vấn khai báo `keepOnWrite` khớp `path`. Lần tải đang chạy có thể đã đọc trước khi ghi xong → huỷ và tải lại từ đầu.
 */
export function markQueriesStale(path: string): void {
  const affected = affectedByWrite(path);
  const racing = queryClient.getQueryCache().findAll({ fetchStatus: 'fetching', predicate: affected });
  void queryClient.invalidateQueries({ refetchType: 'none', predicate: affected });
  if (!racing.length) return;
  // Huỷ hẳn (refetch không huỷ lần tải ĐẦU TIÊN mà dùng chung nó), rồi tải lại cho màn đang xem.
  const isRacing = (q: Query) => racing.includes(q);
  void queryClient.cancelQueries({ predicate: isRacing }).then(() => queryClient.refetchQueries({ predicate: isRacing, type: 'active' }));
}

/** Đổi người đăng nhập / đăng xuất: bỏ dữ liệu của phiên trước (danh sách lọc theo quyền / trạm); màn đang mở thì tải lại khi dùng tới. */
export function clearQueryCache(): void {
  queryClient.removeQueries({ predicate: (q) => q.getObserversCount() === 0 });
  void queryClient.invalidateQueries({ refetchType: 'none' });
}
