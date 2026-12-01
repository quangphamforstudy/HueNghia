import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { InputHTMLAttributes, KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import styles from './SuggestInput.module.css';

/** Bỏ dấu + chữ thường để lọc gợi ý ("bay hien" khớp "Bảy Hiền"). */
const fold = (s: string) =>
  s
    .toLowerCase() // trước khi bỏ dấu: "Đ" hoa không tách dấu được, phải thành "đ" rồi mới đổi sang "d"
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd');

interface Pos {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

export interface SuggestInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'role' | 'autoComplete'> {
  value: string;
  /** Chữ trong ô thay đổi (gõ hoặc chọn). */
  onChange: (text: string) => void;
  /** Danh sách gợi ý; ô vẫn nhập tự do được (không chọn thì giữ chữ đã gõ). */
  options: readonly string[];
  /** Chỉ gọi khi người dùng CHỌN một gợi ý (không gọi khi gõ). */
  onPick?: (text: string) => void;
  emptyMessage?: string;
  /** Bề rộng tối thiểu (px) của danh sách khi ô hẹp mà dòng gợi ý dài (vd ô SĐT). Mặc định = bề rộng ô. */
  listMinWidth?: number;
}

/**
 * Ô nhập có danh sách gợi ý tìm kiếm (combobox) — thay `<input list>` + `<datalist>` của trình duyệt (kiểu hiển thị mỗi trình duyệt một khác,
 * không có "không tìm thấy", không điều khiển bằng phím ổn định) theo `initDatalistCombobox` của bản cũ: bấm vào ô thì bôi đen chữ và mở cả danh sách,
 * gõ thì lọc (không phân biệt dấu / hoa thường), ↑ ↓ Enter Esc điều khiển, danh sách vẽ qua portal để không bị khung cuộn của panel cắt.
 * Vẫn là một `<input>` thường nên kiểu dáng ô do trang quyết (className); KHÔNG ép chọn từ danh sách (giữ gõ tự do, ERD_DatVe C29).
 */
export function SuggestInput({
  value,
  onChange,
  options,
  onPick,
  emptyMessage = 'Không tìm thấy',
  listMinWidth,
  onFocus,
  onBlur,
  onKeyDown,
  ...rest
}: SuggestInputProps) {
  const listId = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<Pos | null>(null);
  // Vừa bấm chọn xong thì focus vẫn ở ô: không để lượt focus kế tiếp mở lại danh sách.
  const justPicked = useRef(false);

  const q = fold(value.trim());
  // Ô đang giữ đúng một lựa chọn (vd trạm đi điền sẵn) thì mở ra vẫn hiện ĐỦ danh sách để đổi — lọc theo chữ chỉ khi đang gõ dở.
  const exact = options.some((o) => fold(o) === q);
  const shown = options.filter((o) => !q || exact || fold(o).includes(q));

  const place = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    setPos(
      below < 140 && r.top > below
        ? { left: r.left, width: Math.max(r.width, listMinWidth ?? 0), bottom: window.innerHeight - r.top + 4, maxHeight: Math.max(120, r.top - 12) }
        : { left: r.left, width: Math.max(r.width, listMinWidth ?? 0), top: r.bottom + 4, maxHeight: Math.max(120, below) },
    );
  }, [listMinWidth]);
  const show = () => {
    place();
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const pick = (text: string) => {
    justPicked.current = true;
    onChange(text);
    onPick?.(text);
    close();
  };

  // autoFocus mở danh sách ngay lúc mount, khi ref chưa gắn nên place() bỏ qua → open = true mà pos = null (không vẽ gì): đặt vị trí lại sau commit.
  useEffect(() => {
    if (open && !pos) place();
  }, [open, pos, place]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, place]);

  const keyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show();
      if (shown.length) setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % shown.length : (i - 1 + shown.length) % shown.length));
    } else if (e.key === 'Enter') {
      if (open && active >= 0 && shown[active]) {
        e.preventDefault(); // không gửi form khi chỉ chọn gợi ý
        pick(shown[active]);
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation(); // đóng danh sách chứ không đóng cả panel
      close();
    } else if (e.key === 'Tab') close();
  };

  return (
    <>
      <input
        {...rest}
        ref={ref}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setActive(-1);
          if (!open) show();
        }}
        onFocus={(e) => {
          onFocus?.(e);
          if (justPicked.current) {
            justPicked.current = false;
            return;
          }
          e.currentTarget.select();
          show();
        }}
        onClick={() => !open && show()}
        onBlur={(e) => {
          onBlur?.(e);
          close();
        }}
        onKeyDown={keyDown}
      />
      {open &&
        pos &&
        createPortal(
          <div id={listId} role="listbox" className={styles.list} style={pos}>
            {shown.length ? (
              shown.map((o, i) => (
                <div
                  key={o}
                  role="option"
                  aria-selected={o === value}
                  className={i === active ? `${styles.option} ${styles.optionOn}` : styles.option}
                  onMouseDown={(e) => {
                    e.preventDefault(); // giữ focus ở ô để blur không đóng danh sách trước khi chọn
                    pick(o);
                  }}
                >
                  {o}
                </div>
              ))
            ) : (
              <div className={styles.empty}>{emptyMessage}</div>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
