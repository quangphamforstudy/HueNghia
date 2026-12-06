import { cleanOtp, OTP_LENGTH } from '@/entities/customer-account';
import { SHIELD } from '@/shared/ui/icons';
import { TextField } from './fields';
import s from './auth.module.css';

/**
 * Ô nhập mã OTP gửi qua Zalo + nút gửi lại (có đếm ngược). `phone` là SĐT đã chuẩn hoá để hiển thị. Gửi lại / lỗi do form cha xử lý.
 */
export function OtpStep({
  phone,
  value,
  error,
  cooldownLeft,
  resending,
  onChange,
  onResend,
}: {
  phone: string;
  value: string;
  error?: string;
  cooldownLeft: number;
  resending: boolean;
  onChange: (v: string) => void;
  onResend: () => void;
}) {
  return (
    <>
      <p className={s.lead}>
        Mã xác thực gồm {OTP_LENGTH} số đã gửi qua <b>Zalo</b> tới số <b className={s.nowrap}>{phone}</b>.
      </p>
      <TextField
        label="Mã xác thực"
        icon={SHIELD}
        value={value}
        onChange={(e) => onChange(cleanOtp(e.target.value))}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={OTP_LENGTH + 2}
        placeholder="______"
        error={error}
        autoFocus
      />
      <div className={s.resend}>
        <span>Chưa nhận được mã?</span>
        <button type="button" className={s.linkBtn} onClick={onResend} disabled={cooldownLeft > 0 || resending}>
          {cooldownLeft > 0 ? `Gửi lại sau ${cooldownLeft}s` : 'Gửi lại mã'}
        </button>
      </div>
    </>
  );
}
