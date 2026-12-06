import { useState } from 'react';
import { cx } from '@/shared/ui';
import { ForgotForm } from './ForgotForm';
import { LoginForm } from './LoginForm';
import { RegisterForm } from './RegisterForm';
import s from './auth.module.css';

export type AuthMode = 'login' | 'register' | 'forgot';

/**
 * Khung đăng nhập / đăng ký / quên mật khẩu của khách. Dùng cả ở trang riêng và nhúng giữa luồng đặt vé (đăng nhập xong `onDone` chạy, khách ở lại
 * đúng bước đang làm). Đổi chế độ thì form cũ bị bỏ (key theo chế độ) nên không còn lỗi / OTP của chế độ trước.
 */
export function CustomerAuthPanel({ onDone, initialMode = 'login' }: { onDone: () => void; initialMode?: AuthMode }) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  return (
    <div className={s.panel}>
      {mode !== 'forgot' ? (
        <div className={s.tabs} role="tablist" aria-label="Tài khoản khách">
          <button type="button" role="tab" aria-selected={mode === 'login'} className={cx(s.tab, mode === 'login' && s.tabOn)} onClick={() => setMode('login')}>
            Đăng nhập
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            className={cx(s.tab, mode === 'register' && s.tabOn)}
            onClick={() => setMode('register')}
          >
            Đăng ký
          </button>
        </div>
      ) : (
        <h2 className={s.title}>Quên mật khẩu</h2>
      )}
      {mode === 'login' && <LoginForm key="login" onDone={onDone} onForgot={() => setMode('forgot')} onRegister={() => setMode('register')} />}
      {mode === 'register' && <RegisterForm key="register" onDone={onDone} onLogin={() => setMode('login')} />}
      {mode === 'forgot' && <ForgotForm key="forgot" onDone={onDone} onBack={() => setMode('login')} />}
    </div>
  );
}
