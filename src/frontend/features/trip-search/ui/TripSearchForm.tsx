import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import { isBookableDate } from '@/entities/storefront';
import type { RegionOption, TripSearch } from '@/entities/storefront';
import { toLocalDateStr } from '@/shared/lib';
import { Button, cx, DateInput } from '@/shared/ui';
import { PIN, SEARCH, SWAP } from '@/shared/ui/icons';
import s from './TripSearchForm.module.css';

/**
 * Form "Điểm đi / Điểm đến / Ngày đi" của khách (ERD_KhachHang mục 5: chọn tỉnh đi / đến = region → direction). Dùng ở trang chủ (khối lớn) và
 * ở đầu trang đặt vé (gọn, để đổi ngày / chiều mà không về trang chủ). Chỉ kiểm sớm ở giao diện; hướng không có chuyến thì trang đặt vé báo "không có".
 */
export function TripSearchForm({
  regions,
  initial,
  onSubmit,
  submitLabel = 'Tìm chuyến xe',
  compact = false,
}: {
  regions: RegionOption[];
  initial?: Partial<TripSearch>;
  onSubmit: (search: TripSearch) => void;
  submitLabel?: string;
  /** Gọn một hàng — dùng trên trang đặt vé. */
  compact?: boolean;
}) {
  const uid = useId();
  const today = toLocalDateStr(Date.now());
  const [from, setFrom] = useState(String(initial?.fromRegionId ?? regions[0]?.id ?? ''));
  const [to, setTo] = useState(String(initial?.toRegionId ?? regions[1]?.id ?? ''));
  const [date, setDate] = useState(initial?.date && isBookableDate(initial.date, today) ? initial.date : today);
  const [error, setError] = useState('');

  const swap = () => {
    setFrom(to);
    setTo(from);
    setError('');
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!from || !to) return setError('Vui lòng chọn điểm đi và điểm đến.');
    if (from === to) return setError('Điểm đi và điểm đến phải khác nhau.');
    if (!isBookableDate(date, today)) return setError('Vui lòng chọn ngày đi từ hôm nay trở đi.');
    setError('');
    onSubmit({ fromRegionId: Number(from), toRegionId: Number(to), date });
  };

  const select = (id: string, value: string, onChange: (v: string) => void) => (
    <div className={s.wrap}>
      <span className={s.icon}>{PIN}</span>
      <select
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setError('');
        }}
        aria-invalid={!!error && from === to}
      >
        {regions.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <form className={cx(s.card, compact && s.compact)} onSubmit={submit} noValidate aria-label="Tìm chuyến xe">
      <div className={s.grid}>
        <div className={s.field}>
          <label htmlFor={`${uid}-from`}>Điểm đi</label>
          {select(`${uid}-from`, from, setFrom)}
        </div>
        <button type="button" className={s.swap} onClick={swap} aria-label="Đổi chiều đi và đến">
          {SWAP}
        </button>
        <div className={s.field}>
          <label htmlFor={`${uid}-to`}>Điểm đến</label>
          {select(`${uid}-to`, to, setTo)}
        </div>
        <div className={s.field}>
          <label htmlFor={`${uid}-date`}>Ngày đi</label>
          <DateInput
            id={`${uid}-date`}
            className={s.date}
            value={date}
            min={today}
            onChange={(e) => {
              setDate(e.target.value);
              setError('');
            }}
          />
        </div>
        <Button type="submit" className={s.submit}>
          {SEARCH}
          {submitLabel}
        </Button>
      </div>
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
