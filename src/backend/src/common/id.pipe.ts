import { PipeTransform } from '@nestjs/common';
import { notFound } from './api-error';

/** Tham số id dạng số trong URL: ngoài khoảng của cột DB (vd smallint) → 404 thay vì để DB báo lỗi 500. */
export class IdPipe implements PipeTransform<string, number> {
  constructor(private readonly max: number = Number.MAX_SAFE_INTEGER) {}

  // Chỉ nhận số nguyên dương trong [1, max]; sai → 404 thay vì để DB báo lỗi.
  transform(value: string): number {
    const n = Number(value);
    if (!/^\d+$/.test(value) || n < 1 || n > this.max) throw notFound('Không tìm thấy.');
    return n;
  }
}
