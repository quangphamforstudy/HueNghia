import { describe, expect, it } from 'vitest';
import { sanitizeHtml } from './html-sanitize';

describe('sanitizeHtml', () => {
  it('giữ thẻ cho phép, bỏ thuộc tính', () => {
    expect(sanitizeHtml('<p class="x" onclick="a()">Xin <strong>chào</strong></p>')).toBe('<p>Xin <strong>chào</strong></p>');
  });
  it('bỏ script / iframe cả nội dung, bỏ thẻ lạ giữ chữ', () => {
    expect(sanitizeHtml('a<script>alert(1)</script>b<iframe src="x"></iframe><div>c</div>')).toBe('abc');
  });
  it('chặn javascript: ở href, cho http(s)', () => {
    expect(sanitizeHtml('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
    expect(sanitizeHtml('<a href="https://a.vn/?q=1&amp;r=2">x</a>')).toBe('<a href="https://a.vn/?q=1&amp;r=2" target="_blank" rel="noopener noreferrer">x</a>');
  });
  it('escape < > lẻ', () => {
    expect(sanitizeHtml('1 < 2 > 0')).toBe('1 &lt; 2 &gt; 0');
  });
});
