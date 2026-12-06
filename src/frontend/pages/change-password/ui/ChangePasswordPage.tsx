import { useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChangePasswordForm } from '@/features/change-password';
import { useSessionState } from '@/entities/session';
import { RETURN_TO_PARAM, ROUTES } from '@/shared/config';
import { safeReturnPath } from '@/shared/lib';
import { AuthLayout } from '@/shared/ui';

export function ChangePasswordPage() {
  const state = useSessionState();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const returnTo = safeReturnPath(params.get(RETURN_TO_PARAM), ROUTES.home);

  // Đổi xong → phiên mới có must_change_password = false nên RequireAuth cho đi tiếp tới trang định vào.
  const handleSuccess = useCallback(() => navigate(returnTo, { replace: true }), [navigate, returnTo]);

  // Route nằm trong RequireAuth nên luôn có phiên; kiểm tra thêm để TypeScript thu hẹp kiểu.
  if (state.status !== 'authenticated') return null;
  const { user } = state.session;

  return (
    <AuthLayout
      eyebrow="Bảo mật tài khoản"
      title="Đổi mật khẩu"
      subtitle={
        user.mustChangePassword ? (
          <>
            Tài khoản <b>{user.username}</b> đang dùng mật khẩu tạm. Vui lòng đặt mật khẩu mới để tiếp tục.
          </>
        ) : (
          <>
            Đặt mật khẩu mới cho tài khoản <b>{user.username}</b>.
          </>
        )
      }
    >
      <ChangePasswordForm username={user.username} onSuccess={handleSuccess} />
    </AuthLayout>
  );
}
