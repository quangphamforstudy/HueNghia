import { useState } from 'react';
import type { FormEvent } from 'react';
import { customerAccountApi, refreshCustomerAccount, validateLogin } from '@/entities/customer-account';
import type { LoginErrors } from '@/entities/customer-account';
import { useAction } from '@/shared/api';
import { Button } from '@/shared/ui';
import { PHONE } from '@/shared/ui/icons';
import { PasswordField, TextField } from './fields';
import s from './auth.module.css';

/** Đăng nhập bằng SĐT + mật khẩu (không gửi OTP). */
export function LoginForm({ onDone, onForgot, onRegister }: { onDone: () => void; onForgot: () => void; onRegister: () => void }) {
  const action = useAction();
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<LoginErrors>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = validateLogin({ phone, password });
    setErrors(found);
    if (found.phone || found.password) return;
    const ok = await action.run(async () => {
      await customerAccountApi.login(phone, password);
      await refreshCustomerAccount();
    });
    if (ok) onDone();
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate aria-label="Đăng nhập">
      <TextField
        label="Số điện thoại"
        icon={PHONE}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        maxLength={16}
        placeholder="09xxxxxxxx"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        error={errors.phone}
      />
      <PasswordField
        label="Mật khẩu"
        autoComplete="current-password"
        maxLength={72}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errors.password}
      />
      {action.error && (
        <p className={s.formError} role="alert">
          {action.error}
        </p>
      )}
      <Button type="submit" fullWidth loading={action.pending}>
        Đăng nhập
      </Button>
      <div className={s.links}>
        <button type="button" className={s.linkBtn} onClick={onForgot}>
          Quên mật khẩu?
        </button>
        <button type="button" className={s.linkBtn} onClick={onRegister}>
          Chưa có tài khoản? Đăng ký
        </button>
      </div>
    </form>
  );
}
