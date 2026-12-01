import { useEffect, useState } from 'react';
import { usePermission } from '@/entities/session';
import { transshipApi } from '@/entities/transship';

/** Chu kỳ hỏi lại số thông báo (ms): chuông tự cập nhật khi có thông báo mới mà không cần tải lại trang. */
const POLL_MS = 30_000;

/**
 * Còn thông báo Phòng vé (ERD_Trungchuyen TC-20) mà người đang đăng nhập CHƯA đóng hay không — chuông trên thanh trên chỉ hiện chấm đỏ.
 * Chỉ người có transship_assign mới nhận thông báo nên người khác không gọi API (trả 0). Hỏi lại mỗi POLL_MS khi tab đang hiện,
 * và ngay khi đổi trang (`refreshKey`) — vd vừa đóng thông báo ở màn Trung chuyển thì số trên chuông giảm theo. Lỗi mạng giữ số cũ.
 */
export function useHasShuttleNotice(refreshKey: string): boolean {
  const canAssign = usePermission('transship_assign');
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!canAssign) return; // không có quyền → không gọi API; kết quả trả về false (xem dòng cuối), không cần đặt lại số
    const controller = new AbortController();
    const load = () => {
      if (document.hidden) return;
      transshipApi
        .listNotices(controller.signal)
        .then((list) => setCount(list.length))
        .catch(() => undefined); // chuông chỉ là tiện ích: lỗi thì giữ số cũ, không báo lỗi
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [canAssign, refreshKey]);

  return canAssign && count > 0;
}
