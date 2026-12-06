import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { getSessionState, markSessionEnded, restoreSession, setAnonymous, useSessionState } from '@/entities/session';
import { setUnauthorizedHandler } from '@/shared/api';
import { DEV_MOCK_SESSION, ROUTES } from '@/shared/config';
import { ak, cx } from '@/shared/ui';
import styles from './SessionBootstrap.module.css';

/**
 * Lúc mở app: hỏi backend phiên hiện tại (cookie httpOnly) trước khi render route, để không
 * chớp trang đăng nhập rồi mới nhảy vào trong với người đã đăng nhập.
 */
export function SessionBootstrap({ children }: { children: ReactNode }) {
  const state = useSessionState();
  // Tăng để hỏi lại phiên sau khi lỗi mạng (nút Thử lại).
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // API trả 401 khi đang đăng nhập = phiên hết hạn/bị thu hồi → xoá phiên; RequireAuth tự chuyển về
    // /login (kèm returnTo). Lúc chưa đăng nhập (vd sai mật khẩu ở /login) thì không làm gì.
    setUnauthorizedHandler((path) => {
      // 401 của phiên KHÁCH (đăng nhập sai, hết phiên khách) không liên quan phiên nhân viên đang mở ở cùng trình duyệt.
      if (path.startsWith('/customer/')) return;
      // Dev với phiên giả (VITE_DEV_MOCK_SESSION): backend thật không biết phiên này nên luôn trả 401 — không đăng xuất,
      // để lỗi hiện tại trang (P5). Production luôn false.
      if (DEV_MOCK_SESSION) return;
      if (getSessionState().status === 'authenticated') {
        markSessionEnded(); // trang đăng nhập đọc cờ này để báo lý do
        setAnonymous();
      }
    });
    const controller = new AbortController();
    void restoreSession(controller.signal);
    return () => {
      controller.abort();
      setUnauthorizedHandler(null);
    };
  }, [attempt]);

  // Trang khách hàng (/khach…) công khai, không dùng phiên nhân viên: không chặn bằng màn "đang kiểm tra phiên" / lỗi phiên
  // (backend phiên chậm hay lỗi cũng không làm khách không đặt được vé). Phiên vẫn được khôi phục ngầm ở trên cho lần vào Admin sau.
  const isCustomerArea = window.location.pathname === ROUTES.customer || window.location.pathname.startsWith(`${ROUTES.customer}/`);
  if (isCustomerArea) return <>{children}</>;

  if (state.status === 'unknown') {
    return (
      <div className={styles.loading} role="status" aria-live="polite">
        <span className={styles.spinner} aria-hidden="true" />
        <span>Đang kiểm tra phiên đăng nhập…</span>
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className={styles.loading} role="alert">
        <div className={styles.errorBox}>
          <b>Không kiểm tra được phiên đăng nhập</b>
          <span>{state.message}</span>
          <button type="button" className={cx(ak.btn, ak.btnPrimary)} onClick={() => setAttempt((n) => n + 1)}>
            Thử lại
          </button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}
