import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KEYWORD_PARAM } from '../config';

/**
 * Nhận từ khoá do ô tìm kiếm trên thanh trên gửi qua URL (?q=, KEYWORD_PARAM): mỗi lần ?q= ĐỔI thì gọi `apply(từ khoá)` để trang đồng bộ ô tìm
 * kiếm riêng của mình (gõ ở thanh trên = lọc luôn danh sách trang đang mở). Không có ?q= thì không làm gì — ô của trang giữ nguyên.
 * Gọi `apply` ngay trong lúc render (không cần effect) như cách điều chỉnh state theo props của React.
 */
export function useUrlKeyword(apply: (keyword: string) => void): void {
  const [params] = useSearchParams();
  const keyword = params.get(KEYWORD_PARAM);
  const [seen, setSeen] = useState<string | null>(null);
  if (keyword !== seen) {
    setSeen(keyword);
    if (keyword != null) apply(keyword);
  }
}
