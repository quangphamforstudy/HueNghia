import { useState } from 'react';
import s from './TransshipPage.module.css';

const COMPLETE = /^(\d{2}):(\d{2})$/;
const valid = (v: string) => {
  const m = COMPLETE.exec(v);
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
};

/** Ô gõ giờ 24h "HH:mm": tự chèn dấu ":" khi gõ, chỉ báo lên ngoài khi trống hoặc đủ giờ hợp lệ; gõ dở rồi rời ô thì "8" → "08:00", còn lại trả về giá trị cũ. */
function TimeText({ id, value, label, onChange }: { id?: string; value: string; label: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null); // null = không đang gõ, hiện giá trị đã lưu
  const type = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    const text = digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
    setDraft(text);
    if (text === '') onChange('');
    else if (valid(text)) onChange(text);
  };
  const leave = () => {
    if (draft != null && /^\d{1,2}$/.test(draft) && valid(`${draft.padStart(2, '0')}:00`)) onChange(`${draft.padStart(2, '0')}:00`);
    setDraft(null);
  };
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="--:--"
      maxLength={5}
      aria-label={label}
      className={s.timeText}
      value={draft ?? value}
      onChange={(e) => type(e.target.value)}
      onBlur={leave}
    />
  );
}

/**
 * Ô lọc khung giờ tự chọn, gọn một hàng: "Từ" – "Đến" (24 giờ, gõ HH:mm). Để trống một đầu = không giới hạn đầu đó; xóa trắng cả hai = hiện tất cả giờ.
 * Nhận `id` từ FilterField để bấm nhãn "Khung giờ" focus vào ô đầu tiên.
 */
export function TimeRangeField({ id, from, to, onChange }: { id?: string; from: string; to: string; onChange: (from: string, to: string) => void }) {
  return (
    <div className={s.timeRange}>
      <TimeText id={id} label="Từ giờ" value={from} onChange={(v) => onChange(v, to)} />
      <span className={s.timeArrow} aria-hidden="true">
        –
      </span>
      <TimeText label="Đến giờ" value={to} onChange={(v) => onChange(from, v)} />
    </div>
  );
}
