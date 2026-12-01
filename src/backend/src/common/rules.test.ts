import { expect, it } from 'vitest';
import { rolePrefixSelfCheck, selfCheck } from './rules';

it('quy tắc mật khẩu / username / SĐT / ngày', () => {
  expect(() => selfCheck()).not.toThrow();
});

it('tiền tố mã vai trò', () => {
  expect(() => rolePrefixSelfCheck()).not.toThrow();
});
