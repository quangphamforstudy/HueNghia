import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import { qrSvg, utf8Binary } from './qr';

/** Ma trận điểm của mã QR — để so hai cách tạo có cho cùng một mã không. */
const matrix = (q: ReturnType<typeof qrcode>) => {
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => (q.isDark(r, c) ? 1 : 0)).join('')).join('\n');
};

describe('mã QR trên vé', () => {
  const text = 'HN1|{"t":"SGCD-0068","s":"B1","n":"Lê Thị Thu","r":"Sài Gòn - Long Xuyên"}|e8adadc98ad8a6c9';

  it('chuỗi nhị phân = đúng các byte UTF-8 (chữ có dấu không bị cắt còn 1 byte)', () => {
    const bin = utf8Binary(text);
    expect(Array.from(bin, (c) => c.charCodeAt(0))).toEqual(Array.from(new TextEncoder().encode(text)));
    expect(utf8Binary('Lê')).toBe('LÃª');
  });

  it('cùng mã với khi thư viện dùng bộ mã hoá UTF-8 (bytes đưa thẳng vào chế độ Byte)', () => {
    const ours = qrcode(0, 'M');
    ours.addData(utf8Binary(text), 'Byte');
    ours.make();
    const bytes = Array.from(new TextEncoder().encode(text));
    const saved = qrcode.stringToBytes;
    try {
      qrcode.stringToBytes = () => bytes; // như qrcode_UTF8 của chính thư viện
      const ref = qrcode(0, 'M');
      ref.addData(text, 'Byte');
      ref.make();
      expect(matrix(ours)).toBe(matrix(ref));
    } finally {
      qrcode.stringToBytes = saved;
    }
  });

  it('qrSvg trả thẻ <svg> co giãn theo ô chứa', () => {
    const svg = qrSvg(text);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('viewBox');
  });
});
