import { useState } from 'react';
import { restoreSession, useSessionState } from '@/entities/session';
import { DEV_MOCK_SESSION } from '@/shared/config';
import { ak, cx } from '@/shared/ui';
import { formatCountdown } from '../model/idle';
import { useIdleState } from '../model/useIdleState';
import s from './IdleWarning.module.css';

/**
 * Báo trước khi phiên hết do không thao tác (backend: 30 phút, xem SESSION_IDLE_MINUTES): hiện ở góc màn hình từ lúc còn 5 phút, kèm đồng hồ đếm ngược
 * và nút "Giữ phiên" (hỏi lại phiên hiện tại — một lần thao tác thật nên backend gia hạn). Thao tác nào khác tới backend cũng tự gia hạn và ẩn thông báo.
 * Hết giờ mà chưa thao tác: backend sẽ trả 401 ở request kế tiếp → app tự về trang Đăng nhập kèm lý do (SessionBootstrap).
 */
export function IdleWarning() {
  const session = useSessionState();
  const idle = useIdleState(session.status === 'authenticated' && !DEV_MOCK_SESSION);
  const [pending, setPending] = useState(false);
  if (!idle) return null;

  const expired = idle.remainingMs <= 0;
  const keepAlive = async () => {
    setPending(true);
    try {
      await restoreSession();
    } finally {
      setPending(false);
    }
  };

  return (
    <div className={s.box} role="alert">
      <div className={s.text}>
        <b>{expired ? 'Phiên đăng nhập có thể đã hết' : 'Phiên đăng nhập sắp hết'}</b>
        <span>
          {expired
            ? 'Lâu không thao tác nên máy chủ có thể đã đăng xuất bạn. Bấm "Giữ phiên" để kiểm tra.'
            : 'Lâu không thao tác nên bạn sẽ bị đăng xuất để bảo mật. Bấm "Giữ phiên" để tiếp tục làm việc.'}
        </span>
      </div>
      {!expired && (
        <span className={s.time} aria-hidden="true">
          {formatCountdown(idle.remainingMs)}
        </span>
      )}
      <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => void keepAlive()} disabled={pending}>
        {pending ? 'Đang kiểm tra…' : 'Giữ phiên'}
      </button>
    </div>
  );
}
