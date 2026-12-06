import { useState } from 'react';
import type { FormEvent } from 'react';
import { customerAccountApi, isValidOtp, OTP_LENGTH, refreshCustomerAccount, validateReset } from '@/entities/customer-account';
import type { ResetErrors } from '@/entities/customer-account';
import { useAction } from '@/shared/api';
import { isValidPhone, normalizePhone, PHONE_FORMAT_MESSAGE } from '@/shared/lib';
import { Button } from '@/shared/ui';
import { PHONE } from '@/shared/ui/icons';
import { useCooldown } from '../model/useCooldown';
import { PasswordField, TextField } from './fields';
import { OtpStep } from './OtpStep';
import s from './auth.module.css';

/** Quên mật khẩu: (1) nhập SĐT → OTP qua Zalo; (2) nhập OTP + mật khẩu mới → đăng nhập luôn. Backend luôn trả thành công ở bước 1 (không lộ SĐT nào có tài khoản). */
export function ForgotForm({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const send = useAction();
  const reset = useAction();
  const cooldown = useCooldown();
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [sent, setSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpError, setOtpError] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<ResetErrors>({});

  const sendOtp = async (): Promise<boolean> =>
    send.run(async () => {
      const res = await customerAccountApi.requestOtp(phone, 'reset');
      cooldown.start(res.resendAfterSec);
      setSent(true);
    });

  const submitPhone = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidPhone(phone)) return setPhoneError(phone.trim() ? PHONE_FORMAT_MESSAGE : 'Vui lòng nhập số điện thoại.');
    setPhoneError('');
    await sendOtp();
  };

  const submitReset = async (e: FormEvent) => {
    e.preventDefault();
    const found = validateReset({ phone, password, confirm });
    setErrors(found);
    const badOtp = !isValidOtp(otp);
    setOtpError(badOtp ? `Mã xác thực gồm ${OTP_LENGTH} chữ số.` : '');
    if (badOtp || found.password || found.confirm) return;
    const ok = await reset.run(async () => {
      await customerAccountApi.resetPassword({ phone, otp, password });
      await refreshCustomerAccount();
    });
    if (ok) onDone();
  };

  if (!sent) {
    return (
      <form onSubmit={(e) => void submitPhone(e)} noValidate aria-label="Quên mật khẩu">
        <p className={s.lead}>Nhập số điện thoại đã đăng ký. Mã xác thực sẽ được gửi qua Zalo.</p>
        <TextField
          label="Số điện thoại"
          icon={PHONE}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={16}
          placeholder="09xxxxxxxx"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            setPhoneError('');
          }}
          error={phoneError}
        />
        {send.error && (
          <p className={s.formError} role="alert">
            {send.error}
          </p>
        )}
        <Button type="submit" fullWidth loading={send.pending}>
          Gửi mã xác thực
        </Button>
        <div className={s.links}>
          <button type="button" className={s.linkBtn} onClick={onBack}>
            ‹ Quay lại đăng nhập
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={(e) => void submitReset(e)} noValidate aria-label="Đặt lại mật khẩu">
      <OtpStep
        phone={normalizePhone(phone)}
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
      <PasswordField
        label="Mật khẩu mới"
        autoComplete="new-password"
        maxLength={72}
        value={password}
        onChange={(e) => {
          setPassword(e.target.value);
          setErrors((x) => ({ ...x, password: undefined }));
        }}
        error={errors.password}
        hint="Tối thiểu 8 ký tự, gồm cả chữ và số."
      />
      <PasswordField
        label="Nhập lại mật khẩu mới"
        autoComplete="new-password"
        maxLength={72}
        value={confirm}
        onChange={(e) => {
          setConfirm(e.target.value);
          setErrors((x) => ({ ...x, confirm: undefined }));
        }}
        error={errors.confirm}
      />
      {(reset.error || send.error) && (
        <p className={s.formError} role="alert">
          {reset.error ?? send.error}
        </p>
      )}
      <Button type="submit" fullWidth loading={reset.pending}>
        Đặt lại mật khẩu
      </Button>
      <div className={s.links}>
        <button type="button" className={s.linkBtn} onClick={() => setSent(false)}>
          ‹ Đổi số điện thoại
        </button>
      </div>
    </form>
  );
}
