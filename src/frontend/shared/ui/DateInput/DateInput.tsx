import { useRef, useState } from 'react';
import type { ChangeEvent, InputHTMLAttributes } from 'react';
import { formatDate } from '@/shared/lib/format';
import { CALENDAR } from '../icons';
import styles from './DateInput.module.css';

export type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'className'> & {
  /** YYYY-MM-DD ('' = trống) — giống <input type="date">. */
  value: string;
  /** Giống <input type="date">: `e.target.value` là YYYY-MM-DD ('' khi xóa). */
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  min?: string;
  max?: string;
  /** Class cho khung ngoài (để căn flex/độ rộng). */
  className?: string;
};

/** "dd/mm/yyyy" hoặc "yyyy-mm-dd" → "yyyy-mm-dd"; sai định dạng / ngày không có thật → null. */
export function parseDateInput(text: string): string | null {
  const s = text.trim();
  let out: string;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (iso) out = s;
  else if (vn) out = `${vn[3]}-${vn[2].padStart(2, '0')}-${vn[1].padStart(2, '0')}`;
  else return null;
  const dt = new Date(`${out}T00:00:00Z`);
  return Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== out ? null : out;
}

const show = (iso: string) => (iso ? formatDate(iso) : '');

/** Tự chèn "/" khi gõ số: 02112026 → 02/11/2026. */
function mask(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d;
}

/**
 * Ô ngày luôn hiện / nhập dạng dd/mm/yyyy (ô <input type="date"> của trình duyệt hiện theo ngôn ngữ máy, thường là mm/dd/yyyy).
 * Giá trị ra vào vẫn là YYYY-MM-DD; nút lịch mở bộ chọn ngày của trình duyệt.
 */
export function DateInput({ value, onChange, min, max, disabled, className, onBlur, ...rest }: DateInputProps) {
  const [text, setText] = useState(show(value));
  const picker = useRef<HTMLInputElement>(null);

  // Giá trị từ ngoài đổi (chọn trên lịch, nút Đặt lại...) → hiện lại theo giá trị mới, trừ khi chữ đang gõ đã đúng ngày đó.
  // Làm ngay lúc render (so với giá trị lần trước) thay vì trong effect: không vẽ thêm một lượt với chữ cũ.
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (!(parseDateInput(text) === value || (text === '' && !value))) setText(show(value));
  }

  const emit = (iso: string) => onChange({ target: { value: iso }, currentTarget: { value: iso } } as unknown as ChangeEvent<HTMLInputElement>);
  const inRange = (iso: string) => (!min || iso >= min) && (!max || iso <= max);

  const type = (raw: string) => {
    const t = mask(raw);
    setText(t);
    if (t === '') return emit('');
    const iso = parseDateInput(t);
    if (iso && inRange(iso)) emit(iso);
  };

  return (
    <span className={`${styles.box} ${className ?? ''}`}>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        autoComplete="off"
        disabled={disabled}
        value={text}
        onChange={(e) => type(e.target.value)}
        onBlur={(e) => {
          setText(show(value)); // bỏ phần gõ dở / ngoài khoảng cho phép
          onBlur?.(e);
        }}
      />
      <button
        type="button"
        className={styles.btn}
        tabIndex={-1}
        aria-label="Chọn ngày từ lịch"
        disabled={disabled}
        onClick={() => picker.current?.showPicker?.()}
      >
        {CALENDAR}
      </button>
      <input
        ref={picker}
        type="date"
        className={styles.native}
        tabIndex={-1}
        aria-hidden
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => emit(e.target.value)}
      />
    </span>
  );
}
