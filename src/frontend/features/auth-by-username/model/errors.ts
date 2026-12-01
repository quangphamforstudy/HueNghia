import { isApiError } from '@/shared/api';
import type { LoginErrorCode } from './types';

export function toLoginErrorCode(err: unknown): LoginErrorCode {
  if (!isApiError(err)) return 'UNKNOWN';
  if (err.isNetworkError) return 'NETWORK_ERROR';
  if (err.code === 'INVALID_CREDENTIALS') return 'INVALID_CREDENTIALS';
  if (err.code === 'ACCOUNT_INACTIVE') return 'ACCOUNT_INACTIVE';
  if (err.code === 'SESSION_ACTIVE_OTHER_DEVICE') return 'SESSION_ACTIVE_OTHER_DEVICE';
  if (err.status === 429) return 'TOO_MANY_ATTEMPTS';
  // Backend chưa trả mã lỗi chuẩn: 401 khi đăng nhập vẫn có nghĩa là sai thông tin đăng nhập.
  if (err.status === 401) return 'INVALID_CREDENTIALS';
  return 'UNKNOWN';
}

export const LOGIN_ERROR_MESSAGES: Record<LoginErrorCode, string> = {
  // Mỗi câu nêu NGUYÊN NHÂN + CÁCH XỬ LÝ.
  INVALID_CREDENTIALS: 'Tên đăng nhập hoặc mật khẩu không đúng. Kiểm tra lại (mật khẩu phân biệt chữ hoa, chữ thường) rồi thử lại.',
  ACCOUNT_INACTIVE: 'Tài khoản này đang bị khóa. Liên hệ quản trị viên hệ thống để được mở lại.',
  SESSION_ACTIVE_OTHER_DEVICE:
    'Tài khoản này đang đăng nhập ở thiết bị khác. Hãy đăng xuất hoặc đóng hết tab ở thiết bị đó rồi thử lại; nếu không còn truy cập được, nhờ quản trị viên thu hồi phiên.',
  TOO_MANY_ATTEMPTS: 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng đợi vài phút rồi thử lại.',
  NETWORK_ERROR: 'Không kết nối được máy chủ. Kiểm tra kết nối mạng rồi bấm Đăng nhập lại.',
  UNKNOWN: 'Đăng nhập không thành công. Vui lòng thử lại; nếu lỗi lặp lại, liên hệ quản trị viên.',
};
