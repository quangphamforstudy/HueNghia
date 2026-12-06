import { ORDER_STATUS } from '@/entities/online-order';
import type { OnlineOrderStatus, OrderTone } from '@/entities/online-order';
import { ak, cx } from '@/shared/ui';

const TONE: Record<OrderTone, string> = { blue: ak.badgeBlue, green: ak.badgeGreen, off: ak.badgeOff, red: ak.badgeRed };

/** Huy hiệu trạng thái đơn (màu theo `ORDER_STATUS` của entity). */
export function OrderStatusBadge({ status }: { status: OnlineOrderStatus }) {
  const s = ORDER_STATUS[status];
  return <span className={cx(ak.badge, TONE[s.tone])}>{s.label}</span>;
}
