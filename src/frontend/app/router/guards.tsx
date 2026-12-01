import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { canAccessPath, firstAllowedPath, useSessionState } from '@/entities/session';
import { ForbiddenPage } from '@/pages/forbidden';
import { useServerEvents } from '@/shared/api';
import { RETURN_TO_PARAM, ROUTES } from '@/shared/config';
import { ak } from '@/shared/ui';
import { safeReturnPath } from '@/shared/lib';

/** `<path>?returnTo=<trang hiện tại>` — bỏ qua returnTo khi trang hiện tại chính là trang chủ. */
function withReturnTo(path: string, current: string): string {
  return current === ROUTES.home ? path : `${path}?${RETURN_TO_PARAM}=${encodeURIComponent(current)}`;
}

/**
 * Route cần đăng nhập. Đã đăng nhập thì mở MỘT luồng realtime cho cả app (useServerEvents): máy khác đổi phơi / ghế / trung chuyển thì màn đang mở tự cập nhật.
 *  - Chưa đăng nhập → /login, mang theo trang đang định vào.
 *  - Đã đăng nhập nhưng users.must_change_password = true → BẮT BUỘC sang /change-password trước khi
 *    vào bất kỳ trang nào khác (trang đổi mật khẩu là ngoại lệ duy nhất). Giữ returnTo để đổi xong
 *    quay về đúng trang định vào.
 */
export function RequireAuth() {
  const state = useSessionState();
  const location = useLocation();
  useServerEvents(state.status === 'authenticated');

  if (state.status !== 'authenticated') {
    return <Navigate to={withReturnTo(ROUTES.login, location.pathname + location.search + location.hash)} replace />;
  }

  if (state.session.user.mustChangePassword && location.pathname !== ROUTES.changePassword) {
    return <Navigate to={withReturnTo(ROUTES.changePassword, location.pathname + location.search + location.hash)} replace />;
  }

  return <Outlet />;
}

/**
 * Trang Admin theo quyền (đặt TRONG RequireAuth): không có quyền của trang → trang 403 ngay trong khung Admin.
 * Chỉ chặn giao diện; backend vẫn phải kiểm quyền ở từng API.
 */
export function RequirePageAccess() {
  const state = useSessionState();
  const { pathname } = useLocation();
  if (state.status !== 'authenticated') return null;
  return canAccessPath(state.session, pathname) ? <Outlet /> : <ForbiddenPage />;
}

/**
 * Như RequirePageAccess nhưng cho trang toàn màn hình NGOÀI khung Admin (màn Đặt vé): không có quyền → trang 403 đứng riêng.
 */
export function RequireFullPageAccess() {
  const state = useSessionState();
  const { pathname } = useLocation();
  if (state.status !== 'authenticated') return null;
  if (canAccessPath(state.session, pathname)) return <Outlet />;
  return (
    <div className={ak.theme} style={{ minHeight: '100dvh', padding: 24, background: 'var(--surface-2)' }}>
      <ForbiddenPage />
    </div>
  );
}

/** /admin → trang đầu tiên người dùng có quyền; không có trang nào → 403. */
export function AdminIndex() {
  const state = useSessionState();
  const target = state.status === 'authenticated' ? firstAllowedPath(state.session) : null;
  return target ? <Navigate to={target} replace /> : <ForbiddenPage />;
}

/**
 * Route chỉ dành cho khách (trang đăng nhập). Đã đăng nhập → về `returnTo` (nếu hợp lệ) hoặc trang chính.
 * Dùng CÙNG đích với LoginPage sau khi đăng nhập thành công, để hai nơi không điều hướng lệch nhau.
 * (Nếu tài khoản bị buộc đổi mật khẩu, RequireAuth ở trang đích sẽ chuyển tiếp sang /change-password.)
 */
export function GuestOnly() {
  const state = useSessionState();
  const [params] = useSearchParams();
  if (state.status === 'authenticated') {
    return <Navigate to={safeReturnPath(params.get(RETURN_TO_PARAM), ROUTES.home)} replace />;
  }
  return <Outlet />;
}
