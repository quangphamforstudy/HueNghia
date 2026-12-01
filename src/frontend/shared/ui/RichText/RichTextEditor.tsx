import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, ReactNode } from 'react';
import { htmlToText, sanitizeHtml } from '@/shared/lib/sanitizeHtml';
import s from './richText.module.css';

/** Chuẩn hoá địa chỉ liên kết người dùng gõ: thêm https:// cho tên miền trần; chỉ nhận http(s), mailto, tel. */
export function normalizeLink(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^(https?:\/\/|mailto:|tel:)\S+$/i.test(v)) return v;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(v)) return `https://${v}`;
  return null;
}

/** Nút trên thanh công cụ; không giành tiêu điểm của ô soạn thảo (nếu không sẽ mất vùng chọn). */
function ToolButton({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={s.tool} title={title} aria-label={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * Trình soạn thảo văn bản có định dạng gọn (đậm / nghiêng / gạch chân, tiêu đề, danh sách, liên kết) cho "Nội dung chi tiết" bài tuyển dụng —
 * thay CKEditor của bản cũ, không cần thư viện ngoài. Giá trị ra là HTML (đã lọc bằng sanitizeHtml); dán vào luôn thành văn bản thuần để không
 * mang theo định dạng rác / mã độc. `value` chỉ dùng làm giá trị BAN ĐẦU (không điều khiển lại sau đó) — đổi bài khác thì đặt `key` mới.
 */
export function RichTextEditor({
  id,
  value,
  onChange,
  placeholder,
  ariaLabel,
}: {
  id: string;
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const inited = useRef(false);
  const saved = useRef<Range | null>(null);
  const [empty, setEmpty] = useState(() => !htmlToText(value));
  const [link, setLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState('');

  // Nhớ vùng chọn trong ô soạn thảo để nút trên thanh công cụ (và ô nhập liên kết) vẫn áp dụng đúng chỗ sau khi ô mất tiêu điểm.
  useEffect(() => {
    const remember = () => {
      const sel = window.getSelection();
      if (sel && sel.rangeCount && box.current?.contains(sel.anchorNode)) saved.current = sel.getRangeAt(0).cloneRange();
    };
    document.addEventListener('selectionchange', remember);
    return () => document.removeEventListener('selectionchange', remember);
  }, []);

  const emit = () => {
    const html = box.current?.innerHTML ?? '';
    setEmpty(!htmlToText(html));
    onChange(sanitizeHtml(html));
  };

  const restore = () => {
    box.current?.focus();
    const sel = window.getSelection();
    if (sel && saved.current) {
      sel.removeAllRanges();
      sel.addRange(saved.current);
    }
  };

  const run = (cmd: string, arg?: string) => {
    restore();
    document.execCommand(cmd, false, arg);
    emit();
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
    emit();
  };

  const applyLink = () => {
    const url = normalizeLink(link ?? '');
    if (!url) return setLinkError('Nhập địa chỉ bắt đầu bằng http://, https://, mailto: hoặc tel:');
    run('createLink', url);
    setLink(null);
    setLinkError('');
  };

  return (
    <div className={s.editor}>
      <div className={s.toolbar} role="toolbar" aria-label="Định dạng văn bản">
        <ToolButton title="In đậm" onClick={() => run('bold')}><b>B</b></ToolButton>
        <ToolButton title="In nghiêng" onClick={() => run('italic')}><i>I</i></ToolButton>
        <ToolButton title="Gạch chân" onClick={() => run('underline')}><u>U</u></ToolButton>
        <span className={s.sep} aria-hidden="true" />
        <ToolButton title="Tiêu đề mục" onClick={() => run('formatBlock', '<h3>')}><span className={s.wide}>Tiêu đề</span></ToolButton>
        <ToolButton title="Đoạn văn thường" onClick={() => run('formatBlock', '<p>')}><span className={s.wide}>Đoạn</span></ToolButton>
        <span className={s.sep} aria-hidden="true" />
        <ToolButton title="Danh sách chấm" onClick={() => run('insertUnorderedList')}><span className={s.wide}>• Danh sách</span></ToolButton>
        <ToolButton title="Danh sách số" onClick={() => run('insertOrderedList')}><span className={s.wide}>1. Danh sách</span></ToolButton>
        <span className={s.sep} aria-hidden="true" />
        <ToolButton title="Chèn liên kết" onClick={() => setLink((v) => (v === null ? '' : null))}><span className={s.wide}>Liên kết</span></ToolButton>
        <ToolButton title="Xoá định dạng" onClick={() => run('removeFormat')}><span className={s.wide}>Xoá định dạng</span></ToolButton>
        <span className={s.sep} aria-hidden="true" />
        <ToolButton title="Hoàn tác" onClick={() => run('undo')}>↶</ToolButton>
        <ToolButton title="Làm lại" onClick={() => run('redo')}>↷</ToolButton>
      </div>
      {link !== null && (
        <div className={s.linkRow}>
          <input
            autoFocus
            aria-label="Địa chỉ liên kết"
            value={link}
            placeholder="https://…"
            onChange={(e) => {
              setLink(e.target.value);
              setLinkError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              }
              if (e.key === 'Escape') setLink(null);
            }}
          />
          <button type="button" className={s.linkBtn} onClick={applyLink}>
            Áp dụng
          </button>
          <button type="button" className={s.linkBtn} onClick={() => run('unlink')}>
            Gỡ liên kết
          </button>
          {linkError && <span className={s.linkErr}>{linkError}</span>}
        </div>
      )}
      <div className={s.area} data-empty={empty || undefined} data-placeholder={placeholder}>
        <div
          id={id}
          ref={(el) => {
            box.current = el;
            if (el && !inited.current) {
              inited.current = true;
              el.innerHTML = sanitizeHtml(value);
              document.execCommand('defaultParagraphSeparator', false, 'p');
            }
          }}
          className={`${s.prose} ${s.editable}`}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          spellCheck
          onInput={emit}
          onPaste={onPaste}
        />
      </div>
    </div>
  );
}
