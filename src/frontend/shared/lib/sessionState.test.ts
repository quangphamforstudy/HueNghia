import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isNumberOrNull, isString, readSessionState, writeSessionState } from './sessionState';

/** sessionStorage + window.location giả (test chạy trong môi trường node). */
function stubBrowser(pathname = '/admin/phoi-xe') {
  const store = new Map<string, string>();
  vi.stubGlobal('window', { location: { pathname } });
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe('readSessionState / writeSessionState (giữ vị trí khi F5)', () => {
  beforeEach(() => void stubBrowser());

  it('ghi rồi đọc lại đúng giá trị; chưa lưu thì null', () => {
    expect(readSessionState('date')).toBeNull();
    writeSessionState('date', '2026-11-20');
    writeSessionState('trip', 7);
    expect(readSessionState('date', isString)).toBe('2026-11-20');
    expect(readSessionState('trip', isNumberOrNull)).toBe(7);
  });

  it('khóa theo đường dẫn: hai trang cùng tên không đè lên nhau', () => {
    writeSessionState('date', '2026-11-20');
    stubBrowser('/dat-ve');
    expect(readSessionState('date')).toBeNull();
    writeSessionState('date', '2026-11-21');
    expect(readSessionState('date', isString)).toBe('2026-11-21');
  });

  it('bản lưu sai kiểu hoặc không phải JSON thì bỏ (null), không ném lỗi', () => {
    const store = stubBrowser();
    writeSessionState('trip', 'không phải số');
    expect(readSessionState('trip', isNumberOrNull)).toBeNull();
    store.set('huenghia.view:/admin/phoi-xe:date', '{hỏng');
    expect(readSessionState('date', isString)).toBeNull();
  });

  it('trình duyệt chặn storage (hoặc không có window): đọc / ghi im lặng', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => writeSessionState('x', 1)).not.toThrow();
    expect(readSessionState('x')).toBeNull();
    vi.unstubAllGlobals();
    expect(readSessionState('x')).toBeNull();
    expect(() => writeSessionState('x', 1)).not.toThrow();
  });
});
