import { useEffect, useState } from 'react';

/**
 * Thời điểm hiện tại (ms), tự cập nhật mỗi `ms` (mặc định 1 phút). Dùng thay cho `Date.now()` trong lúc render: render phải "thuần"
 * (cùng dữ liệu → cùng kết quả), và giá trị tự đổi khi qua nửa đêm / theo thời gian thực (vd "hôm nay", thời lượng phiên đang mở).
 */
export function useNow(ms = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return now;
}
