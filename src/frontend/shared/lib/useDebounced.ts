import { useEffect, useState } from 'react';

/** Giá trị chỉ "chốt" sau `ms` ngừng gõ — tránh gọi API mỗi phím ở ô tìm kiếm phía backend. */
export function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    if (v === value) return;
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, v, ms]);
  return v;
}
