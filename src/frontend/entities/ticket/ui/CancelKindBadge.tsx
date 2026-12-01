import { cx } from '@/shared/ui';
import type { TicketStatus } from '../model/types';
import s from './ticket.module.css';

/** Huy hiệu loại vé của ghế hủy: "Đã bán" (đỏ) / "Đã đặt" (xám); không rõ → "—". Dùng chung bảng Ghế hủy của phơi, của Lịch sử và thẻ ghế hủy. */
export function CancelKindBadge({ status, className }: { status: TicketStatus | null; className?: string }) {
  if (!status) return <>—</>;
  const sold = status === 'sold';
  return <span className={cx(s.kindBadge, sold ? s.kindSold : s.kindHold, className)}>{sold ? 'Đã bán' : 'Đã đặt'}</span>;
}
