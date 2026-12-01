import { useCallback, useRef } from 'react';
import { isApiError, UserFacingError } from './apiError';

/**
 * Chống ghi đè (C1): PATCH gửi `expected_updated_at` = updated_at của bản ghi đang sửa; người khác đã lưu sau đó → backend trả 409 STALE.
 * Áp cho tuyến, loại nhân viên, nhân viên, trạm xe, điểm dừng, tỉnh, hướng và khung giá (backend 2026-11-23).
 */
export const isStaleError = (e: unknown): boolean => isApiError(e) && e.status === 409 && e.code === 'STALE';

/** updated_at (ms) → chuỗi ISO cho `expected_updated_at`; chưa biết thì không gửi (backend không kiểm). */
export const expectedUpdatedAt = (updatedAt: number | null | undefined): string | undefined =>
  updatedAt == null ? undefined : new Date(updatedAt).toISOString();

/**
 * Đọc lại bản ghi MỚI NHẤT theo id ngay trước khi ghi (A4: GET theo id) — cho thao tác nhanh chỉ đổi một trường (đổi trạng thái, bật/tắt,
 * bỏ một trạm) mà API lại nhận cả bản ghi. Bản ghi đã bị xoá (404) → báo rõ thay vì câu "chức năng chưa sẵn sàng".
 */
export async function latestById<T>(load: () => Promise<T>, what: string): Promise<T> {
  try {
    return await load();
  } catch (e) {
    if (isApiError(e) && e.status === 404) throw new UserFacingError(`${what} không còn tồn tại — hãy tải lại danh sách.`);
    throw e;
  }
}

/**
 * Sửa TẠI CHỖ trên dòng danh sách (không có form mở/đóng, nên không dùng useStaleGuard): mốc là `updated_at` của dòng đang hiện. Gặp STALE thì gọi
 * `onStale` (tải lại danh sách để hiện bản mới) rồi báo người dùng kiểm tra lại trước khi sửa tiếp.
 */
export async function withStaleNotice<T>(write: () => Promise<T>, what: string, onStale: () => void): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (!isStaleError(e)) throw e;
    onStale();
    throw new UserFacingError(`${what} vừa được người khác thay đổi — đã tải lại bản mới, hãy kiểm tra rồi sửa lại.`);
  }
}

/**
 * Lưu form SỬA có chống ghi đè. Mốc so sánh = updated_at của bản ghi lúc mở form. Gặp STALE: đọc bản mới nhất để lấy mốc mới rồi báo lỗi —
 * người dùng bấm Lưu lần nữa là CHỦ Ý ghi đè bằng nội dung đang nhập, hoặc đóng form để xem bản mới.
 * Mỗi lần mở form phải là một lần mount mới (mốc chỉ lấy lúc mount).
 */
export function useStaleGuard<T extends { updatedAt: number | null }>(updatedAt: number | null | undefined, reload: () => Promise<T>, what: string) {
  const base = useRef(updatedAt ?? null);
  return useCallback(
    async (write: (expected: number | null) => Promise<void>): Promise<void> => {
      try {
        await write(base.current);
      } catch (e) {
        if (!isStaleError(e)) throw e;
        const fresh = await latestById(reload, what);
        base.current = fresh.updatedAt;
        throw new UserFacingError(
          `${what} vừa được người khác thay đổi. Bấm Lưu lần nữa để ghi đè bằng nội dung bạn đang nhập, hoặc đóng form rồi mở lại để xem bản mới.`,
        );
      }
    },
    [reload, what],
  );
}
