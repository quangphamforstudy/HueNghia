import { usePersistedPaging } from './sessionState';

/**
 * Phân trang do BACKEND làm: trả page / pageSize để gửi limit / offset; đổi `resetKey` (bộ lọc) thì về trang 1. Tải lại trang (F5) giữ trang + cỡ trang
 * khi bộ lọc giống lúc lưu.
 */
export function useServerPaged(resetKey: string, initialPageSize = 50) {
  const [state, setState] = usePersistedPaging(initialPageSize, resetKey);
  const pageSize = state.size;
  const page = state.key === resetKey ? state.page : 1;
  return {
    page,
    pageSize,
    setPage: (p: number) => setState({ page: p, size: pageSize, key: resetKey }),
    setPageSize: (n: number) => setState({ page: 1, size: n, key: resetKey }),
  };
}
