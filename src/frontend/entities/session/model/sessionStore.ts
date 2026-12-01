import { useSyncExternalStore } from 'react';
import { clearQueryCache, describeError, isAbortError } from '@/shared/api';
import { getCurrentSession } from '../api/getCurrentSession';
import type { Session, SessionState } from './types';

/**
 * Nguồn sự thật DUY NHẤT về phiên ở frontend. Chỉ giữ trong bộ nhớ — không ghi localStorage/
 * sessionStorage: thông tin phiên luôn lấy lại từ backend (cookie httpOnly) khi tải trang, nên
 * không thể bị sửa tay để giả quyền và không lệch với user_sessions phía server.
 */
let state: SessionState = { status: 'unknown' };
const listeners = new Set<() => void>();

const userIdOf = (s: SessionState) => (s.status === 'authenticated' ? s.session.user.id : null);

function setState(next: SessionState) {
  // Đổi người dùng / đăng xuất: bỏ dữ liệu đã đệm của người trước (danh sách lọc theo quyền / trạm).
  if (userIdOf(next) !== userIdOf(state)) clearQueryCache();
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSessionState(): SessionState {
  return state;
}

export function setAuthenticated(session: Session) {
  setState({ status: 'authenticated', session });
}

export function setAnonymous() {
  setState({ status: 'anonymous' });
}

/**
 * Khôi phục phiên lúc khởi động app. 401 → chưa đăng nhập. Lỗi mạng / máy chủ → trạng thái `error` (không đẩy về trang đăng nhập:
 * người dùng có thể vẫn còn phiên, chỉ là chưa hỏi được) — SessionBootstrap báo lỗi kèm nút Thử lại (gọi lại hàm này).
 */
export async function restoreSession(signal?: AbortSignal): Promise<void> {
  if (state.status === 'error') setState({ status: 'unknown' });
  try {
    const session = await getCurrentSession(signal);
    if (session) setAuthenticated(session);
    else setAnonymous();
  } catch (err) {
    if (isAbortError(err)) return;
    setState({ status: 'error', message: describeError(err) });
  }
}

export function useSessionState(): SessionState {
  return useSyncExternalStore(subscribe, getSessionState, getSessionState);
}
