import { InvalidResponseError } from './apiError';

/**
 * Đọc an toàn JSON từ API. Sai hình dạng thì ném InvalidResponseError thay vì để dữ liệu hỏng lọt vào UI:
 *  - asRow/asRows: phản hồi không phải đối tượng/mảng JSON (vd chưa có backend → dev server trả trang HTML).
 *  - req*: trường BẮT BUỘC (khoá, mã, cờ boolean...) thiếu hoặc sai kiểu → lỗi kèm TÊN TRƯỜNG để chẩn đoán,
 *    không âm thầm thành 0 / ''.
 *  - opt*: trường ĐƯỢC PHÉP RỖNG (cột nullable): null/thiếu → giá trị rỗng; có giá trị nhưng sai kiểu → lỗi.
 */
export type Row = Record<string, unknown>;

export function asRow(v: unknown): Row {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidResponseError();
  return v as Row;
}

export function asRows(v: unknown): Row[] {
  if (!Array.isArray(v)) throw new InvalidResponseError();
  return v.map(asRow);
}

const bad = (key: string, expected: string) => new InvalidResponseError(`trường "${key}" phải là ${expected}`);
const isNil = (v: unknown) => v === null || v === undefined;

/** Số hữu hạn. Nhận cả chuỗi số vì cột bigint thường được serialize thành chuỗi. */
function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

export function reqStr(r: Row, key: string): string {
  const v = r[key];
  if (typeof v !== 'string') throw bad(key, 'chuỗi');
  return v;
}

/** Cột text nullable: null/thiếu → ''. */
export function optStr(r: Row, key: string): string {
  const v = r[key];
  if (isNil(v)) return '';
  if (typeof v !== 'string') throw bad(key, 'chuỗi hoặc null');
  return v;
}

/** Cột khoá/uuid nullable: null/thiếu/'' → null. */
export function optStrOrNull(r: Row, key: string): string | null {
  const v = r[key];
  if (isNil(v) || v === '') return null;
  if (typeof v !== 'string') throw bad(key, 'chuỗi hoặc null');
  return v;
}

/** Khoá có thể là số (bigint) hoặc chuỗi (uuid) → luôn trả chuỗi; thiếu/sai kiểu → lỗi. */
export function reqId(r: Row, key: string): string {
  const v = r[key];
  if (typeof v === 'string' && v !== '') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  throw bad(key, 'mã định danh (số hoặc chuỗi)');
}

export function reqNum(r: Row, key: string): number {
  const n = toNumber(r[key]);
  if (n === null) throw bad(key, 'số');
  return n;
}

export function optNum(r: Row, key: string): number | null {
  const v = r[key];
  if (isNil(v)) return null;
  const n = toNumber(v);
  if (n === null) throw bad(key, 'số hoặc null');
  return n;
}

export function reqBool(r: Row, key: string): boolean {
  const v = r[key];
  if (typeof v !== 'boolean') throw bad(key, 'true/false');
  return v;
}

export function reqStrList(r: Row, key: string): string[] {
  const v = r[key];
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) throw bad(key, 'mảng chuỗi');
  return v;
}

/** Mảng id số (cột bigint có thể về dạng chuỗi số). */
export function reqNumList(r: Row, key: string): number[] {
  const v = r[key];
  if (!Array.isArray(v)) throw bad(key, 'mảng số');
  return v.map((x) => {
    const n = toNumber(x);
    if (n === null) throw bad(key, 'mảng số');
    return n;
  });
}

export function reqEnum<T extends string>(r: Row, key: string, allowed: readonly T[]): T {
  const v = r[key];
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw bad(key, `một trong: ${allowed.join(', ')}`);
  return v as T;
}

/** Thời điểm ISO → epoch ms. */
export function reqTime(r: Row, key: string): number {
  const v = r[key];
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  if (Number.isNaN(t)) throw bad(key, 'thời điểm ISO 8601');
  return t;
}

/** Thời điểm nullable: null/thiếu → null; chuỗi không phải thời điểm → lỗi. */
export function optTime(r: Row, key: string): number | null {
  return isNil(r[key]) ? null : reqTime(r, key);
}

/** Chiều GỬI LÊN: ô nhập để trống → null (cột nullable), còn lại cắt khoảng trắng hai đầu. */
export const nullIfEmpty = (v: string): string | null => (v.trim() ? v.trim() : null);

/** Mảng con tuỳ chọn (vd permission_overrides): thiếu/null → []; có nhưng không phải mảng → lỗi. */
export function optRows(r: Row, key: string): Row[] {
  const v = r[key];
  if (isNil(v)) return [];
  if (!Array.isArray(v)) throw bad(key, 'mảng');
  return asRows(v);
}
