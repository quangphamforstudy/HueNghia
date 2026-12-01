import { useId, useState } from 'react';
import type { FormEvent, InputHTMLAttributes, ReactNode } from 'react';
import { validatePassenger } from '@/entities/storefront';
import type { PassengerErrors, PassengerField, PassengerInput } from '@/entities/storefront';
import { Button, cx } from '@/shared/ui';
import { INFO, MAIL, PERSON, PHONE } from '@/shared/ui/icons';
import s from './BookingPage.module.css';

/** Bước 3 — thông tin liên hệ của người đặt. SĐT là khoá tra cứu vé sau này (ERD_KhachHang mục 9) nên bắt buộc. */
export function PassengerStep({ value, onChange, onBack, onNext }: { value: PassengerInput; onChange: (v: PassengerInput) => void; onBack: () => void; onNext: () => void }) {
  const uid = useId();
  const [errors, setErrors] = useState<PassengerErrors>({});
  const set = (k: PassengerField, v: string) => {
    onChange({ ...value, [k]: v });
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = validatePassenger(value);
    setErrors(found);
    const first = (['name', 'phone', 'email'] as const).find((k) => found[k]);
    if (first) return document.getElementById(`${uid}-${first}`)?.focus();
    onNext();
  };

  const field = (k: PassengerField, label: string, icon: ReactNode, props: InputHTMLAttributes<HTMLInputElement>, optional = false) => (
    <div className={s.field}>
      <label htmlFor={`${uid}-${k}`}>
        {label} {optional ? <span className={s.opt}>(không bắt buộc)</span> : <span className={s.req}>*</span>}
      </label>
      <div className={cx(s.inputWrap, errors[k] && s.inputBad)}>
        <span className={s.inputIcon}>{icon}</span>
        <input
          id={`${uid}-${k}`}
          value={value[k]}
          onChange={(e) => set(k, e.target.value)}
          aria-invalid={!!errors[k]}
          aria-describedby={errors[k] ? `${uid}-${k}-err` : undefined}
          {...props}
        />
      </div>
      {errors[k] && (
        <p id={`${uid}-${k}-err`} className={s.fieldError} role="alert">
          {errors[k]}
        </p>
      )}
    </div>
  );

  return (
    <form className={s.panel} onSubmit={submit} noValidate aria-labelledby="bk-pax">
      <h2 id="bk-pax" className={s.panelTitle}>
        Thông tin hành khách
      </h2>
      <div className={s.formGrid}>
        {field('name', 'Họ và tên', PERSON, { autoComplete: 'name', maxLength: 80, placeholder: 'Nguyễn Văn A' })}
        {field('phone', 'Số điện thoại', PHONE, { type: 'tel', inputMode: 'tel', autoComplete: 'tel', maxLength: 16, placeholder: '09xxxxxxxx' })}
      </div>
      {field('email', 'Email', MAIL, { type: 'email', autoComplete: 'email', maxLength: 120, placeholder: 'email@vidu.com' }, true)}
      {field('note', 'Ghi chú', INFO, { maxLength: 160, placeholder: 'Ví dụ: đón thêm 1 người tại…' }, true)}
      <p className={s.notice}>
        {INFO}
        <span>Bạn có thể tra cứu lại vé bằng mã vé và số điện thoại này ở mục “Tra cứu vé”.</span>
      </p>
      <div className={cx(s.actions, s.actionsSplit)}>
        <button type="button" className={s.ghostBtn} onClick={onBack}>
          Quay lại
        </button>
        <Button type="submit">Tiếp tục</Button>
      </div>
    </form>
  );
}
