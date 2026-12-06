import type { ReactNode } from 'react';
import type { QueryState } from '@/shared/api';
import s from './BookingPage.module.css';

/** Khung hiện trạng thái của một truy vấn: đang tải / lỗi (kèm Thử lại) / rỗng / dữ liệu — dùng chung cho các bước. */
export function QueryBlock<T>({
  state,
  children,
  empty,
  emptyText,
}: {
  state: QueryState<T> & { reload: () => void };
  children: (data: T) => ReactNode;
  empty?: (data: T) => boolean;
  emptyText?: string | ((data: T) => string);
}) {
  if (state.status === 'loading')
    return (
      <div className={s.state} role="status">
        <span className={s.spinner} aria-hidden="true" />
        Đang tải…
      </div>
    );
  if (state.status === 'error')
    return (
      <div className={s.stateError} role="alert">
        <span>{state.message}</span>
        <button type="button" className={s.linkBtn} onClick={state.reload}>
          Thử lại
        </button>
      </div>
    );
  if (empty?.(state.data)) return <div className={s.state}>{(typeof emptyText === 'function' ? emptyText(state.data) : emptyText) ?? 'Không có dữ liệu.'}</div>;
  return <>{children(state.data)}</>;
}
