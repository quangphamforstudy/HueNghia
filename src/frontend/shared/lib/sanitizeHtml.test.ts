import { describe, expect, it } from 'vitest';
import { contentToHtml, htmlToText, sanitizeHtml } from './sanitizeHtml';

describe('sanitizeHtml', () => {
  it('giữ thẻ định dạng thường dùng', () => {
    expect(sanitizeHtml('<p>Xin <strong>chào</strong></p><ul><li>a</li></ul>')).toBe('<p>Xin <strong>chào</strong></p><ul><li>a</li></ul>');
  });
  it('bỏ script / style cả phần ruột', () => {
    expect(sanitizeHtml('<p>a</p><script>alert(1)</script><style>p{}</style>')).toBe('<p>a</p>');
    expect(sanitizeHtml('<iframe src="https://x"></iframe>ok')).toBe('ok');
  });
  it('bỏ sự kiện, style và thuộc tính lạ', () => {
    expect(sanitizeHtml('<p onclick="x()" style="color:red" class="c">a</p>')).toBe('<p>a</p>');
    expect(sanitizeHtml('<img src="https://a/b.png" onerror="x()" alt="ảnh">')).toBe('<img src="https://a/b.png" alt="ảnh">');
  });
  it('chặn javascript: kể cả khi giấu ký tự', () => {
    expect(sanitizeHtml('<a href="javascript:alert(1)">x</a>')).toBe('<a target="_blank" rel="noopener noreferrer">x</a>');
    expect(sanitizeHtml('<a href="jav&#x09;ascript:alert(1)">x</a>')).not.toContain('javascript');
    expect(sanitizeHtml('<a href=" JaVaScript:alert(1)">x</a>')).not.toMatch(/href/);
    expect(sanitizeHtml('<img src="javascript:alert(1)">')).toBe('');
  });
  it('liên kết hợp lệ mở tab mới an toàn', () => {
    expect(sanitizeHtml('<a href="https://huenghia.vn/x?a=1&b=2">x</a>')).toBe('<a href="https://huenghia.vn/x?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">x</a>');
    expect(sanitizeHtml('<a href="tel:19006067">gọi</a>')).toContain('href="tel:19006067"');
  });
  it('ảnh data:image được, data:text/html thì không', () => {
    expect(sanitizeHtml('<img src="data:image/png;base64,AAAA">')).toContain('data:image/png;base64,AAAA');
    expect(sanitizeHtml('<img src="data:text/html;base64,AAAA">')).toBe('');
  });
  it('luôn cân thẻ và bỏ thẻ đóng thừa', () => {
    expect(sanitizeHtml('<p><b>a')).toBe('<p><b>a</b></p>');
    expect(sanitizeHtml('a</p></b>')).toBe('a');
  });
  it('thẻ lạ bị bỏ nhưng giữ chữ; ký tự < lẻ được escape', () => {
    expect(sanitizeHtml('<foo>a</foo> 1 < 2')).toBe('a 1 &lt; 2');
    expect(sanitizeHtml('<scr<script>ipt>x</scr</script>ipt>')).not.toMatch(/<script/i);
  });
});

describe('contentToHtml / htmlToText', () => {
  it('bài cũ dạng văn bản thường → đoạn <p>, escape ký tự', () => {
    expect(contentToHtml('Dòng 1\n\nDòng <2>')).toBe('<p>Dòng 1</p><p>Dòng &lt;2&gt;</p>');
    expect(contentToHtml('   ')).toBe('');
  });
  it('bài HTML được lọc', () => {
    expect(contentToHtml('<p>a</p><script>x</script>')).toBe('<p>a</p>');
  });
  it('văn bản thuần của HTML', () => {
    expect(htmlToText('<p>Xin&nbsp;<b>chào</b></p><p>bạn</p>')).toBe('Xin chào bạn');
    expect(htmlToText('<p><br></p>')).toBe('');
  });
});
