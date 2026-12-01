import { describe, expect, it } from 'vitest';
import { ApiError, UserFacingError } from './apiError';
import { expectedUpdatedAt, isStaleError, latestById, withStaleNotice } from './latest';
import { mockCheckFresh } from './mockKit';

describe('chống ghi đè (C1)', () => {
  it('isStaleError chỉ nhận 409 STALE', () => {
    expect(isStaleError(new ApiError(409, 'STALE', 'x'))).toBe(true);
    expect(isStaleError(new ApiError(409, 'IN_USE', 'x'))).toBe(false);
    expect(isStaleError(new Error('x'))).toBe(false);
  });

  it('expectedUpdatedAt: ms → ISO, chưa biết thì không gửi', () => {
    const ms = Date.parse('2026-11-10T03:04:05.678Z');
    expect(expectedUpdatedAt(ms)).toBe('2026-11-10T03:04:05.678Z');
    expect(expectedUpdatedAt(null)).toBeUndefined();
    expect(expectedUpdatedAt(undefined)).toBeUndefined();
  });

  it('latestById: 404 → câu báo bản ghi không còn; lỗi khác giữ nguyên', async () => {
    await expect(latestById(async () => ({ id: 1 }), 'Tuyến')).resolves.toEqual({ id: 1 });
    await expect(
      latestById(async () => {
        throw new ApiError(404, 'NOT_FOUND', 'x');
      }, 'Tuyến'),
    ).rejects.toThrow(new UserFacingError('Tuyến không còn tồn tại — hãy tải lại danh sách.'));
    const boom = new ApiError(500, null, 'x');
    await expect(
      latestById(async () => {
        throw boom;
      }, 'Tuyến'),
    ).rejects.toBe(boom);
  });

  it('kho giả: lệch updated_at → 409 STALE; khớp hoặc không gửi → cho qua', () => {
    const at = '2026-11-10T03:04:05.678Z';
    expect(() => mockCheckFresh(at, { expected_updated_at: at })).not.toThrow();
    expect(() => mockCheckFresh(at, {})).not.toThrow();
    expect(() => mockCheckFresh(at, { expected_updated_at: '2026-11-10T03:04:05.000Z' })).toThrow(expect.objectContaining({ status: 409, code: 'STALE' }));
  });

  it('withStaleNotice: STALE → gọi onStale (tải lại) rồi báo; lỗi khác giữ nguyên; thành công trả kết quả', async () => {
    let reloaded = 0;
    await expect(withStaleNotice(async () => 7, 'Hướng', () => reloaded++)).resolves.toBe(7);
    await expect(
      withStaleNotice(
        async () => {
          throw new ApiError(409, 'STALE', 'x');
        },
        'Hướng',
        () => reloaded++,
      ),
    ).rejects.toThrow(/Hướng vừa được người khác thay đổi/);
    expect(reloaded).toBe(1);
    const boom = new ApiError(500, null, 'x');
    await expect(
      withStaleNotice(
        async () => {
          throw boom;
        },
        'Hướng',
        () => reloaded++,
      ),
    ).rejects.toBe(boom);
    expect(reloaded).toBe(1);
  });
});
