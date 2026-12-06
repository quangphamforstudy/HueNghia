import { useId, useState } from 'react';
import type { FormEvent, InputHTMLAttributes, ReactNode } from 'react';
import { storefrontQueries, validatePassenger } from '@/entities/storefront';
import type { PassengerErrors, PassengerField, PassengerInput, ShuttleOption } from '@/entities/storefront';
import { useQuery } from '@/shared/api';
import { Button, SuggestInput, cx } from '@/shared/ui';
import { ARROW_RIGHT, INFO, MAIL, PERSON, PHONE } from '@/shared/ui/icons';
import type { Choice } from './flow';
import s from './BookingPage.module.css';

/**
 * Ô chọn MỘT điểm trung chuyển từ danh sách có sẵn của chuyến (combobox tìm kiếm, bỏ dấu / hoa thường). Không cho nhập tự do: rời ô mà chữ không khớp
 * điểm nào thì trả về lựa chọn cũ; xoá trống = không dùng trung chuyển.
 */
function ShuttleField({
  label,
  icon,
  options,
  selected,
  onSelect,
}: {
  label: string;
  icon: ReactNode;
  options: readonly ShuttleOption[];
  selected: ShuttleOption | null;
  onSelect: (v: ShuttleOption | null) => void;
}) {
  const id = useId();
  const labelOf = (o: ShuttleOption) => o.name;
  const byLabel = new Map(options.map((o) => [labelOf(o), o]));
  const [text, setText] = useState(selected ? labelOf(selected) : '');
  if (options.length === 0) return null;
  const settle = () => {
    const hit = byLabel.get(text);
    if (hit) onSelect(hit);
    else if (!text.trim()) onSelect(null);
    else setText(selected ? labelOf(selected) : '');
  };
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label} <span className={s.opt}>(không bắt buộc)</span>
      </label>
      <div className={s.inputWrap}>
        <span className={s.inputIcon}>{icon}</span>
        <SuggestInput
          id={id}
          value={text}
          onChange={setText}
          options={[...byLabel.keys()]}
          onPick={(t) => onSelect(byLabel.get(t) ?? null)}
          onBlur={settle}
          placeholder="Không cần · gõ để tìm điểm"
          emptyMessage="Không có điểm phù hợp"
        />
      </div>
    </div>
  );
}

/** Trung chuyển đón / trả (tuỳ chọn). Chuyến không có điểm trung chuyển (hoặc lỗi tải) thì ẩn cả khối — không chặn việc đặt vé. */
function ShuttlePicker({ choice, onShuttle }: { choice: Choice; onShuttle: (v: Partial<Pick<Choice, 'shuttlePickup' | 'shuttleDropoff'>>) => void }) {
  const { trip, pickup, dropoff, shuttlePickup, shuttleDropoff } = choice;
  const res = useQuery(storefrontQueries.tripShuttles(trip?.id ?? 0, pickup?.id ?? 0, dropoff?.id ?? 0));
  if (!trip || !pickup || !dropoff || res.status !== 'success') return null;
  const { pickups, dropoffs } = res.data;
  if (pickups.length === 0 && dropoffs.length === 0) return null;
  return (
    <div className={s.formGrid}>
      <ShuttleField label="Trung chuyển đón" icon={ARROW_RIGHT} options={pickups} selected={shuttlePickup} onSelect={(v) => onShuttle({ shuttlePickup: v })} />
      <ShuttleField label="Trung chuyển trả" icon={ARROW_RIGHT} options={dropoffs} selected={shuttleDropoff} onSelect={(v) => onShuttle({ shuttleDropoff: v })} />
    </div>
  );
}

/**
 * Bước 3 — thông tin hành khách. SĐT là số của tài khoản đang đăng nhập (đã xác minh bằng OTP, nhận vé qua Zalo) nên chỉ đọc; họ tên có thể sửa
 * (mua cho người khác thì đổi tên hành khách). Phải đăng nhập mới vào được bước này (cổng ở trang cha).
 */
export function PassengerStep({
  value,
  choice,
  onChange,
  onShuttle,
  onBack,
  onNext,
}: {
  value: PassengerInput;
  choice: Choice;
  onChange: (v: PassengerInput) => void;
  onShuttle: (v: Partial<Pick<Choice, 'shuttlePickup' | 'shuttleDropoff'>>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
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

  const field = (k: PassengerField, label: string, icon: ReactNode, props: InputHTMLAttributes<HTMLInputElement>, optional = false, hint?: string) => (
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
      {errors[k] ? (
        <p id={`${uid}-${k}-err`} className={s.fieldError} role="alert">
          {errors[k]}
        </p>
      ) : (
        hint && <p className={s.fieldNote}>{hint}</p>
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
        {field('phone', 'Số điện thoại (Zalo)', PHONE, { type: 'tel', inputMode: 'tel', maxLength: 16, readOnly: true }, false, 'Số của tài khoản — vé gửi qua Zalo tới số này.')}
      </div>
      <ShuttlePicker choice={choice} onShuttle={onShuttle} />
      {field('email', 'Email', MAIL, { type: 'email', autoComplete: 'email', maxLength: 120, placeholder: 'email@vidu.com' }, true)}
      {field('note', 'Ghi chú', INFO, { maxLength: 160, placeholder: 'Ví dụ: đón thêm 1 người tại…' }, true)}
      <p className={s.notice}>
        {INFO}
        <span>Vé đã thanh toán được gửi qua Zalo và lưu ở mục “Vé của tôi” trong tài khoản của bạn.</span>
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
