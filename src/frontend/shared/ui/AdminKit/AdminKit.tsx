import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactElement, ReactNode } from 'react';
import { describeError, useAction, UserFacingError } from '@/shared/api';
import type { QueryState } from '@/shared/api';
import { deleteEach, formatDateTime, settleEach, summarizeBulk } from '@/shared/lib';
import { Alert } from '../Alert/Alert';
import styles from './AdminKit.module.css';

/** Class CSS của AdminKit — trang dùng trực tiếp cho nút, bảng, ô trong bảng... (`ak.btn`, `ak.table`). */
export const ak = styles;

export function cx(...names: Array<string | false | null | undefined>): string {
  return names.filter(Boolean).join(' ');
}

/* ---------------- Ô "Cập nhật" (sửa lần cuối) ---------------- */
/**
 * Ô ngày giờ + mã nhân viên thao tác cuối (updated_at / updated_by_code). 2 dòng cố định, không xuống dòng:
 *   07/11/2026
 *   14:05 · NV00012
 * Chưa có mã NV (backend chưa trả `updated_by_code`) thì tạm hiện tên; rê chuột xem đủ tên + mã.
 */
export function LastEditCell({ at, code, name, className }: { at: number | null; code?: string; name?: string; className?: string }) {
  const [date, time] = formatDateTime(at).split(' ');
  const who = code || name || '—';
  return (
    <td className={cx(styles.lastEdit, className)} title={at ? [name, code && `(${code})`].filter(Boolean).join(' ') || undefined : undefined}>
      {at ? (
        <>
          {date}
          <div className={styles.lastEditSub}>
            {time} · <span className={code ? styles.mono : undefined}>{who}</span>
          </div>
        </>
      ) : (
        '—'
      )}
    </td>
  );
}

/* ---------------- Thanh lọc ---------------- */
export function Toolbar({ children, even = false }: { children: ReactNode; even?: boolean }) {
  return <div className={cx(styles.toolbar, even && styles.toolbarEven)}>{children}</div>;
}

type FieldSize = 'search' | 'searchSm' | 'select' | 'grow' | 'date' | 'auto';
const FIELD_SIZE: Record<FieldSize, string | undefined> = {
  search: styles.fieldSearch,
  searchSm: styles.fieldSearchSm,
  select: styles.fieldSelect,
  grow: styles.fieldGrow,
  date: styles.fieldDate,
  auto: undefined,
};

/** Nhãn + 1 ô lọc. Nhãn tự gắn với ô (htmlFor/id) để click nhãn và trình đọc màn hình hoạt động đúng. */
export function FilterField({
  label,
  size = 'auto',
  className,
  children,
}: {
  label: string;
  size?: FieldSize;
  /** Độ rộng riêng của trang (thay cho `size`) — vd thanh lọc cần gói vừa 1 hàng. */
  className?: string;
  children: ReactElement<{ id?: string }>;
}) {
  const autoId = useId();
  const id = children.props.id ?? autoId;
  return (
    <div className={cx(styles.field, FIELD_SIZE[size], className)}>
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
    </div>
  );
}

export function ToolbarActions({ children }: { children: ReactNode }) {
  return <div className={styles.toolbarActions}>{children}</div>;
}

/* ---------------- Khối bảng có tiêu đề ---------------- */
export function SectionBlock({ title, count, children }: { title?: string; count?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.blocks}>
      <div className={styles.sectionBlock}>
        {title && (
          <div className={styles.sectionHead}>
            <span>{title}</span>
            {count != null && <span className={styles.sectionCount}>{count}</span>}
          </div>
        )}
        <div className={styles.tableWrap}>{children}</div>
      </div>
    </div>
  );
}

/**
 * Thân bảng theo trạng thái tải: đang tải / lỗi (kèm "Thử lại") / rỗng / có dữ liệu.
 * `count` = số dòng sẽ hiển thị (sau lọc) để biết khi nào là rỗng.
 */
export function StateRows({
  state,
  colSpan,
  count,
  empty,
  onRetry,
  children,
}: {
  state: QueryState<unknown>;
  colSpan: number;
  count: number;
  empty: string;
  onRetry: () => void;
  children: ReactNode;
}) {
  if (state.status === 'loading') return <EmptyRow colSpan={colSpan}>Đang tải dữ liệu...</EmptyRow>;
  if (state.status === 'error') {
    return (
      <tr>
        <td colSpan={colSpan} className={cx(styles.emptyState, styles.errorState)}>
          <div>{state.message}</div>
          <button type="button" className={cx(styles.btn, styles.btnSm)} onClick={onRetry}>
            Thử lại
          </button>
        </td>
      </tr>
    );
  }
  if (!count) return <EmptyRow colSpan={colSpan}>{empty}</EmptyRow>;
  return <>{children}</>;
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className={styles.emptyState}>
        {children}
      </td>
    </tr>
  );
}

/* ---------------- Tab con ---------------- */
export function SubTabs<T extends string>({ tabs, value, onChange }: { tabs: ReadonlyArray<{ key: T; label: string }>; value: T; onChange: (key: T) => void }) {
  return (
    <div className={styles.subtabs} role="tablist">
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          aria-selected={t.key === value}
          className={cx(styles.subtab, t.key === value && styles.subtabActive)}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Thẻ thống kê ---------------- */
export function StatCard({
  label,
  value,
  unit,
  sub,
  color,
  featured = false,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: string;
  color?: string;
  featured?: boolean;
}) {
  return (
    <div className={cx(styles.statCard, featured && styles.statFeatured)}>
      <div className={styles.statLabel}>{label}</div>
      <div className={styles.statVal} style={color ? { color } : undefined}>
        {value} {unit && <span className={styles.statUnit}>{unit}</span>}
      </div>
      {sub && <div className={styles.statSub}>{sub}</div>}
    </div>
  );
}

export function StatsGrid({ children }: { children: ReactNode }) {
  return <div className={styles.statsGrid}>{children}</div>;
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <div className={styles.note}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8h.01M11 12h1v4h1" />
      </svg>
      <span>{children}</span>
    </div>
  );
}

/* ---------------- Lỗi tại từng ô nhập ---------------- */
/** Thuộc tính a11y cho ô nhập có thể lỗi: gắn id, aria-invalid, aria-describedby tới dòng lỗi. */
export function fieldA11y(id: string, error?: string) {
  return { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-err` : undefined } as const;
}

/** Dòng báo lỗi ngay dưới ô nhập (id = `${inputId}-err`, khớp fieldA11y). */
export function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={`${id}-err`} className={styles.fieldError}>
      {error}
    </p>
  );
}

/** Đưa con trỏ tới ô lỗi đầu tiên (theo thứ tự `order`). */
export function focusFirstError<F extends string>(errors: Partial<Record<F, string>>, order: readonly [F, string][]) {
  const hit = order.find(([f]) => errors[f]);
  if (hit) document.getElementById(hit[1])?.focus();
}

/* ---------------- Modal ---------------- */
/** Các modal đang mở, theo thứ tự mở — chỉ modal trên cùng xử lý Esc (modal lồng nhau không đóng cùng lúc). */
const openModals: object[] = [];

export function AdminModal({
  title,
  wide = false,
  onClose,
  onSubmit,
  submitLabel = 'Lưu',
  cancelLabel,
  icon,
  titleExtra,
  fill = false,
  xwide = false,
  hideActions = false,
  leftActions,
  pending = false,
  error,
  dirty,
  children,
}: {
  title: string;
  /** Biểu tượng đứng trước tiêu đề (icon bút/sơ đồ ở modal source cũ). */
  icon?: ReactNode;
  /** Nội dung canh phải trên dòng tiêu đề (vd bộ đếm ghế). */
  titleExtra?: ReactNode;
  /** Nhãn nút đóng; mặc định "Huỷ" (hoặc "Đóng" khi modal chỉ xem). */
  cancelLabel?: string;
  /** Modal cao gần kín màn hình (modal-fill của source cũ). */
  fill?: boolean;
  /** Rộng ~1030px (tối đa 94% màn hình) cho modal có bảng nhiều cột — vd Xem phơi / Kết phơi (modal-wide của manifest bản cũ). */
  xwide?: boolean;
  /** Ẩn hàng nút cuối modal (Huỷ / Lưu) — dùng khi modal tự có nút đóng riêng, vd dấu tích ở `titleExtra`. */
  hideActions?: boolean;
  /** Nút phụ canh trái hàng nút cuối (vd "Hủy phơi xe", "Xoá") — tách khỏi cặp Huỷ / Lưu bên phải. */
  leftActions?: ReactNode;
  wide?: boolean;
  onClose: () => void;
  /** Bỏ trống = modal chỉ xem (chỉ có nút Đóng). */
  onSubmit?: () => void;
  submitLabel?: string;
  /** Đang gửi lên máy chủ — khoá nút Lưu. */
  pending?: boolean;
  /** Lỗi từ máy chủ / kiểm tra dữ liệu — hiện ngay trên các nút. */
  error?: string | null;
  /**
   * Có thay đổi chưa lưu → đóng (Esc, bấm nền, Huỷ) phải xác nhận bỏ thay đổi. Modal tự nhận biết khi có nút Lưu và người dùng
   * đã nhập/chọn trong form; prop này chỉ để báo THÊM thay đổi không qua ô nhập (vd bấm ô ghế).
   */
  dirty?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [touched, setTouched] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  // Câu hỏi nằm cuối modal (form dài có thể đang cuộn ở trên) → cuộn tới và đưa focus vào "Tiếp tục sửa";
  // hết hỏi thì trả focus về hộp thoại (nút vừa bấm đã biến mất).
  useEffect(() => {
    if (!askDiscard) return;
    const dialog = dialogRef.current;
    keepEditingRef.current?.scrollIntoView?.({ block: 'nearest' });
    keepEditingRef.current?.focus();
    return () => dialog?.focus();
  }, [askDiscard]);
  const isDirty = !!dirty || (!!onSubmit && touched);

  // Đang gửi thì không đóng (kết quả lưu sẽ bị bỏ lỡ); có thay đổi chưa lưu thì hỏi lại trước khi bỏ.
  const requestClose = () => {
    if (pending) return;
    if (isDirty && !askDiscard) return setAskDiscard(true);
    onClose();
  };
  // Bộ nghe Esc gắn một lần; đọc giá trị mới nhất qua ref — cập nhật sau mỗi lần vẽ (không ghi ref trong lúc render).
  const requestCloseRef = useRef(requestClose);
  const askDiscardRef = useRef(askDiscard);
  useLayoutEffect(() => {
    requestCloseRef.current = requestClose;
    askDiscardRef.current = askDiscard;
  });

  const [modalKey] = useState(() => ({}));
  useEffect(() => {
    openModals.push(modalKey);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || openModals[openModals.length - 1] !== modalKey) return;
      e.preventDefault();
      // Đang hỏi bỏ thay đổi thì Esc = quay lại sửa tiếp.
      if (askDiscardRef.current) setAskDiscard(false);
      else requestCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openModals.splice(openModals.indexOf(modalKey), 1);
    };
  }, [modalKey]);

  // Phần tử đang focus LÚC RENDER (trước khi autoFocus của ô trong modal chiếm focus) = nút đã mở modal.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)));
  // Mở: nếu không ô nào autoFocus thì đưa focus vào hộp thoại. Đóng: trả focus về phần tử đã mở modal.
  useEffect(() => {
    if (!dialogRef.current?.contains(document.activeElement)) dialogRef.current?.focus();
    return () => {
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [opener]);

  // Giữ Tab / Shift+Tab vòng trong modal.
  const trapTab = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const nodes = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!pending) onSubmit?.();
  };

  return (
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <div
        ref={dialogRef}
        className={cx(styles.modal, wide && styles.modalWide, xwide && styles.modalXWide, fill && styles.modalFill)}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={trapTab}
      >
        <h3>
          {icon}
          <span>{title}</span>
          {titleExtra != null && <span className={styles.modalTitleExtra}>{titleExtra}</span>}
        </h3>
        <form className={styles.form} onSubmit={handleSubmit} onChange={() => setTouched(true)} noValidate>
          {children}
          {error && <Alert>{error}</Alert>}
          {/* key khác nhau: không để React dùng lại nút "Tiếp tục sửa" làm nút Lưu (type=submit) ngay trong lúc click → form bị gửi. */}
          {askDiscard ? (
            <div key="discard" className={styles.modalActions} role="alert">
              <span className={styles.discardText}>Có thay đổi chưa lưu. Đóng và bỏ các thay đổi?</span>
              <button ref={keepEditingRef} type="button" className={styles.btn} onClick={() => setAskDiscard(false)}>
                Tiếp tục sửa
              </button>
              <button type="button" className={cx(styles.btn, styles.btnDanger)} onClick={onClose}>
                Bỏ thay đổi
              </button>
            </div>
          ) : (
            !hideActions && (
              <div key="actions" className={styles.modalActions}>
                {leftActions != null && <div className={styles.modalLeftActions}>{leftActions}</div>}
                <button type="button" className={styles.btn} onClick={requestClose} disabled={pending}>
                  {cancelLabel ?? (onSubmit ? 'Huỷ' : 'Đóng')}
                </button>
                {onSubmit && (
                  <button type="submit" className={cx(styles.btn, styles.btnPrimary)} disabled={pending} aria-busy={pending || undefined}>
                    {pending ? 'Đang lưu...' : submitLabel}
                  </button>
                )}
              </div>
            )
          )}
        </form>
      </div>
    </div>
  );
}

/* ---------------- Hộp xác nhận thao tác ---------------- */
export interface ConfirmRequest {
  title: string;
  message: string;
  /** Nhãn nút xác nhận. Bỏ trống cùng `run` = hộp chỉ thông báo (chỉ có nút Đóng). */
  confirmLabel?: string;
  /** Gọi API + cập nhật giao diện sau khi thành công. Ném lỗi → hiện trong modal, modal giữ nguyên. */
  run?: () => Promise<void>;
}

/** Lô đã xử lý xong một phần (có mục thành công) → ConfirmModal chuyển sang chỉ thông báo, không cho chạy lại cả lô. */
class PartialFailureError extends UserFacingError {}

/** Có mục thành công thì lô không chạy lại được nguyên vẹn (sẽ gửi lại mục đã xong); không mục nào thành công thì cho thử lại. */
const batchError = (ok: number, message: string) => (ok ? new PartialFailureError(message) : new UserFacingError(message));

/**
 * Hộp xác nhận xóa nhiều mục dùng chung cho các trang danh sách: mục bị từ chối (vd. đang được dùng) được bỏ qua và báo lý do,
 * không chặn cả lô. `onDone` chạy sau khi xóa xong (bỏ chọn, tải lại danh sách); `note` nối vào cuối thông điệp.
 * Mặc định xóa LẦN LƯỢT; `concurrency: BULK_CONCURRENCY` khi các mục độc lập (danh sách không có thứ tự ▲▼, không đụng tới tiền).
 */
const noRemove = async (): Promise<void> => {
  throw new Error('Thiếu hàm xoá.');
};

export function bulkDeleteRequest<T>({
  title,
  noun,
  items,
  name,
  remove,
  removeMany,
  onDone,
  singleMessage,
  note = '',
  failureHint = '',
  concurrency = 1,
}: {
  title: string;
  /** Tên loại mục dùng trong câu chữ, vd. "loại xe", "ghế xe". */
  noun: string;
  items: T[];
  name: (item: T) => string;
  /** Xoá từng mục bằng API đơn (khi chưa có endpoint hàng loạt). Có `removeMany` thì không dùng. */
  remove?: (item: T) => Promise<void>;
  /** A3: xoá cả lô bằng endpoint hàng loạt → kết quả từng mục đúng thứ tự (settleBulk). */
  removeMany?: (items: T[]) => Promise<Array<{ item: T; error: unknown }>>;
  onDone: () => void;
  /** Câu hỏi khi chỉ có 1 mục (mặc định: Bạn có chắc chắn muốn xóa <noun> "<tên>"?). */
  singleMessage?: string;
  note?: string;
  /** Gợi ý nối vào thông báo khi có mục bị từ chối (vd. cách ngừng dùng thay vì xóa). */
  failureHint?: string;
  /** Số mục xử lý cùng lúc (mặc định 1 = lần lượt), xem settleEach. */
  concurrency?: number;
}): ConfirmRequest {
  const names = items.map(name);
  const message =
    items.length === 1 ? (singleMessage ?? `Bạn có chắc chắn muốn xóa ${noun} "${names[0]}"?`) : `Xoá ${items.length} ${noun} đã chọn?\n${names.join(', ')}`;
  return {
    title,
    message: message + note,
    confirmLabel: 'Xoá',
    run: async () => {
      const results = removeMany ? await removeMany(items) : await settleEach(items, remove ?? noRemove, concurrency);
      const r = summarizeBulk(results, name, describeError);
      if (r.ok) showToast(items.length === 1 ? `Đã xóa ${noun}.` : `Đã xóa ${r.ok} ${noun}.`);
      onDone();
      if (r.failed.length) throw batchError(r.ok, `Không xoá được: ${r.failed.join('; ')}${failureHint ? `. ${failureHint}` : ''}`);
    },
  };
}

/**
 * Xóa CÓ CHẶN (quy tắc chặn cứng): mục còn được tham chiếu thì KHÔNG đưa vào lô xóa, chỉ báo lý do kèm đề nghị Tắt thay vì xóa.
 * - Tất cả bị chặn → hộp "Không thể xóa" (nút "Tắt thay vì xóa" nếu có mục đang bật, không thì chỉ có nút Đóng).
 * - Một phần bị chặn → xóa các mục còn lại, ghi chú các mục bị bỏ qua.
 * - Không mục nào bị chặn → như bulkDeleteRequest. Backend vẫn kiểm tra lại (409 IN_USE) nên mục lọt qua do thao tác đồng thời vẫn được báo.
 */
export function guardedDeleteRequest<T>({
  title,
  noun,
  items,
  name,
  block,
  remove,
  removeMany,
  disable,
  onDone,
  singleMessage,
  concurrency = 1,
}: {
  title: string;
  noun: string;
  items: T[];
  name: (item: T) => string;
  /** Lý do không xóa được, hoặc null nếu xóa được. */
  block: (item: T) => string | null;
  remove?: (item: T) => Promise<void>;
  /** A3: xoá cả lô bằng endpoint hàng loạt, như bulkDeleteRequest. */
  removeMany?: (items: T[]) => Promise<Array<{ item: T; error: unknown }>>;
  /** Có thì đề nghị "Tắt thay vì xóa" cho các mục bị chặn đang bật. */
  disable?: { isActive: (item: T) => boolean; run: (item: T) => Promise<void> };
  onDone: () => void;
  singleMessage?: string;
  /** Số mục xóa / tắt cùng lúc (mặc định 1 = lần lượt), như bulkDeleteRequest. */
  concurrency?: number;
}): ConfirmRequest {
  const reasons = items.map(block);
  const deletable = items.filter((_, k) => !reasons[k]);
  const blocked = items.filter((_, k) => reasons[k]);
  const blockedReasons = reasons.filter((r): r is string => !!r);
  const toDisable = disable ? blocked.filter(disable.isActive) : [];
  const hint = disable ? 'Có thể bấm "Tắt" để ngừng sử dụng mà không mất dữ liệu.' : '';

  if (!deletable.length) {
    const advice = toDisable.length ? 'Bạn có thể Tắt để ngừng sử dụng mà không mất dữ liệu.' : 'Hãy gỡ các liên kết trên rồi xóa lại.';
    const message = `${blockedReasons.join('\n')}\n\n${advice}`;
    if (!disable || !toDisable.length) return { title: 'Không thể xóa', message };
    return {
      title: 'Không thể xóa',
      message,
      confirmLabel: 'Tắt thay vì xóa',
      run: async () => {
        const r = await deleteEach(toDisable, name, disable.run, describeError, concurrency);
        if (r.ok) showToast(`Đã tắt ${r.ok} ${noun}.`);
        onDone();
        if (r.failed.length) throw batchError(r.ok, `Không tắt được: ${r.failed.join('; ')}`);
      },
    };
  }
  const note = blocked.length ? `\n\nBỏ qua ${blocked.length} ${noun} đang được dùng (không xóa):\n${blockedReasons.join('\n')}` : '';
  return bulkDeleteRequest({ title, noun, items: deletable, name, remove, removeMany, onDone, singleMessage, note, failureHint: hint, concurrency });
}

/** Thay window.confirm: cùng phong cách modal, khoá nút khi đang gửi, lỗi API hiện ngay trong modal. */
export function ConfirmModal({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  const action = useAction();
  // Lô đã xử lý một phần: câu hỏi ban đầu không còn đúng, chỉ còn báo mục lỗi + nút Đóng.
  const [finished, setFinished] = useState(false);
  const { run } = request;
  const submit = async () => {
    if (!run) return;
    const ok = await action.run(async () => {
      try {
        await run();
      } catch (err) {
        if (err instanceof PartialFailureError) setFinished(true);
        throw err;
      }
    });
    if (ok) onClose();
  };
  return (
    <AdminModal
      title={request.title}
      onClose={onClose}
      onSubmit={run && !finished ? submit : undefined}
      submitLabel={request.confirmLabel}
      pending={action.pending}
      error={action.error}
    >
      {!finished && <p className={styles.confirmText}>{request.message}</p>}
    </AdminModal>
  );
}

/* ---------------- Nút "Cập nhật ▾" + menu nổi ---------------- */
export interface RowMenuItem {
  label: string;
  danger?: boolean;
  onClick: () => void;
}

export function RowMenu({ items, label = 'Cập nhật' }: { items: RowMenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Vị trí nút lúc mở menu — chỉ đóng khi cuộn làm nút DỊCH CHUYỂN thật (xem effect bên dưới). */
  const openedAt = useRef<{ top: number; left: number } | null>(null);

  // Menu position:fixed canh theo nút; thiếu chỗ phía dưới thì bật lên trên (như adminOpenRowMenu cũ).
  useLayoutEffect(() => {
    if (!open || !btnRef.current || !menuRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    openedAt.current = { top: r.top, left: r.left };
    const mw = menuRef.current.offsetWidth;
    const mh = menuRef.current.offsetHeight;
    const left = Math.min(Math.max(8, r.right - mw), window.innerWidth - mw - 8);
    const top = r.bottom + 6 + mh > window.innerHeight - 8 ? r.top - 6 - mh : r.bottom + 6;
    setPos({ left, top: Math.max(8, top) });
    menuRef.current.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);

  const closeAndFocusButton = () => {
    setOpen(false);
    btnRef.current?.focus();
  };

  // Bàn phím trong menu: ↑/↓ chuyển mục, Home/End, Esc đóng và trả focus về nút, Tab đóng menu.
  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeAndFocusButton();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      close();
    };
    // Sự kiện scroll đến trễ một nhịp: cú cuộn đưa nút vào khung nhìn NGAY TRƯỚC khi bấm có thể báo về sau khi menu đã mở
    // → trước đây menu vừa mở đã đóng (máy bận càng hay gặp). Chỉ đóng khi nút thật sự đã dịch chuyển so với lúc mở.
    const onScroll = () => {
      const r = btnRef.current?.getBoundingClientRect();
      const at = openedAt.current;
      if (!r || !at || r.top !== at.top || r.left !== at.left) close();
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={cx(styles.btn, styles.btnSm, styles.rowMenuBtn)}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setPos(null);
          setOpen((v) => !v);
        }}
      >
        {label} <span className={styles.rowMenuCaret}>▾</span>
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKey}
          className={styles.rowMenu}
          style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={cx(styles.rowMenuItem, it.danger && styles.rowMenuDanger)}
              onClick={() => {
                setOpen(false);
                it.onClick();
              }}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/* ---------------- Thanh thao tác khi chọn nhiều dòng ---------------- */
export function BulkBar({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <div className={styles.bulkBar}>
      <span className={styles.bulkHint}>{hint}</span>
      <div className={styles.bulkActions}>{children}</div>
    </div>
  );
}

/* ---------------- Toast ---------------- */
/** success: đã làm xong; warning: chưa làm được vì điều kiện (chưa tải xong, dữ liệu chưa hợp lệ...); error: thao tác thất bại. */
export type ToastTone = 'success' | 'warning' | 'error';
let toastMsg: { id: number; text: string; tone: ToastTone } | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
const toastListeners = new Set<() => void>();

function emitToast() {
  toastListeners.forEach((l) => l());
}

/** Thời gian hiện theo độ dài câu (đủ để đọc); cảnh báo / lỗi hiện lâu hơn và có nút đóng. */
const toastDuration = (text: string, tone: ToastTone) =>
  Math.min(tone === 'success' ? 6000 : 12_000, Math.max(tone === 'success' ? 2800 : 5000, text.length * 60));

export function showToast(text: string, tone: ToastTone = 'success') {
  toastMsg = { id: (toastMsg?.id ?? 0) + 1, text, tone };
  emitToast();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(dismissToast, toastDuration(text, tone));
}

function dismissToast() {
  clearTimeout(toastTimer);
  toastMsg = null;
  emitToast();
}

function subscribeToast(l: () => void) {
  toastListeners.add(l);
  return () => toastListeners.delete(l);
}

/** Chạy thao tác ghi nhanh từ menu dòng (không có modal): thành công → toast `okMessage`, lỗi → toast lý do. */
export async function runWithToast(fn: () => Promise<unknown>, okMessage: string): Promise<boolean> {
  try {
    await fn();
    showToast(okMessage);
    return true;
  } catch (err) {
    showToast(describeError(err), 'error');
    return false;
  }
}

/** Đặt 1 lần trong layout — hiển thị thông báo ngắn do showToast() phát ra. */
export function ToastHost() {
  const msg = useSyncExternalStore(
    subscribeToast,
    () => toastMsg,
    () => toastMsg,
  );
  if (!msg) return null;
  return (
    <div
      key={msg.id}
      className={cx(styles.toast, msg.tone !== 'success' && styles.toastSticky)}
      data-tone={msg.tone}
      role={msg.tone === 'error' ? 'alert' : 'status'}
    >
      <svg viewBox="0 0 24 24" strokeWidth="2.5" aria-hidden="true">
        {msg.tone === 'success' ? <path d="m5 13 4 4L19 7" /> : msg.tone === 'warning' ? <path d="M12 8v5M12 16.5v.5" /> : <path d="M7 7l10 10M17 7 7 17" />}
      </svg>
      <span>{msg.text}</span>
      {msg.tone !== 'success' && (
        <button type="button" className={styles.toastClose} aria-label="Đóng thông báo" onClick={dismissToast}>
          ×
        </button>
      )}
    </div>
  );
}
