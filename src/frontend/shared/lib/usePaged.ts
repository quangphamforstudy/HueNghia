import { usePersistedPaging } from './sessionState';

/** Số dòng mỗi trang mặc định và các lựa chọn — cùng thanh phân trang TableFooter ở mọi trang. */
export const DEFAULT_PAGE_SIZE = 15;

/** Cắt một trang: trang vượt quá (vd vừa xoá hết dòng của trang cuối) thì lùi về trang cuối còn dữ liệu. */
export function paginate<T>(items: readonly T[], page: number, pageSize: number) {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const cur = Math.min(Math.max(1, page), pages);
  const start = (cur - 1) * pageSize;
  return { page: cur, pages, start, pageItems: items.slice(start, start + pageSize) };
}

/**
 * Phân trang phía frontend cho danh sách đã lọc. `resetKey` đổi (bộ lọc / tìm kiếm đổi) → về trang 1; dữ liệu tải lại thì giữ trang
 * hiện tại. `start` để cột STT đánh số liên tục qua các trang. Dùng với TableFooter (shared/ui).
 */
export function usePaged<T>(items: readonly T[], resetKey: string, initialPageSize = DEFAULT_PAGE_SIZE) {
  // Tải lại trang (F5) giữ trang + cỡ trang; chỉ khôi phục trang khi bộ lọc (resetKey) giống lúc lưu — khác thì về trang 1 như thường.
  const [state, setState] = usePersistedPaging(initialPageSize, resetKey);
  const pageSize = state.size;
  const requested = state.key === resetKey ? state.page : 1;
  const view = paginate(items, requested, pageSize);
  return {
    ...view,
    pageSize,
    total: items.length,
    setPage: (page: number) => setState({ page, size: pageSize, key: resetKey }),
    setPageSize: (size: number) => setState({ page: 1, size, key: resetKey }),
  };
}
