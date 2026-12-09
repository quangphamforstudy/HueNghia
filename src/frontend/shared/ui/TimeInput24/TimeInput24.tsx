import s from './TimeInput24.module.css';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export interface TimeInput24Props {
  id?: string;
  /** "HH:mm" (24 giờ) hoặc rỗng. */
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}

/**
 * Ô giờ 24 giờ (00:00 – 23:59), không AM/PM — `<input type="time">` hiện AM/PM theo locale trình duyệt nên không dùng.
 * Hai ô chọn giờ / phút; chọn một ô khi ô kia còn trống thì ô kia lấy "00". Giá trị trả ra luôn là "HH:mm".
 */
export function TimeInput24({ id, value, onChange, disabled, invalid, describedBy }: TimeInput24Props) {
  const [h = '', m = ''] = /^\d{2}:\d{2}$/.test(value) ? value.split(':') : [];
  const aria = { 'aria-invalid': invalid || undefined, 'aria-describedby': describedBy };
  return (
    <div className={s.wrap}>
      <select id={id} aria-label="Giờ" value={h} disabled={disabled} onChange={(e) => onChange(`${e.target.value}:${m || '00'}`)} {...aria}>
        <option value="" disabled hidden>
          --
        </option>
        {HOURS.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      <span className={s.sep} aria-hidden="true">
        :
      </span>
      <select aria-label="Phút" value={m} disabled={disabled} onChange={(e) => onChange(`${h || '00'}:${e.target.value}`)} {...aria}>
        <option value="" disabled hidden>
          --
        </option>
        {MINUTES.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </div>
  );
}
