import { useCallback, useState } from 'react';

/** Tập khoá đang tick chọn trong bảng (checkbox cuối dòng). */
export function useSelection<K>() {
  const [selected, setSelected] = useState<Set<K>>(new Set());
  const toggle = useCallback(
    (key: K, on: boolean) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      }),
    [],
  );
  const set = useCallback((keys: K[]) => setSelected(new Set(keys)), []);
  const clear = useCallback(() => setSelected(new Set()), []);
  /** Thêm / bỏ nhiều khoá cùng lúc, giữ lựa chọn khác (vd "chọn tất cả trong trang" khi có phân trang). */
  const addMany = useCallback((keys: K[]) => setSelected((prev) => new Set([...prev, ...keys])), []);
  const removeMany = useCallback((keys: K[]) => setSelected((prev) => new Set([...prev].filter((k) => !keys.includes(k)))), []);
  return { selected, toggle, set, clear, addMany, removeMany };
}
