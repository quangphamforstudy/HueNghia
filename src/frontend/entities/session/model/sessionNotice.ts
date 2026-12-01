/**
 * Cờ "phiên vừa bị kết thúc" để trang đăng nhập báo lý do. Đặt khi backend trả 401 lúc đang đăng nhập (hết phiên do không thao tác quá lâu, hoặc
 * tài khoản đăng nhập ở nơi khác); LoginPage đọc rồi xoá. Lưu ở sessionStorage để sống qua lần chuyển trang, hết khi đóng tab; không chứa dữ liệu nhạy cảm.
 */
const KEY = 'session-ended';

export const SESSION_ENDED_MESSAGE = 'Phiên đăng nhập đã hết do không thao tác quá lâu hoặc tài khoản đăng nhập ở nơi khác. Vui lòng đăng nhập lại.';

export function markSessionEnded(): void {
  try {
    sessionStorage.setItem(KEY, '1');
  } catch {
    /* trình duyệt chặn sessionStorage: chỉ mất dòng báo lý do */
  }
}

export function hasSessionEnded(): boolean {
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function clearSessionEnded(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* như trên */
  }
}
