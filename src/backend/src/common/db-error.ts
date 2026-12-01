import { HttpException } from '@nestjs/common';
import { conflict, invalid } from './api-error';

/**
 * Đổi lỗi DB còn thô (xung đột giao dịch, trùng khóa, CHECK / trigger / EXCLUDE) thành lỗi API tiếng Việt; lỗi khác giữ nguyên.
 * Dùng cho module mới (đại lý, kế toán); booking.ts / transship.ts có bản riêng vì còn xử lý khóa phơi.
 */
export function dbError(e: unknown): unknown {
  if (e instanceof HttpException) return e;
  const text = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: string }).code;
  if (code === 'P2034' || text.includes('40001') || text.includes('40P01')) return conflict('RETRY', 'Có người thao tác cùng lúc, vui lòng thử lại.');
  if (code === 'P2002' || text.includes('23505')) return conflict('DUPLICATE', 'Dữ liệu bị trùng, vui lòng tải lại.');
  if (text.includes('23P01')) return conflict('PERIOD_OVERLAP', 'Khoảng ngày chồng với kỳ đã chốt.');
  if (text.includes('23514') || text.includes('P0001') || code === 'P2004') {
    const m = /message: "([^"]+)"/.exec(text) ?? /ERROR:\s*([^\n]+)/.exec(text);
    return invalid('VALIDATION_ERROR', m?.[1] ?? 'Dữ liệu không hợp lệ.');
  }
  return e;
}
