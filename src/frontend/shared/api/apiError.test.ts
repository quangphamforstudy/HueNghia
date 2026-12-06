import { describe, expect, it } from 'vitest';
import { ApiError, describeError } from './apiError';

describe('describeError — 403 / 404', () => {
  it('backend kèm lý do → hiện nguyên câu của backend', () => {
    const scope = 'Bạn chỉ được gán trạm nằm trong phạm vi xem của chính mình.';
    expect(describeError(new ApiError(403, 'FORBIDDEN', scope, scope))).toBe(scope);
    expect(describeError(new ApiError(404, 'NOT_FOUND', 'x', 'Không tìm thấy nhân viên.'))).toBe('Không tìm thấy nhân viên.');
  });

  it('không có câu của backend hoặc route không tồn tại → câu chung', () => {
    expect(describeError(new ApiError(403, null, 'HTTP 403'))).toBe('Bạn không có quyền thực hiện thao tác này.');
    expect(describeError(new ApiError(404, null, 'HTTP 404'))).toContain('chưa sẵn sàng');
    expect(describeError(new ApiError(404, 'ROUTE_NOT_FOUND', 'x', 'Không tìm thấy.'))).toContain('chưa sẵn sàng');
  });
});

describe('describeError — 401', () => {
  it('hết phiên → câu chung; sai SĐT / mật khẩu (INVALID_CREDENTIALS) → câu của máy chủ, không báo hết phiên', () => {
    expect(describeError(new ApiError(401, 'UNAUTHORIZED', 'x', 'Chưa đăng nhập.'))).toContain('hết hạn');
    expect(describeError(new ApiError(401, null, 'HTTP 401'))).toContain('hết hạn');
    const msg = 'Số điện thoại hoặc mật khẩu chưa đúng.';
    expect(describeError(new ApiError(401, 'INVALID_CREDENTIALS', msg, msg))).toBe(msg);
  });
});
