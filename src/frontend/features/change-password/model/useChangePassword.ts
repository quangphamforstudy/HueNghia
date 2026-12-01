import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError, isApiError } from '@/shared/api';
import { setAnonymous, setAuthenticated } from '@/entities/session';
import type { Session } from '@/entities/session';
import { changePassword } from '../api/changePassword';
import { CHANGE_PASSWORD_MESSAGES, toChangePasswordErrorCode } from './errors';
import { validateChangePassword } from './validation';
import type { ChangePasswordField, ChangePasswordFieldErrors, ChangePasswordValues } from './types';

export interface UseChangePasswordOptions {
  /** Gọi sau khi phiên mới (must_change_password = false) đã được lưu vào entity session. */
  onSuccess?: (session: Session) => void;
}

const EMPTY: ChangePasswordValues = { currentPassword: '', newPassword: '', confirmPassword: '' };
const FIELD_ORDER: ChangePasswordField[] = ['currentPassword', 'newPassword', 'confirmPassword'];

export function useChangePassword({ onSuccess }: UseChangePasswordOptions = {}) {
  const [values, setValues] = useState<ChangePasswordValues>(EMPTY);
  const [fieldErrors, setFieldErrors] = useState<ChangePasswordFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const inFlight = useRef<AbortController | null>(null);
  useEffect(() => () => inFlight.current?.abort(), []);

  const setField = useCallback((field: ChangePasswordField, value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    setFieldErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
  }, []);

  /** Gửi form. Trả về ô nên đưa con trỏ tới (ô lỗi đầu tiên) để UI tự focus. */
  const submit = useCallback(async (): Promise<ChangePasswordField | null> => {
    if (inFlight.current) return null;

    const errors = validateChangePassword(values);
    setFieldErrors(errors);
    setFormError(null);
    const firstInvalid = FIELD_ORDER.find((f) => errors[f]);
    if (firstInvalid) return firstInvalid;

    const controller = new AbortController();
    inFlight.current = controller;
    setIsSubmitting(true);
    try {
      const session = await changePassword({ currentPassword: values.currentPassword, newPassword: values.newPassword }, controller.signal);
      setValues(EMPTY);
      setAuthenticated(session);
      onSuccess?.(session);
      return null;
    } catch (err) {
      if (isAbortError(err)) return null;
      const code = toChangePasswordErrorCode(err);
      switch (code) {
        case 'INVALID_CURRENT_PASSWORD':
          setValues((v) => ({ ...v, currentPassword: '' }));
          setFieldErrors({ currentPassword: CHANGE_PASSWORD_MESSAGES[code] });
          return 'currentPassword';
        case 'WEAK_PASSWORD': {
          // Chính sách do backend quy định → ưu tiên câu mô tả backend gửi kèm.
          const msg = (isApiError(err) && err.serverMessage) || CHANGE_PASSWORD_MESSAGES[code];
          setValues((v) => ({ ...v, newPassword: '', confirmPassword: '' }));
          setFieldErrors({ newPassword: msg });
          return 'newPassword';
        }
        case 'SESSION_EXPIRED':
          // Phiên không còn → entity về anonymous, route guard tự đưa về trang đăng nhập.
          setAnonymous();
          return null;
        default:
          setFormError(CHANGE_PASSWORD_MESSAGES[code]);
          return null;
      }
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setIsSubmitting(false);
    }
  }, [values, onSuccess]);

  return { values, fieldErrors, formError, isSubmitting, setField, submit };
}
