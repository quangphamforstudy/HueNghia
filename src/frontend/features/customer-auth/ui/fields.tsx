import { useId, useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import { cx } from '@/shared/ui';
import { LOCK } from '@/shared/ui/icons';
import s from './auth.module.css';

/** Ô nhập có nhãn, biểu tượng bên trái và dòng báo lỗi bên dưới (cao cố định, chữ không tràn / chèn lên nhau). */
export function TextField({
  label,
  icon,
  error,
  hint,
  optional,
  ...input
}: { label: string; icon: ReactNode; error?: string; hint?: string; optional?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label} {optional ? <span className={s.opt}>(không bắt buộc)</span> : <span className={s.req}>*</span>}
      </label>
      <div className={cx(s.wrap, error && s.bad)}>
        <span className={s.icon}>{icon}</span>
        <input id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...input} />
      </div>
      {error ? (
        <p id={`${id}-err`} className={s.fieldError} role="alert">
          {error}
        </p>
      ) : (
        hint && <p className={s.hint}>{hint}</p>
      )}
    </div>
  );
}

/** Ô mật khẩu có nút Hiện / Ẩn. */
export function PasswordField({
  label,
  error,
  hint,
  ...input
}: { label: string; error?: string; hint?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false);
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label} <span className={s.req}>*</span>
      </label>
      <div className={cx(s.wrap, s.hasToggle, error && s.bad)}>
        <span className={s.icon}>{LOCK}</span>
        <input id={id} type={shown ? 'text' : 'password'} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...input} />
        <button type="button" className={s.toggle} onClick={() => setShown((v) => !v)} aria-pressed={shown}>
          {shown ? 'Ẩn' : 'Hiện'}
        </button>
      </div>
      {error ? (
        <p id={`${id}-err`} className={s.fieldError} role="alert">
          {error}
        </p>
      ) : (
        hint && <p className={s.hint}>{hint}</p>
      )}
    </div>
  );
}
