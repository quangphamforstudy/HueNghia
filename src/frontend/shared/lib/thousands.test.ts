import { describe, expect, it } from 'vitest';
import { dongToThousandText, thousandTextToDong } from './thousands';

describe('dongToThousandText (đồng → chữ trong ô nghìn)', () => {
  it('chẵn nghìn: bỏ 3 số 0, chèn dấu chấm ngăn nghìn', () => {
    expect(dongToThousandText('280000')).toBe('280');
    expect(dongToThousandText(1250000)).toBe('1.250');
    expect(dongToThousandText('0')).toBe('0');
    expect(dongToThousandText('-50000')).toBe('-50');
  });

  it('bản ghi cũ không chẵn nghìn: giữ phần lẻ sau dấu phẩy, không làm tròn', () => {
    expect(dongToThousandText('1523450')).toBe('1.523,45');
    expect(dongToThousandText('33333')).toBe('33,333');
    expect(dongToThousandText('500')).toBe('0,5');
  });

  it('chuỗi đồng có dấu chấm / đ (form cũ) vẫn đọc đúng; rỗng → rỗng', () => {
    expect(dongToThousandText('1.250.000đ')).toBe('1.250');
    expect(dongToThousandText('')).toBe('');
  });
});

describe('thousandTextToDong (chữ gõ → đồng)', () => {
  it('gõ số nghìn → đồng; dấu chấm ngăn nghìn được bỏ qua', () => {
    expect(thousandTextToDong('280')).toBe('280000');
    expect(thousandTextToDong('1.250')).toBe('1250000');
    expect(thousandTextToDong('0')).toBe('0');
    expect(thousandTextToDong('007')).toBe('7000');
    expect(thousandTextToDong('')).toBe('');
  });

  it('gõ vào ô đang có phần lẻ → bỏ phần lẻ (chỉ nhập được chẵn nghìn)', () => {
    expect(thousandTextToDong('1.523,456')).toBe('1523000');
  });

  it('số âm chỉ khi cho phép; đang gõ dấu "-" thì giữ "-"', () => {
    expect(thousandTextToDong('-50', true)).toBe('-50000');
    expect(thousandTextToDong('-50')).toBe('50000');
    expect(thousandTextToDong('-', true)).toBe('-');
  });

  it('đi vòng: đồng → chữ → đồng giữ nguyên với số chẵn nghìn', () => {
    for (const v of ['280000', '1250000', '-50000']) expect(thousandTextToDong(dongToThousandText(v), true)).toBe(v);
  });
});
