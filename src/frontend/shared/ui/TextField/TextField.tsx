import { forwardRef, useId } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import styles from './TextField.module.css';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  /** Lỗi của ô — hiện ngay dưới ô, kèm icon (không chỉ dựa vào màu), nối với ô qua aria-describedby. */
  error?: string;
  /** Gợi ý/cảnh báo không phải lỗi (vd Caps Lock đang bật). Ẩn khi đang có lỗi. */
  hint?: ReactNode;
  /** Icon trang trí bên trái ô nhập. */
  icon?: ReactNode;
  /** Phần tử bên phải ô nhập (vd nút hiện/ẩn mật khẩu). */
  trailing?: ReactNode;
}

const ErrorIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" aria-hidden="true">
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v5.5M12 16.5h.01" />
  </svg>
);

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, error, hint, icon, trailing, className, ...inputProps },
  ref,
) {
  const id = useId();
  const messageId = `${id}-msg`;
  const hasMessage = Boolean(error || hint);

  return (
    <div className={[styles.field, className ?? ''].filter(Boolean).join(' ')}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={[styles.control, error ? styles.invalid : ''].filter(Boolean).join(' ')}>
        {icon && (
          <span className={styles.icon} aria-hidden="true">
            {icon}
          </span>
        )}
        <input
          {...inputProps}
          ref={ref}
          id={id}
          className={styles.input}
          aria-invalid={error ? true : undefined}
          aria-describedby={hasMessage ? messageId : undefined}
        />
        {trailing}
      </div>
      {error ? (
        <p id={messageId} className={styles.error}>
          {ErrorIcon}
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={messageId} className={styles.hint} role="status">
          {hint}
        </p>
      ) : null}
    </div>
  );
});
