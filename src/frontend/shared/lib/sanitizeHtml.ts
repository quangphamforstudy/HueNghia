/**
 * Lọc HTML của "Nội dung chi tiết" bài tuyển dụng (do nhân sự soạn, hiển thị cho khách ở trang công khai) theo DANH SÁCH CHO PHÉP:
 * chỉ giữ thẻ định dạng văn bản, bỏ hẳn script / style / iframe… (cả phần ruột), bỏ mọi thuộc tính ngoài vài thuộc tính an toàn
 * (href http(s)/mailto/tel của <a>, src ảnh https hoặc data:image, colspan/rowspan của ô bảng), bỏ sự kiện on*, style, javascript:.
 * Viết bằng chuỗi (không dùng DOMParser) để chạy được ở mọi nơi, kể cả test; trả HTML luôn cân thẻ.
 * Backend vẫn phải lọc lại khi lưu (frontend chỉ là lớp phòng thủ khi hiển thị).
 */

const ALLOWED = new Set([
  'p', 'br', 'hr', 'strong', 'b', 'em', 'i', 'u', 's', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote',
  'a', 'img', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'span', 'div', 'figure', 'figcaption',
]);
const VOID = new Set(['br', 'hr', 'img']);
// Thẻ bị bỏ cả phần ruột.
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|noscript|template|svg|math|form|textarea|select|button)\b[\s\S]*?<\/\1\s*>/gi;
const COMMENT = /<!--[\s\S]*?-->/g;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ATTR = /([a-zA-Z_:][-\w:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const escAttr = (v: string) => v.replace(/&(?!(?:#\d+|#x[0-9a-f]+|[a-z]+);)/gi, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Đường dẫn an toàn: http(s), mailto, tel, hoặc neo / đường dẫn gốc. Bỏ ký tự điều khiển và khoảng trắng để không lách "java\nscript:". */
function safeUrl(raw: string, allowData: boolean): string | null {
  // eslint-disable-next-line no-control-regex
  const v = raw.replace(/&#x?[0-9a-f]+;?/gi, '').replace(/[\u0000- \u007f-\u009f]+/g, '');
  if (!v) return null;
  if (/^(https?:|mailto:|tel:)/i.test(v) || /^[#/]/.test(v)) return v;
  if (allowData && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(v)) return v;
  return null;
}

function attrsOf(tag: string, source: string): string {
  const out: string[] = [];
  let m: RegExpExecArray | null;
  ATTR.lastIndex = 0;
  const seen = new Set<string>();
  while ((m = ATTR.exec(source))) {
    const name = m[1].toLowerCase();
    const value = (m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (seen.has(name)) continue;
    seen.add(name);
    if (tag === 'a' && name === 'href') {
      const url = safeUrl(value, false);
      if (url) out.push(`href="${escAttr(url)}"`);
    } else if (tag === 'img' && name === 'src') {
      const url = safeUrl(value, true);
      if (url) out.push(`src="${escAttr(url)}"`);
    } else if (tag === 'img' && name === 'alt') {
      out.push(`alt="${escAttr(value)}"`);
    } else if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan') && /^\d{1,2}$/.test(value)) {
      out.push(`${name}="${value}"`);
    }
  }
  if (tag === 'a') out.push('target="_blank"', 'rel="noopener noreferrer"');
  if (tag === 'img' && !out.some((a) => a.startsWith('src='))) return '';
  return out.length ? ` ${out.join(' ')}` : '';
}

const escText = (t: string) => t.replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function sanitizeHtml(html: string): string {
  const input = (html ?? '').replace(COMMENT, '').replace(DROP_WITH_CONTENT, '');
  const stack: string[] = [];
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(input))) {
    out += escText(input.slice(last, m.index));
    last = m.index + m[0].length;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (!ALLOWED.has(tag)) continue;
    if (closing) {
      if (VOID.has(tag)) continue;
      const at = stack.lastIndexOf(tag);
      if (at < 0) continue; // thẻ đóng thừa
      while (stack.length > at) out += `</${stack.pop()}>`;
      continue;
    }
    const attrs = attrsOf(tag, m[3]);
    if (tag === 'img' && !attrs) continue;
    if (VOID.has(tag)) out += `<${tag}${attrs}>`;
    else {
      out += `<${tag}${attrs}>`;
      stack.push(tag);
    }
  }
  out += escText(input.slice(last));
  while (stack.length) out += `</${stack.pop()}>`;
  return out;
}

/** Bài cũ chỉ là văn bản thường ngăn bằng xuống dòng (trước khi có trình soạn thảo) → bọc thành đoạn <p>; đã là HTML thì lọc như thường. */
export function contentToHtml(raw: string): string {
  const text = (raw ?? '').trim();
  if (!text) return '';
  if (/<[a-z][\s\S]*>/i.test(text)) return sanitizeHtml(text);
  return text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => `<p>${escText(line)}</p>`)
    .join('');
}

/** Văn bản thuần của đoạn HTML (đếm ký tự / kiểm tra rỗng): bỏ thẻ, gộp khoảng trắng. */
export function htmlToText(html: string): string {
  return sanitizeHtml(html)
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
