import { useState } from 'react';
import type { FormEvent } from 'react';
import { customerAccountApi, isValidOtp, OTP_LENGTH, refreshCustomerAccount, validateRegister } from '@/entities/customer-account';
import type { RegisterErrors, RegisterForm as RegisterValues } from '@/entities/customer-account';
import { useAction } from '@/shared/api';
import { normalizePhone } from '@/shared/lib';
import { Button } from '@/shared/ui';
import { PERSON, PHONE } from '@/shared/ui/icons';
import { useCooldown } from '../model/useCooldown';
import { PasswordField, TextField } from './fields';
import { OtpStep } from './OtpStep';
import s from './auth.module.css';

const EMPTY: RegisterValues = { fullName: '', phone: '', password: '', confirm: '', consent: false };

/**
 * Đăng ký 2 bước: (1) thông tin → gửi OTP qua Zalo (số không có Zalo sẽ không nhận được mã nên bị chặn ngay ở bước này);
 * (2) nhập OTP → tạo tài khoản và đăng nhập luôn.
 */
export function RegisterForm({ onDone, onLogin }: { onDone: () => void; onLogin: () => void }) {
  const send = useAction();
  const confirm = useAction();
  const cooldown = useCooldown();
  const [v, setV] = useState<RegisterValues>(EMPTY);
  const [errors, setErrors] = useState<RegisterErrors>({});
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const set = <K extends keyof RegisterValues>(k: K, val: RegisterValues[K]) => {
    setV((x) => ({ ...x, [k]: val }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const phone = normalizePhone(v.phone);

  const sendOtp = async (): Promise<boolean> =>
    send.run(async () => {
      const res = await customerAccountApi.requestOtp(v.phone, 'register');
      cooldown.start(res.resendAfterSec);
      setOtpSent(true);
    });

  const submitInfo = async (e: FormEvent) => {
    e.preventDefault();
    const found = validateRegister(v);
    setErrors(found);
    if (Object.keys(found).length) return;
    await sendOtp();
  };

  const submitOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidOtp(otp)) return setOtpError(`Mã xác thực gồm ${OTP_LENGTH} chữ số.`);
    setOtpError('');
    const ok = await confirm.run(async () => {
      await customerAccountApi.register({ phone: v.phone, otp, fullName: v.fullName, password: v.password });
      await refreshCustomerAccount();
    });
    if (ok) onDone();
  };

  if (otpSent) {
    return (
      <form onSubmit={(e) => void submitOtp(e)} noValidate aria-label="Xác thực số điện thoại">
        <OtpStep
          phone={phone}
          value={otp}
          error={otpError}
          cooldownLeft={cooldown.left}
          resending={send.pending}
          onChange={(x) => {
            setOtp(x);
            setOtpError('');
          }}
          onResend={() => void sendOtp()}
        />
        {(confirm.error || send.error) && (
          <p className={s.formError} role="alert">
            {confirm.error ?? send.error}
          </p>
        )}
        <Button type="submit" fullWidth loading={confirm.pending}>
          Xác nhận và tạo tài khoản
        </Button>
        <div className={s.links}>
          <button
            type="button"
            className={s.linkBtn}
            onClick={() => {
              setOtpSent(false);
              setOtp('');
              confirm.setError(null);
            }}
          >
            ‹ Sửa thông tin
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={(e) => void submitInfo(e)} noValidate aria-label="Đăng ký tài khoản">
      <TextField
        label="Họ và tên"
        icon={PERSON}
        autoComplete="name"
        maxLength={80}
        placeholder="Nguyễn Văn A"
        value={v.fullName}
        onChange={(e) => set('fullName', e.target.value)}
        error={errors.fullName}
      />
      <TextField
        label="Số điện thoại (có Zalo)"
        icon={PHONE}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        maxLength={16}
        placeholder="09xxxxxxxx"
        value={v.phone}
        onChange={(e) => set('phone', e.target.value)}
        error={errors.phone}
        hint="Vé và mã xác thực được gửi qua Zalo của số này."
      />
      <PasswordField
        label="Mật khẩu"
        autoComplete="new-password"
        maxLength={72}
        value={v.password}
        onChange={(e) => set('password', e.target.value)}
        error={errors.password}
        hint="Tối thiểu 8 ký tự, gồm cả chữ và số."
      />
      <PasswordField
        label="Nhập lại mật khẩu"
        autoComplete="new-password"
        maxLength={72}
        value={v.confirm}
        onChange={(e) => set('confirm', e.target.value)}
        error={errors.confirm}
      />
      <label className={s.consent}>
        <input type="checkbox" checked={v.consent} onChange={(e) => set('consent', e.target.checked)} aria-invalid={!!errors.consent} />
        <span>Tôi đồng ý để nhà xe lưu số điện thoại và gửi vé, mã xác thực qua Zalo.</span>
      </label>
      {errors.consent && (
        <p className={s.fieldError} role="alert">
          {errors.consent}
        </p>
      )}
      {send.error && (
        <p className={s.formError} role="alert">
          {send.error}
        </p>
      )}
      <Button type="submit" fullWidth loading={send.pending}>
        Gửi mã xác thực qua Zalo
      </Button>
      <div className={s.links}>
        <button type="button" className={s.linkBtn} onClick={onLogin}>
          Đã có tài khoản? Đăng nhập
        </button>
      </div>
    </form>
  );
}
