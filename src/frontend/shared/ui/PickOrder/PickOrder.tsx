import { CHEVRON_DOWN, CHEVRON_UP } from '../icons';
import s from './PickOrder.module.css';

/** Số thứ tự tròn hiện trên ô đã tick (thứ tự tick = thứ tự đi). */
export function OrderBadge({ n }: { n: number }) {
  return (
    <span className={s.badge} aria-label={`Thứ tự ${n}`}>
      {n}
    </span>
  );
}

/**
 * Dòng "Thứ tự đi: ① A → ② B → …" dưới danh sách ô tick, mỗi mục có ▲▼ để đổi chỗ — để sửa thứ tự mà không phải bỏ tick rồi tick lại.
 * `ids` là mảng đã chọn theo đúng thứ tự (thứ tự tick); `onChange` trả mảng mới.
 */
export function PickOrderList({
  ids,
  nameOf,
  onChange,
  readOnly = false,
  label = 'Thứ tự đi',
}: {
  ids: number[];
  nameOf: (id: number) => string;
  onChange: (ids: number[]) => void;
  readOnly?: boolean;
  label?: string;
}) {
  if (!ids.length) return null;
  const move = (i: number, d: -1 | 1) => {
    const next = [...ids];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  return (
    <div className={s.wrap}>
      <span className={s.label}>{label}:</span>
      <ol className={s.list}>
        {ids.map((id, i) => (
          <li key={id} className={s.item}>
            <OrderBadge n={i + 1} />
            <span className={s.name} title={nameOf(id)}>
              {nameOf(id)}
            </span>
            {!readOnly && ids.length > 1 && (
              <span className={s.btns}>
                <button type="button" className={s.btn} aria-label={`Đưa ${nameOf(id)} lên trước`} disabled={i === 0} onClick={() => move(i, -1)}>
                  {CHEVRON_UP}
                </button>
                <button type="button" className={s.btn} aria-label={`Đưa ${nameOf(id)} xuống sau`} disabled={i === ids.length - 1} onClick={() => move(i, 1)}>
                  {CHEVRON_DOWN}
                </button>
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
