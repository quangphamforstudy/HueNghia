import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { ak, cx, ToastHost } from '@/shared/ui';
import { BookingTopbar } from './BookingTopbar';
import s from './BookingLayout.module.css';

/**
 * Khung khu Đặt vé — toàn màn hình, ngoài khung Admin (như ticketstaff.html bản cũ): thanh trên + trang con theo route
 * (Quản lý vé /dat-ve, Trung chuyển, Lịch sử, Phơi xe). Cùng vai trò với widgets/admin-layout cho các trang Admin.
 */
export function BookingLayout() {
  return (
    <div className={cx(ak.theme, s.page)}>
      <BookingTopbar />
      <main className={s.content}>
        <Suspense
          fallback={
            <div role="status" className={s.loading}>
              Đang tải trang…
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <ToastHost />
    </div>
  );
}

/** Vùng cuộn có lề cho trang dùng lại từ Admin (Phơi xe) khi đặt trong khung Đặt vé. */
export function BookingSection({ children }: { children: ReactNode }) {
  return <div className={s.section}>{children}</div>;
}
