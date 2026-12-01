import type { ButtonHTMLAttributes } from 'react';
import styles from './Button.module.css';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  fullWidth?: boolean;
}

export function Button({ loading = false, fullWidth = false, disabled, className, children, ...rest }: ButtonProps) {
  const cls = [styles.button, fullWidth ? styles.fullWidth : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <button {...rest} className={cls} disabled={disabled || loading} aria-busy={loading || undefined}>
      {loading && <span className={styles.spinner} aria-hidden="true" />}
      <span>{children}</span>
    </button>
  );
}
