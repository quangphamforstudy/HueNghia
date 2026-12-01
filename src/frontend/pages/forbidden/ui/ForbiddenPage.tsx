import { Link } from 'react-router-dom';
import { firstAllowedPath, useSession } from '@/entities/session';
import { ak, cx, SectionBlock } from '@/shared/ui';

/**
 * Trang 403 — hiện trong khung Admin khi người dùng mở (gõ URL) trang không có quyền. Menu vẫn còn để đi trang khác.
 * Chỉ là chặn giao diện; backend vẫn từ chối API (403) với người không có quyền.
 */
export function ForbiddenPage() {
  const home = firstAllowedPath(useSession());
  return (
    <SectionBlock title="Không có quyền truy cập">
      <p>Tài khoản của bạn chưa được cấp quyền dùng chức năng này. Nếu cần, hãy liên hệ quản trị viên hoặc bộ phận nhân sự để được cấp quyền.</p>
      {home && (
        <Link to={home} className={cx(ak.btn, ak.btnPrimary)} style={{ textDecoration: 'none' }}>
          Về trang được phép
        </Link>
      )}
    </SectionBlock>
  );
}
