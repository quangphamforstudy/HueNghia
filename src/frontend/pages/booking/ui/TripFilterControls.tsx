import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toLocalDateStr, useNow } from '@/shared/lib';
import { cx } from '@/shared/ui';
import { CHEVRON_DOWN, CHEVRON_LEFT, CHEVRON_RIGHT, CLOCK } from '@/shared/ui/icons';
import s from './BookingPage.module.css';

/** Giá trị "tất cả" của các ô chọn Zone 1. */
export const ALL = '';

/** Các ô điều khiển của Zone 1 danh sách phơi: ô chọn có gõ lọc (Combo), lịch chọn ngày (CalendarPop), lọc khung giờ (HourFilter). */

/** Đóng popover khi bấm ra ngoài phần tử `ref`. */
export function useOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, close]);
  return ref;
}

/** Ô chọn có gõ lọc (combo-input + dropdown-panel của Zone 1 bản cũ). */
export function Combo({
  label,
  value,
  options,
  allLabel,
  onChange,
  extra,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  allLabel: string;
  onChange: (v: string) => void;
  extra?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [kw, setKw] = useState<string | null>(null);
  const ref = useOutside(open, () => {
    setOpen(false);
    setKw(null);
  });
  const all = [{ value: ALL, label: allLabel }, ...options];
  const current = all.find((o) => o.value === value)?.label ?? allLabel;
  const shown = kw ? all.filter((o) => o.label.toLowerCase().includes(kw.toLowerCase())) : all;
  const id = `z1-${label}`;
  return (
    <div className={s.field} ref={ref}>
      {extra ? (
        <div className={s.fieldLabelRow}>
          <label className={s.fieldLabel} htmlFor={id}>
            {label}
          </label>
          {extra}
        </div>
      ) : (
        <label className={s.fieldLabel} htmlFor={id}>
          {label}
        </label>
      )}
      <div className={s.combo}>
        <input
          id={id}
          autoComplete="off"
          value={kw ?? current}
          placeholder={`Tìm ${label.toLowerCase()}...`}
          onFocus={(e) => {
            setOpen(true);
            e.currentTarget.select();
          }}
          onChange={(e) => {
            setKw(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setKw(null);
            }
            if (e.key === 'Enter' && shown[0]) {
              e.preventDefault();
              onChange(shown[0].value);
              setOpen(false);
              setKw(null);
            }
          }}
        />
        {CHEVRON_DOWN}
      </div>
      {open && (
        <div className={s.dropdown} role="listbox">
          {shown.length ? (
            shown.map((o) => (
              <button
                key={o.value || 'all'}
                type="button"
                role="option"
                aria-selected={o.value === value}
                className={cx(s.dropItem, o.value === value && s.dropItemOn)}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                  setKw(null);
                }}
              >
                <span>{o.label}</span>
                {o.value === value && <span>✓</span>}
              </button>
            ))
          ) : (
            <div className={s.dropEmpty}>Không tìm thấy</div>
          )}
        </div>
      )}
    </div>
  );
}

const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/** Lịch chọn ngày (renderCalendar của bản cũ, bỏ âm lịch). */
export function CalendarPop({ value, onPick }: { value: string; onPick: (d: string) => void }) {
  const today = toLocalDateStr(useNow());
  const [month, setMonth] = useState(() => {
    const [y, m] = value.split('-').map(Number);
    return new Date(y, m - 1, 1);
  });
  const y = month.getFullYear();
  const m = month.getMonth();
  const lead = (new Date(y, m, 1).getDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => new Date(y, m, i - lead + 1));
  return (
    <div className={s.calendar} role="dialog" aria-label="Chọn ngày">
      <div className={s.calHead}>
        <button type="button" className={s.calNav} aria-label="Tháng trước" onClick={() => setMonth(new Date(y, m - 1, 1))}>
          {CHEVRON_LEFT}
        </button>
        <b>
          Tháng {m + 1}, {y}
        </b>
        <span style={{ display: 'flex', gap: 4 }}>
          <button type="button" className={s.calToday} onClick={() => onPick(today)}>
            Hôm nay
          </button>
          <button type="button" className={s.calNav} aria-label="Tháng sau" onClick={() => setMonth(new Date(y, m + 1, 1))}>
            {CHEVRON_RIGHT}
          </button>
        </span>
      </div>
      <div className={s.calGrid}>
        {DOW.map((d) => (
          <div key={d} className={s.calDow}>
            {d}
          </div>
        ))}
        {cells.map((d) => {
          const iso = toLocalDateStr(d);
          return (
            <button
              key={iso}
              type="button"
              className={cx(s.calDay, d.getMonth() !== m && s.calMuted, iso === today && s.calIsToday, iso === value && s.calPicked)}
              onClick={() => onPick(iso)}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function HourFilter({ value, hours, onChange }: { value: number | null; hours: Set<number>; onChange: (h: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useOutside(open, () => setOpen(false));
  const col = (title: string, from: number) => (
    <div>
      <div className={s.hourColTitle}>{title}</div>
      <div className={s.hourCol}>
        {Array.from({ length: 12 }, (_, i) => from + i).map((h) => (
          <button
            key={h}
            type="button"
            className={cx(s.hourBtn, value === h && s.hourBtnOn)}
            disabled={!hours.has(h)}
            onClick={() => {
              onChange(h);
              setOpen(false);
            }}
          >
            {String(h).padStart(2, '0')}:00
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className={s.field} ref={ref}>
      <span className={s.fieldLabel}>Khung giờ</span>
      <button type="button" className={s.filterBtn} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {CLOCK}
        <span>{value == null ? 'Tất cả các giờ' : `${String(value).padStart(2, '0')}:00 – ${String(value).padStart(2, '0')}:59`}</span>
        {CHEVRON_DOWN}
      </button>
      {open && (
        <div className={s.hourPop}>
          <button
            type="button"
            className={s.hourAll}
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            Tất cả các giờ
          </button>
          <div className={s.hourCols}>
            {col('Sáng', 0)}
            {col('Chiều', 12)}
          </div>
        </div>
      )}
    </div>
  );
}
