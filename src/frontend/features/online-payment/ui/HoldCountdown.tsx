import { formatCountdown, holdRemainingMs } from '@/entities/storefront';
import { useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import s from './payment.module.css';

/** Đếm ngược hạn giữ chỗ (mm:ss) của đơn chờ thanh toán; hết hạn thì báo "đã hết hạn giữ chỗ". Không có hạn thì không hiện gì. */
export function HoldCountdown({ holdUntil }: { holdUntil: number | null }) {
  const now = useNow(1000);
  const left = holdRemainingMs(holdUntil, now);
  if (left == null) return null;
  return left > 0 ? (
    <span className={s.countdown} role="timer" aria-label="Thời gian giữ chỗ còn lại">
      Giữ chỗ còn <b>{formatCountdown(left)}</b>
    </span>
  ) : (
    <span className={cx(s.countdown, s.countdownOver)} role="status">
      Đã hết hạn giữ chỗ
    </span>
  );
}
