import { forwardRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';
import { TextField } from '../TextField/TextField';
import type { TextFieldProps } from '../TextField/TextField';
import styles from './PasswordField.module.css';

export interface PasswordFieldProps extends Omit<TextFieldProps, 'type' | 'trailing' | 'hint'> {
  /** Luôn hiện dòng nhắc phân biệt hoa/thường (đổi sang cảnh báo Caps Lock khi Caps Lock bật). */
  persistentCaseHint?: boolean;
}

const EyeIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeOffIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M10.7 5.1A9.8 9.8 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-2.3 3.3" />
    <path d="M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7c1.9 0 3.6-.6 5-1.5" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    <path d="m2 2 20 20" />
  </svg>
);

const CapsIcon = (
  <svg className={styles.capsIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" />
    <path d="M12 8.5v4M12 15.5h.01" />
  </svg>
);

/**
 * Ô mật khẩu: nút hiện/ẩn (vùng bấm 44×44) + cảnh báo khi Caps Lock đang bật — nguyên nhân hay gặp
 * khiến nhập sai mật khẩu. Cho phép dán và trình quản lý mật khẩu (không chặn onPaste).
 */
export const PasswordField = forwardRef<HTMLInputElement, PasswordFieldProps>(function PasswordField(
  { onKeyDown, onKeyUp, onBlur, persistentCaseHint = false, ...props },
  ref,
) {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const readCaps = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState('CapsLock'));

  return (
    <TextField
      {...props}
      ref={ref}
      type={visible ? 'text' : 'password'}
      onKeyDown={(e) => {
        readCaps(e);
        onKeyDown?.(e);
      }}
      onKeyUp={(e) => {
        readCaps(e);
        onKeyUp?.(e);
      }}
      onBlur={(e: FocusEvent<HTMLInputElement>) => {
        setCapsLock(false);
        onBlur?.(e);
      }}
      hint={
        capsLock ? (
          <>
            {CapsIcon}
            <span>Caps Lock đang bật — mật khẩu phân biệt chữ hoa, chữ thường.</span>
          </>
        ) : persistentCaseHint ? (
          <>
            {CapsIcon}
            <span>Mật khẩu phân biệt chữ hoa, chữ thường.</span>
          </>
        ) : undefined
      }
      trailing={
        <button
          type="button"
          className={styles.toggle}
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          aria-pressed={visible}
          disabled={props.disabled}
        >
          {visible ? EyeOffIcon : EyeIcon}
        </button>
      }
    />
  );
});
