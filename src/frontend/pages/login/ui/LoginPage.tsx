import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { clearSessionEnded, hasSessionEnded, SESSION_ENDED_MESSAGE } from '@/entities/session';
import { LoginForm } from '@/features/auth-by-username';
import { RETURN_TO_PARAM, ROUTES } from '@/shared/config';
import { safeReturnPath } from '@/shared/lib';
import { Alert, AuthLayout } from '@/shared/ui';
import styles from './LoginPage.module.css';

const InfoIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = safeReturnPath(params.get(RETURN_TO_PARAM), ROUTES.home);
  // Phiên vừa bị kết thúc (401 lúc đang đăng nhập): báo lý do một lần rồi xoá cờ.
  const [sessionEnded] = useState(hasSessionEnded);
  useEffect(() => clearSessionEnded(), []);

  // replace: bấm "Back" sau khi đăng nhập không quay lại trang đăng nhập. Nếu tài khoản đang bị buộc
  // đổi mật khẩu, RequireAuth sẽ tự chuyển tiếp sang trang đổi mật khẩu (giữ nguyên returnTo).
  const handleSuccess = useCallback(() => navigate(returnTo, { replace: true }), [navigate, returnTo]);

  return (
    <AuthLayout
      eyebrow="Công nhân viên"
      title="Đăng nhập"
      subtitle="Vui lòng đăng nhập để truy cập hệ thống quản trị nội bộ của nhà xe Huệ Nghĩa."
    >
      {sessionEnded && <Alert>{SESSION_ENDED_MESSAGE}</Alert>}
      <LoginForm onSuccess={handleSuccess} />

      {/* Hệ thống không có tự đặt lại mật khẩu (ERD không có) → chỉ dẫn đúng kênh hỗ trợ thật. */}
      <p className={styles.help}>
        {InfoIcon}
        <span>
          Quên mật khẩu hoặc tài khoản bị khóa? Liên hệ <b>quản trị viên hệ thống</b> để được cấp lại.
        </span>
      </p>
    </AuthLayout>
  );
}
