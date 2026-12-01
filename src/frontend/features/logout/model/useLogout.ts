import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { setAnonymous } from '@/entities/session';
import { describeError, request } from '@/shared/api';
import { ROUTES } from '@/shared/config';
import { showToast } from '@/shared/ui';

/**
 * Đăng xuất: POST /auth/logout — backend ghi user_sessions.revoked_at, ghi revoke_reason = 'logout' (không ghi auth_events, ERD_NhatKyHoatDong v4.2) và xoá
 * cookie phiên. Chỉ xoá phiên phía frontend SAU KHI backend xác nhận thành công; lỗi thì báo và ở lại.
 * `pending` để giao diện hiện "Đang đăng xuất..." và khoá nút.
 */
export function useLogout() {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  // ref (không phải state) để chặn bấm liên tiếp ngay cả trước khi React kịp render lại.
  const inFlight = useRef(false);

  const logout = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await request('/auth/logout', { method: 'POST' });
      setAnonymous();
      navigate(ROUTES.login, { replace: true });
    } catch (err) {
      showToast(`Đăng xuất không thành công: ${describeError(err)}`, 'error');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }, [navigate]);

  return { logout, pending };
}
