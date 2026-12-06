import { useRef } from 'react';
import type { FormEvent } from 'react';
import { Alert, Button, PasswordField, TextField } from '@/shared/ui';
import type { Session } from '@/entities/session';
import { useLoginByUsername } from '../model/useLoginByUsername';
import styles from './LoginForm.module.css';

const UserIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21a8 8 0 0 1 16 0" />
  </svg>
);

const LockIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </svg>
);

const LoginIcon = (
  <svg className={styles.loginIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
    <path d="M10 16l4-4-4-4M14 12H4" />
  </svg>
);

const ArrowIcon = (
  <svg className={styles.arrow} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

export interface LoginFormProps {
  onSuccess?: (session: Session) => void;
}

export function LoginForm({ onSuccess }: LoginFormProps) {
  const { values, fieldErrors, errorMessage, isSubmitting, setField, submit } = useLoginByUsername({ onSuccess });
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const focusField = await submit();
    // Ô bị disabled lúc đang gửi — đợi 1 frame cho React bật lại ô rồi mới focus.
    if (focusField) {
      requestAnimationFrame(() => (focusField === 'username' ? usernameRef : passwordRef).current?.focus());
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Đăng nhập">
      {errorMessage && <Alert>{errorMessage}</Alert>}

      <TextField
        ref={usernameRef}
        label="Tên đăng nhập"
        name="username"
        icon={UserIcon}
        placeholder="Nhập tên đăng nhập"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={values.username}
        onChange={(e) => setField('username', e.target.value)}
        error={fieldErrors.username}
        disabled={isSubmitting}
        autoFocus
      />

      <PasswordField
        ref={passwordRef}
        label="Mật khẩu"
        name="password"
        icon={LockIcon}
        placeholder="Nhập mật khẩu"
        persistentCaseHint
        autoComplete="current-password"
        value={values.password}
        onChange={(e) => setField('password', e.target.value)}
        error={fieldErrors.password}
        disabled={isSubmitting}
      />

      <Button type="submit" fullWidth loading={isSubmitting} className={styles.submit}>
        {isSubmitting ? (
          'Đang đăng nhập…'
        ) : (
          <span className={styles.label}>
            {LoginIcon}
            Đăng nhập
            {ArrowIcon}
          </span>
        )}
      </Button>
    </form>
  );
}
