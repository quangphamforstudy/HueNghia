import { describe, expect, it } from 'vitest';
import { describeError, InvalidResponseError, UserFacingError } from './apiError';
import { asRows, optNum, optRows, optStr, optStrOrNull, optTime, reqBool, reqEnum, reqId, reqNum, reqStr, reqStrList, reqTime } from './dto';

const errOf = (fn: () => unknown) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e;
  }
};

describe('dto — trường bắt buộc', () => {
  it('reqStr/reqNum/reqBool đọc đúng kiểu', () => {
    const r = { a: 'x', n: 5, s: '12', b: false };
    expect(reqStr(r, 'a')).toBe('x');
    expect(reqNum(r, 'n')).toBe(5);
    expect(reqNum(r, 's')).toBe(12); // bigint serialize thành chuỗi
    expect(reqBool(r, 'b')).toBe(false);
  });

  it('thiếu hoặc sai kiểu → InvalidResponseError có tên trường, KHÔNG âm thầm thành 0 / ""', () => {
    const e1 = errOf(() => reqNum({}, 'id'));
    expect(e1).toBeInstanceOf(InvalidResponseError);
    expect((e1 as InvalidResponseError).detail).toContain('"id"');
    expect(errOf(() => reqNum({ id: 'abc' }, 'id'))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => reqStr({ code: null }, 'code'))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => reqBool({ is_active: 'true' }, 'is_active'))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => reqStrList({ p: [1] }, 'p'))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => reqEnum({ kind: 'boss' }, 'kind', ['driver', 'staff'] as const))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => reqTime({ t: 'hôm qua' }, 't'))).toBeInstanceOf(InvalidResponseError);
  });

  it('reqId nhận số hoặc chuỗi, trả chuỗi', () => {
    expect(reqId({ id: 7 }, 'id')).toBe('7');
    expect(reqId({ id: 'uuid-1' }, 'id')).toBe('uuid-1');
    expect(errOf(() => reqId({ id: '' }, 'id'))).toBeInstanceOf(InvalidResponseError);
  });
});

describe('dto — trường được phép rỗng (cột nullable)', () => {
  it('null/thiếu → giá trị rỗng đúng loại', () => {
    expect(optStr({ x: null }, 'x')).toBe('');
    expect(optStrOrNull({}, 'x')).toBeNull();
    expect(optNum({ x: null }, 'x')).toBeNull();
    expect(optTime({}, 'x')).toBeNull();
    expect(optRows({}, 'x')).toEqual([]);
  });

  it('có giá trị nhưng sai kiểu → lỗi (không nuốt dữ liệu hỏng)', () => {
    expect(errOf(() => optStr({ x: 5 }, 'x'))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => optNum({ x: 'abc' }, 'x'))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => optTime({ x: 'không phải ngày' }, 'x'))).toBeInstanceOf(InvalidResponseError);
    expect(errOf(() => optRows({ x: {} }, 'x'))).toBeInstanceOf(InvalidResponseError);
  });
});

describe('describeError', () => {
  it('phân biệt "chưa có API" với "dữ liệu sai trường"', () => {
    expect(describeError(errOf(() => asRows('<html>')))).toContain('chưa sẵn sàng');
    expect(describeError(errOf(() => reqNum({}, 'role_id')))).toContain('"role_id"');
  });

  it('UserFacingError hiện nguyên câu; Error thường vẫn là lỗi không xác định', () => {
    expect(describeError(new UserFacingError('Không xoá được: B: đang dùng'))).toBe('Không xoá được: B: đang dùng');
    expect(describeError(new Error('chi tiết kỹ thuật'))).toBe('Đã xảy ra lỗi không xác định.');
  });
});
