import type { InputHTMLAttributes } from 'react';
import { dongToThousandText, thousandTextToDong } from '@/shared/lib/thousands';
import { cx } from '../AdminKit/AdminKit';
import styles from './ThousandField.module.css';

export type ThousandFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  /** Số tiền bằng ĐỒNG, dạng chuỗi như form đang giữ ("280000"; '' = trống). */
  value: string;
  /** Trả về số tiền bằng ĐỒNG ("280000"; '' khi xoá trắng) — code kiểm tra / gửi API giữ nguyên như ô nhập đồng. */
  onChange: (dong: string) => void;
  /** Cho nhập số âm (vd điều chỉnh công nợ giảm). */
  allowNegative?: boolean;
  /** Lớp của khung ngoài (độ rộng...). */
  wrapClassName?: string;
  /** Lớp của đuôi ".000đ" (vd ô giá vé chữ to màu đỏ ở panel Đặt vé). */
  suffixClassName?: string;
  /** Ô nhập co theo số đang gõ (đơn vị ch) thay vì rộng cố định — số dính liền đuôi ".000đ", không hở. */
  autoWidth?: boolean;
};

/**
 * Ô nhập tiền theo NGHÌN đồng: đuôi ".000đ" cố định, gõ "280" = 280.000đ, tự chèn dấu chấm ngăn nghìn (như ô Kết ca).
 * Chỉ nhập được số chẵn nghìn; bản ghi cũ không chẵn nghìn hiện phần lẻ sau dấu phẩy ("1.523,45") và giữ nguyên nếu không sửa ô.
 */
export function ThousandField({
  value,
  onChange,
  allowNegative = false,
  wrapClassName,
  suffixClassName,
  autoWidth = false,
  className,
  placeholder = '0',
  style,
  ...rest
}: ThousandFieldProps) {
  const text = dongToThousandText(value);
  const width = autoWidth ? { width: `${Math.max(text.length || placeholder.length, 1) + 0.5}ch` } : undefined;
  return (
    <div className={cx(styles.wrap, wrapClassName)}>
      <input
        {...rest}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        className={cx(styles.input, className)}
        style={width ? { ...style, ...width } : style}
        value={text}
        onChange={(e) => onChange(thousandTextToDong(e.target.value, allowNegative))}
      />
      <span className={cx(styles.suffix, suffixClassName)} aria-hidden="true">
        .000đ
      </span>
    </div>
  );
}
