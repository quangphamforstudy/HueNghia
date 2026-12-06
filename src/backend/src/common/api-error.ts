import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';

/** Lỗi theo hợp đồng: { error: { code, message } }, message là tiếng Việt hiển thị nguyên văn cho người dùng. */
export class ApiError extends HttpException {
  // Tạo lỗi theo hợp đồng: HTTP status + { error: { code, message } }.
  constructor(status: number, code: string, message: string, extra?: Record<string, unknown>) {
    super({ error: { code, message, ...extra } }, status);
  }
}

export const badRequest = (code: string, message: string) => new ApiError(400, code, message);
export const forbidden = (message = 'Bạn không có quyền thực hiện thao tác này.') => new ApiError(403, 'FORBIDDEN', message);
export const notFound = (message: string) => new ApiError(404, 'NOT_FOUND', message);
export const conflict = (code: string, message: string) => new ApiError(409, code, message);
export const invalid = (code: string, message: string) => new ApiError(422, code, message);

/** C1: chống ghi đè — client gửi `expected_updated_at` (updated_at đọc lần trước); khác bản hiện tại → 409 STALE. Không gửi = không kiểm (tương thích ngược). */
export function assertFresh(current: Date | null, expected?: string) {
  if (expected && (!current || new Date(expected).getTime() !== current.getTime())) throw conflict('STALE', 'Bản ghi vừa được người khác thay đổi, vui lòng tải lại rồi sửa lại.');
}

// Bộ lọc lỗi toàn cục: ApiError / HttpException trả đúng mã; lỗi body-parser 4xx và ký tự NUL trả 4xx; lỗi lạ trả 500 gọn và chỉ ghi stack vào log.
@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(err: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (err instanceof ApiError) return res.status(err.getStatus()).json(err.getResponse());
    if (err instanceof HttpException) {
      // Lỗi của chính Nest (route không tồn tại, JSON hỏng...).
      const status = err.getStatus();
      const message = status === 404 ? 'Không tìm thấy.' : 'Yêu cầu không hợp lệ.';
      return res.status(status).json({ error: { code: status === 404 ? 'NOT_FOUND' : 'BAD_REQUEST', message } });
    }
    // Ký tự NUL (\u0000, vd q=%00) làm Postgres từ chối chuỗi (22021): lỗi dữ liệu người dùng gửi lên, không phải lỗi máy chủ.
    if (/invalid byte sequence for encoding|22021|\\u0000/i.test(err instanceof Error ? err.message : String(err))) {
      return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu chứa ký tự không hợp lệ.' } });
    }
    // Lỗi của body-parser (body quá lớn, JSON hỏng, charset lạ) mang status 4xx: trả đúng mã thay vì 500.
    const status = (err as { status?: number; statusCode?: number } | null)?.status ?? (err as { statusCode?: number } | null)?.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      const tooBig = status === 413;
      return res.status(status).json({ error: { code: tooBig ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST', message: tooBig ? 'Dữ liệu gửi lên quá lớn.' : 'Yêu cầu không hợp lệ.' } });
    }
    this.log.error(err instanceof Error ? err.stack : String(err));
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ, vui lòng thử lại sau.' } });
  }
}
