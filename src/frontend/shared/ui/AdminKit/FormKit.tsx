import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { QueryState } from '@/shared/api';
import { useAction } from '@/shared/api';
import { AdminModal, cx } from './AdminKit';
import styles from './AdminKit.module.css';

/* Các thành phần form/bảng port từ source cũ (admin.css + admin-search-select.js) dùng cho nhóm "Thiết lập vận tải". */

/* ---------------- Biểu tượng tiêu đề modal ---------------- */
const iconProps = {
  className: styles.modalTitleIcon,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

/** Bút chì — modal tạo/sửa danh mục (Loại xe…). */
export const EDIT_ICON = (
  <svg {...iconProps}>
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
);

/** Lưới ô — modal sơ đồ ghế. */
export const LAYOUT_ICON = (
  <svg {...iconProps}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 9h18" />
    <path d="M9 21V9" />
  </svg>
);

/* ---------------- Nhãn trạng thái có chấm (status-badge) ---------------- */
export function StatusBadge({ tone, children }: { tone: 'on' | 'off'; children: ReactNode }) {
  return (
    <span className={cx(styles.statusBadge, tone === 'on' ? styles.statusCreate : styles.statusDelete)}>
      <span className={styles.statusDot} />
      {children}
    </span>
  );
}

/* ---------------- Thông báo khi dữ liệu liên quan không tải được ---------------- */
export interface RelatedQuery {
  label: string;
  state: QueryState<unknown>;
  reload: () => void;
}

/**
 * Dải cảnh báo cho các truy vấn PHỤ của một màn (danh sách chính vẫn có StateRows riêng). Truy vấn phụ lỗi thì
 * thao tác phụ thuộc vào nó (kiểm tra đang dùng, tính số ghế...) không được chạy với dữ liệu rỗng giả.
 */
export function QueryNotice({ queries }: { queries: RelatedQuery[] }) {
  const rows = queries.flatMap((q) => (q.state.status === 'error' ? [{ label: q.label, message: q.state.message, reload: q.reload }] : []));
  if (!rows.length) return null;
  return (
    <div role="alert" className={styles.queryNotice}>
      {rows.map((r) => (
        <div key={r.label} className={styles.queryNoticeRow}>
          <span>
            Không tải được {r.label}: {r.message}
          </span>
          <button type="button" className={cx(styles.btn, styles.btnSm)} onClick={r.reload}>
            Thử lại
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Chú thích khi rê chuột ---------------- */
/**
 * Thông tin phụ CHỈ hiện khi rê chuột (theo thiết kế ERD: lý do khoá, ngày nghỉ, hạn bằng lái) nhưng vẫn xem được bằng bàn phím,
 * chạm và trình đọc màn hình — thay cho thuộc tính `title` (chỉ chuột mới thấy). Ô focus được; hover / focus thì hiện chú thích.
 */
export function HoverHint({ hint, children }: { hint?: string; children: ReactNode }) {
  const id = useId();
  if (!hint) return <>{children}</>;
  return (
    <span className={styles.hoverHint} tabIndex={0} aria-describedby={id}>
      {children}
      <span id={id} role="tooltip" className={styles.hoverHintTip}>
        {hint}
      </span>
    </span>
  );
}

/* ---------------- Nhóm trường trong modal ---------------- */
/** Dòng nhãn nhóm viết hoa nhỏ ("THÔNG TIN GHẾ", "TRẠNG THÁI"). */
export function FormSection({ children, spaced = false }: { children: ReactNode; spaced?: boolean }) {
  return (
    <div className={styles.formSection} style={spaced ? { marginTop: 18 } : undefined}>
      {children}
    </div>
  );
}

/** Khung chứa các cặp Có/Không (form-toggle-grid). */
export function ToggleGrid({ columns = 2, children }: { columns?: 2 | 3; children: ReactNode }) {
  return <div className={cx(styles.toggleGrid, columns === 3 && styles.toggleGrid3)}>{children}</div>;
}

/** Cặp radio "Có / Không" (radio-inline). */
export function YesNoRadio({ name, label, value, onChange }: { name: string; label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className={styles.fld} role="radiogroup" aria-label={label}>
      <label>{label}</label>
      <div className={styles.radioInline}>
        <label>
          <input type="radio" name={name} checked={value} onChange={() => onChange(true)} /> Có
        </label>
        <label>
          <input type="radio" name={name} checked={!value} onChange={() => onChange(false)} /> Không
        </label>
      </div>
    </div>
  );
}

/* ---------------- Footer phân trang (admin-table-footer) ---------------- */
type PageItem = number | 'gap-l' | 'gap-r';

/** Dãy số trang như renderVehicleSeatPagination() cũ: ≤7 trang hiện hết, nhiều hơn thì 1 … cur-1..cur+1 … n. */
function pageItems(cur: number, pages: number): PageItem[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const from = Math.max(2, cur - 1);
  const to = Math.min(pages - 1, cur + 1);
  const mid = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return [1, ...(cur > 3 ? (['gap-l'] as const) : []), ...mid, ...(cur < pages - 2 ? (['gap-r'] as const) : []), pages];
}

/** "15 ▾  Hiển thị a đến b của n mục" + Trước / số trang / Tiếp. */
export function TableFooter({
  page,
  pageSize,
  total,
  pageSizes = [10, 15, 25, 50],
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  pageSizes?: number[];
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(page, pages);
  const from = total ? (cur - 1) * pageSize + 1 : 0;
  const to = Math.min(cur * pageSize, total);
  return (
    <div className={styles.tableFooter}>
      <div className={styles.tableFooterLeft}>
        <select className={styles.pageSize} value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} aria-label="Số dòng mỗi trang">
          {pageSizes.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className={styles.pageInfo}>
          Hiển thị {from} đến {to} của {total} mục
        </span>
      </div>
      <nav className={styles.pageNav} aria-label="Phân trang">
        <button type="button" className={styles.pageBtn} disabled={cur <= 1} onClick={() => onPage(cur - 1)}>
          Trước
        </button>
        {pageItems(cur, pages).map((n) =>
          typeof n === 'string' ? (
            <span key={n} className={styles.pageEllipsis}>
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              className={cx(styles.pageBtn, n === cur && styles.pageBtnActive)}
              aria-current={n === cur ? 'page' : undefined}
              onClick={() => n !== cur && onPage(n)}
            >
              {n}
            </button>
          ),
        )}
        <button type="button" className={styles.pageBtn} disabled={cur >= pages} onClick={() => onPage(cur + 1)}>
          Tiếp
        </button>
      </nav>
    </div>
  );
}

/* ---------------- Ô chọn có tìm kiếm (thay <select>) ---------------- */
export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

interface DropdownPos {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

/**
 * Như admin-search-select.js của source cũ: mọi ô chọn là 1 ô nhập — bấm để mở danh sách, gõ để lọc,
 * ↑/↓ + Enter hoặc bấm để chọn, Esc/Tab/bấm ra ngoài để đóng. Danh sách dùng position:fixed nên không bị
 * modal/bảng cắt. Nhận `id` từ FilterField / nhãn.
 */
export function SearchSelect<V extends string = string>({
  id,
  value,
  options,
  onChange,
  disabled = false,
  invalid,
  describedBy,
}: {
  id?: string;
  value: V;
  options: SelectOption<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<DropdownPos | null>(null);

  const current = options.find((o) => o.value === value)?.label ?? '';
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  const place = () => {
    const el = inputRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    // Thiếu chỗ phía dưới thì mở lên trên (như positionDropdown() cũ).
    setPos(
      below < 140 && r.top > below
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4, maxHeight: Math.max(120, r.top - 12) }
        : { left: r.left, width: r.width, top: r.bottom + 4, maxHeight: Math.max(120, below) },
    );
  };
  const show = (text: string) => {
    setQuery(text);
    setActive(-1);
    place();
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(-1);
  };
  const pick = (o: SelectOption<V> | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    close();
    inputRef.current?.blur();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!inputRef.current?.parentElement?.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) return show(query);
      if (shown.length) setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % shown.length : (i - 1 + shown.length) % shown.length));
    } else if (e.key === 'Enter') {
      e.preventDefault(); // không submit form của modal
      if (open && active >= 0) pick(shown[active]);
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        e.stopPropagation(); // đóng danh sách chứ không đóng cả modal
        close();
      }
    } else if (e.key === 'Tab') close();
  };

  return (
    <span className={styles.ssWrap}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
        autoComplete="off"
        className={styles.ssInput}
        disabled={disabled}
        value={open ? query : current}
        onFocus={(e) => {
          e.currentTarget.select();
          show('');
        }}
        onClick={() => !open && show('')}
        onChange={(e) => show(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={close}
      />
      {open && pos && (
        <div id={listId} role="listbox" className={styles.ssDropdown} style={pos}>
          {shown.length ? (
            shown.map((o, i) => (
              <div
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                className={cx(styles.ssOption, i === active && styles.ssOptionOn)}
                style={o.disabled ? { opacity: 0.55, pointerEvents: 'none' } : undefined}
                onMouseDown={(e) => {
                  e.preventDefault(); // giữ focus ở ô nhập để blur không đóng danh sách trước khi chọn
                  pick(o);
                }}
              >
                {o.label.trim() ? o.label : ' '}
              </div>
            ))
          ) : (
            <div className={styles.ssEmpty}>Không tìm thấy</div>
          )}
        </div>
      )}
    </span>
  );
}

/* ---------------- Hộp nhập lý do (từ chối / hủy / void) ---------------- */
/** Hộp có MỘT ô lý do bắt buộc; `run(reason)` gọi API, ném lỗi thì hiện ngay trong hộp và giữ nguyên hộp. */
export function ReasonModal({
  title,
  message,
  confirmLabel,
  onClose,
  run,
}: {
  title: string;
  message?: string;
  confirmLabel: string;
  onClose: () => void;
  run: (reason: string) => Promise<void>;
}) {
  const action = useAction();
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);
  const submit = async () => {
    if (!reason.trim()) return setInvalid(true);
    if (await action.run(() => run(reason))) onClose();
  };
  return (
    <AdminModal title={title} onClose={onClose} onSubmit={submit} submitLabel={confirmLabel} cancelLabel="Hủy bỏ" pending={action.pending} error={action.error}>
      {message && <p className={styles.confirmText}>{message}</p>}
      <div className={styles.fld}>
        <label htmlFor="reasonText">
          Lý do <span className={styles.req}>*</span>
        </label>
        <textarea
          id="reasonText"
          rows={3}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setInvalid(false);
          }}
          aria-invalid={invalid ? true : undefined}
          autoFocus
        />
        {invalid && <p className={styles.fieldError}>Vui lòng nhập lý do.</p>}
      </div>
    </AdminModal>
  );
}
