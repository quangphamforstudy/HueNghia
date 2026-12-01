import { useEffect, useId, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

/**
 * Giữ vị trí khi tải lại trang (F5): trạng thái xem (trang phân trang, bộ lọc, ngày / phơi / tab đang chọn) lưu vào `sessionStorage` — riêng từng tab
 * trình duyệt, mất khi đóng tab — khóa theo đường dẫn trang để hai trang không đè lên nhau. Trình duyệt có thể chặn storage (chế độ riêng tư, quá
 * dung lượng, test không có window) → mọi đọc / ghi bọc try/catch và coi như không lưu được; trang vẫn chạy bình thường với giá trị mặc định.
 */
const PREFIX = 'huenghia.view';
const storageKey = (name: string) => `${PREFIX}:${typeof window === 'undefined' ? '' : window.location.pathname}:${name}`;

/** Đọc giá trị đã lưu của `name` ở trang hiện tại; không có / hỏng / không qua `isValid` → null. */
export function readSessionState<T>(name: string, isValid?: (v: unknown) => v is T): T | null {
  try {
    const raw = sessionStorage.getItem(storageKey(name));
    if (raw == null) return null;
    const value: unknown = JSON.parse(raw);
    return !isValid || isValid(value) ? (value as T) : null;
  } catch {
    return null;
  }
}

export function writeSessionState(name: string, value: unknown): void {
  try {
    sessionStorage.setItem(storageKey(name), JSON.stringify(value));
  } catch {
    /* không lưu được thì chỉ mất việc khôi phục sau F5 */
  }
}

export const isString = (v: unknown): v is string => typeof v === 'string';
export const isNumberOrNull = (v: unknown): v is number | null => v === null || (typeof v === 'number' && Number.isFinite(v));

/** `useState` nhưng khởi tạo từ giá trị đã lưu (qua `isValid`) và tự lưu lại mỗi khi đổi. */
export function usePersistedState<T>(name: string, initial: T | (() => T), isValid?: (v: unknown) => v is T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => readSessionState(name, isValid) ?? (typeof initial === 'function' ? (initial as () => T)() : initial));
  useEffect(() => writeSessionState(name, value), [name, value]);
  return [value, setValue];
}

/** Vị trí phân trang: trang + cỡ trang, kèm `key` = bộ lọc lúc đó (khác bộ lọc hiện tại thì trang không còn đúng nghĩa → về trang 1). */
export interface PagingState {
  page: number;
  size: number;
  key: string;
}
const isPaging = (v: unknown): v is PagingState => {
  const o = v as Partial<PagingState> | null;
  return typeof o === 'object' && o !== null && Number.isInteger(o.page) && Number.isInteger(o.size) && (o.size as number) > 0 && typeof o.key === 'string';
};

/**
 * Trạng thái phân trang của một bảng, tự lưu / khôi phục khi tải lại trang. Khóa theo trang + vị trí hook trong cây (useId, ổn định giữa các lần tải
 * lại cùng một giao diện) nên nhiều bảng trên cùng một trang không đè lên nhau; vị trí đổi thì chỉ mất việc khôi phục.
 */
export function usePersistedPaging(initialSize: number, resetKey: string): [PagingState, Dispatch<SetStateAction<PagingState>>] {
  return usePersistedState<PagingState>(`paging${useId()}`, { page: 1, size: initialSize, key: resetKey }, isPaging);
}
