import { useRef } from 'react';
import type { FormEvent, RefObject } from 'react';
import { Alert, Button, PasswordField } from '@/shared/ui';
import type { Session } from '@/entities/session';
import { useChangePassword } from '../model/useChangePassword';
import type { ChangePasswordField } from '../model/types';
import styles from './ChangePasswordForm.module.css';

export interface ChangePasswordFormProps {
  /** Tên đăng nhập hiện tại — đưa vào ô ẩn để trình quản lý mật khẩu lưu đúng tài khoản. */
  username: string;
  onSuccess?: (session: Session) => void;
}

export function ChangePasswordForm({ username, onSuccess }: ChangePasswordFormProps) {
  const { values, fieldErrors, formError, isSubmitting, setField, submit } = useChangePassword({ onSuccess });
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const focusField = await submit();
    // Bảng ô -> ref chỉ dựng lúc xử lý (không đọc ref trong lúc render).
    const refs: Record<ChangePasswordField, RefObject<HTMLInputElement>> = { currentPassword: currentRef, newPassword: newRef, confirmPassword: confirmRef };
    if (focusField) requestAnimationFrame(() => refs[focusField].current?.focus());
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate aria-label="Đổi mật khẩu">
      {formError && <Alert>{formError}</Alert>}

      <input
        type="text"
        name="username"
        autoComplete="username"
        value={username}
        readOnly
        hidden
        aria-hidden="true"
      />

      <PasswordField
        ref={currentRef}
        label="Mật khẩu hiện tại"
        name="currentPassword"
        autoComplete="current-password"
        value={values.currentPassword}
        onChange={(e) => setField('currentPassword', e.target.value)}
        error={fieldErrors.currentPassword}
        disabled={isSubmitting}
        autoFocus
      />

      <PasswordField
        ref={newRef}
        label="Mật khẩu mới"
        name="newPassword"
        autoComplete="new-password"
        value={values.newPassword}
        onChange={(e) => setField('newPassword', e.target.value)}
        error={fieldErrors.newPassword}
        disabled={isSubmitting}
      />

      <PasswordField
        ref={confirmRef}
        label="Nhập lại mật khẩu mới"
        name="confirmPassword"
        autoComplete="new-password"
        value={values.confirmPassword}
        onChange={(e) => setField('confirmPassword', e.target.value)}
        error={fieldErrors.confirmPassword}
        disabled={isSubmitting}
      />

      <Button type="submit" fullWidth loading={isSubmitting} className={styles.submit}>
        {isSubmitting ? 'Đang lưu…' : 'Đổi mật khẩu'}
      </Button>
    </form>
  );
}
