import { isApiError } from '@/shared/api';
import type { ChangePasswordErrorCode } from './types';

export function toChangePasswordErrorCode(err: unknown): ChangePasswordErrorCode {
  if (!isApiError(err)) return 'UNKNOWN';
  if (err.isNetworkError) return 'NETWORK_ERROR';
  if (err.code === 'INVALID_CURRENT_PASSWORD') return 'INVALID_CURRENT_PASSWORD';
  if (err.code === 'WEAK_PASSWORD') return 'WEAK_PASSWORD';
  if (err.status === 401) return 'SESSION_EXPIRED';
  if (err.status === 429) return 'TOO_MANY_ATTEMPTS';
  return 'UNKNOWN';
}

export const CHANGE_PASSWORD_MESSAGES: Record<ChangePasswordErrorCode, string> = {
  INVALID_CURRENT_PASSWORD: 'Mật khẩu hiện tại không đúng.',
  WEAK_PASSWORD: 'Mật khẩu mới chưa đạt yêu cầu bảo mật.',
  SESSION_EXPIRED: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
  TOO_MANY_ATTEMPTS: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau ít phút.',
  NETWORK_ERROR: 'Không kết nối được máy chủ. Vui lòng kiểm tra mạng và thử lại.',
  UNKNOWN: 'Đổi mật khẩu không thành công. Vui lòng thử lại.',
};
