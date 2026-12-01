import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError, isApiError } from '@/shared/api';
import { setAuthenticated } from '@/entities/session';
import type { Session } from '@/entities/session';
import { loginByUsername } from '../api/loginByUsername';
import { LOGIN_ERROR_MESSAGES, toLoginErrorCode } from './errors';
import { validateCredentials } from './validation';
import type { LoginCredentials, LoginErrorCode, LoginField, LoginFieldErrors } from './types';

export interface UseLoginByUsernameOptions {
  /** Gọi sau khi phiên đã được lưu vào entity session — nơi dùng (page) quyết định điều hướng. */
  onSuccess?: (session: Session) => void;
}

/**
 * State tối thiểu cho form đăng nhập: giá trị 2 ô, lỗi từng ô, lỗi chung, cờ đang gửi.
 * Không lưu mật khẩu ở đâu ngoài state của form; xoá mật khẩu khi sai thông tin đăng nhập.
 */
export function useLoginByUsername({ onSuccess }: UseLoginByUsernameOptions = {}) {
  const [values, setValues] = useState<LoginCredentials>({ username: '', password: '' });
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [errorCode, setErrorCode] = useState<LoginErrorCode | null>(null);
  // ACCOUNT_INACTIVE gộp 2 nguyên nhân (khoá thủ công / trạng thái nhân viên khoá đăng nhập) → giữ câu backend để nói đúng nguyên nhân.
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  const setField = useCallback((field: LoginField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setFieldErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
  }, []);

  /**
   * Gửi form. Trả về ô nên đưa con trỏ tới sau khi xử lý (ô lỗi đầu tiên, hoặc ô mật khẩu khi sai
   * thông tin đăng nhập) — để UI tự focus, hook không đụng tới DOM.
   */
  const submit = useCallback(async (): Promise<LoginField | null> => {
    if (inFlight.current) return null; // chặn bấm/Enter liên tiếp

    const errors = validateCredentials(values);
    setFieldErrors(errors);
    setErrorCode(null);
    if (errors.username) return 'username';
    if (errors.password) return 'password';

    const controller = new AbortController();
    inFlight.current = controller;
    setIsSubmitting(true);
    try {
      const session = await loginByUsername(values, controller.signal);
      setAuthenticated(session);
      onSuccess?.(session);
      return null;
    } catch (err) {
      if (isAbortError(err)) return null;
      const code = toLoginErrorCode(err);
      setErrorCode(code);
      setErrorDetail(code === 'ACCOUNT_INACTIVE' && isApiError(err) ? err.serverMessage : null);
      if (code === 'INVALID_CREDENTIALS') {
        setValues((v) => ({ ...v, password: '' }));
        return 'password';
      }
      return null;
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setIsSubmitting(false);
    }
  }, [values, onSuccess]);

  return {
    values,
    fieldErrors,
    errorCode,
    errorMessage: errorCode ? (errorDetail ?? LOGIN_ERROR_MESSAGES[errorCode]) : null,
    isSubmitting,
    setField,
    submit,
  };
}
