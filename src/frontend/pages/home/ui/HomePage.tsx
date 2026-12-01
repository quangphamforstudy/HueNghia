import { Navigate } from 'react-router-dom';
import { firstAllowedPath, useSessionState } from '@/entities/session';
import styles from './HomePage.module.css';

/**
 * Trang đích sau khi đăng nhập (ERD: suy từ quyền hiệu lực, không lưu): có quyền ít nhất một trang Admin → vào trang đầu tiên
 * được phép (admin gốc vào trang mặc định). Chưa có trang nào phù hợp (vd chỉ có quyền phòng vé, module chưa xây) → trang báo.
 */
export function HomePage() {
  const state = useSessionState();
  if (state.status !== 'authenticated') return null;
  const { user } = state.session;
  const target = firstAllowedPath(state.session);
  if (target) return <Navigate to={target} replace />;

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <h1>Đăng nhập thành công</h1>
        <p>
          Xin chào <b>{user.username}</b> — {user.role.name}.
        </p>
        <p className={styles.note}>Tài khoản chưa được cấp quyền dùng chức năng nào đã có trên hệ thống. Liên hệ quản trị viên hoặc bộ phận nhân sự nếu cần.</p>
      </div>
    </main>
  );
}
