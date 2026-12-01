import type { ReactNode } from 'react';
import styles from './Alert.module.css';

export interface AlertProps {
  children: ReactNode;
}

/** Khối thông báo lỗi; role="alert" để trình đọc màn hình đọc ngay khi xuất hiện. */
export function Alert({ children }: AlertProps) {
  return (
    <div className={styles.alert} role="alert">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5M12 16h.01" />
      </svg>
      <span>{children}</span>
    </div>
  );
}
