// Lọc HTML do trình soạn thảo của frontend gửi lên (bài tuyển dụng): chỉ giữ thẻ trong danh sách cho phép, bỏ mọi thuộc tính trừ href của <a>.
// Cùng danh sách với frontend shared/lib/sanitizeHtml.ts; backend PHẢI lọc lại vì khách đọc nội dung này không qua trình soạn thảo.
const ALLOWED = new Set(['p', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'a', 'br', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
const VOID = new Set(['br']);
const DROP_WITH_BODY = /<(script|style|iframe|object|embed|noscript|template)\b[\s\S]*?<\/\1\s*>/gi;
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^<>]*)>/g;
const SAFE_HREF = /^(https?:\/\/|mailto:|tel:)/i;

const escText = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Trả HTML đã lọc: thẻ ngoài danh sách bị bỏ (giữ chữ bên trong), `<script>` / `<style>` / `<iframe>` bị bỏ cả nội dung, mọi `on*` và `javascript:` biến mất. */
export function sanitizeHtml(html: string): string {
  const src = html.replace(DROP_WITH_BODY, '');
  let out = '';
  let last = 0;
  for (const m of src.matchAll(TAG)) {
    out += escText(src.slice(last, m.index));
    last = m.index + m[0].length;
    const [, close, rawName, attrs] = m;
    const name = rawName.toLowerCase();
    if (!ALLOWED.has(name)) continue;
    if (close) {
      if (!VOID.has(name)) out += `</${name}>`;
    } else if (name === 'a') {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const url = (href?.[1] ?? href?.[2] ?? '').trim().replace(/&amp;/g, '&');
      out += SAFE_HREF.test(url) ? `<a href="${escAttr(url)}" target="_blank" rel="noopener noreferrer">` : '<a>';
    } else out += `<${name}>`;
  }
  return out + escText(src.slice(last));
}
