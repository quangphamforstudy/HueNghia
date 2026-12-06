import { ApiError, asRow, optStr, optTime, reqId, reqNum, reqStr, request } from '@/shared/api';
import type { Row } from '@/shared/api';
import { normalizePhone } from '@/shared/lib';
import type { CustomerProfile, OtpPurpose, OtpSent, RegisterInput, ResetPasswordInput } from '../model/types';

/**
 * API tài khoản khách (BACKEND_TODO C35). Phiên khách là cookie httpOnly RIÊNG (khác phiên nhân viên); mọi đường dẫn bắt đầu bằng `/customer/`
 * để httpClient không lẫn 401 của khách với phiên nhân viên. SĐT luôn gửi dạng đã chuẩn hoá 0xxxxxxxxx.
 *
 *   POST /customer/auth/otp            { phone, purpose: register|reset, captcha_token? } → { resend_after_sec, expires_in_sec }
 *        409 PHONE_REGISTERED (register, SĐT đã có tài khoản) · 429 RATE_LIMITED · 422 ZALO_UNAVAILABLE (số không nhận được Zalo)
 *        purpose = reset luôn trả 200 như nhau dù SĐT có tài khoản hay không.
 *   POST /customer/auth/register       { phone, otp, full_name, password, consent } → hồ sơ + đăng nhập luôn (set cookie)
 *        400 OTP_INVALID · 410 OTP_EXPIRED · 409 PHONE_REGISTERED · 422 mật khẩu yếu
 *   POST /customer/auth/login          { phone, password } → hồ sơ. 401 INVALID_CREDENTIALS (sai SĐT hay sai mật khẩu đều như nhau) ·
 *        403 ACCOUNT_LOCKED (kèm lý do) · 429 RATE_LIMITED
 *   POST /customer/auth/logout
 *   POST /customer/auth/reset-password { phone, otp, password } → hồ sơ + đăng nhập luôn; thu hồi mọi phiên cũ
 *   GET  /customer/me                  → { customer_id, customer_code, phone, full_name, email, phone_verified_at }; 401 khi chưa đăng nhập
 */

const toProfile = (r: Row): CustomerProfile => ({
  id: reqId(r, 'customer_id'),
  code: optStr(r, 'customer_code'),
  phone: reqStr(r, 'phone'),
  fullName: optStr(r, 'full_name'),
  email: optStr(r, 'email'),
  phoneVerifiedAt: optTime(r, 'phone_verified_at'),
});

/** Hồ sơ khách đang đăng nhập; chưa đăng nhập (401) → null (không phải lỗi). */
export async function getMe(signal?: AbortSignal): Promise<CustomerProfile | null> {
  try {
    return toProfile(asRow(await request('/customer/me', { signal })));
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
}

export async function requestOtp(phone: string, purpose: OtpPurpose, captchaToken?: string): Promise<OtpSent> {
  const r = asRow(
    await request('/customer/auth/otp', {
      method: 'POST',
      body: { phone: normalizePhone(phone), purpose, ...(captchaToken ? { captcha_token: captchaToken } : {}) },
    }),
  );
  return { resendAfterSec: reqNum(r, 'resend_after_sec'), expiresInSec: reqNum(r, 'expires_in_sec') };
}

export async function register(v: RegisterInput): Promise<CustomerProfile> {
  const body = { phone: normalizePhone(v.phone), otp: v.otp, full_name: v.fullName.trim(), password: v.password, consent: true };
  return toProfile(asRow(await request('/customer/auth/register', { method: 'POST', body })));
}

export async function login(phone: string, password: string): Promise<CustomerProfile> {
  return toProfile(asRow(await request('/customer/auth/login', { method: 'POST', body: { phone: normalizePhone(phone), password } })));
}

export async function logout(): Promise<void> {
  await request('/customer/auth/logout', { method: 'POST' });
}

export async function resetPassword(v: ResetPasswordInput): Promise<CustomerProfile> {
  const body = { phone: normalizePhone(v.phone), otp: v.otp, password: v.password };
  return toProfile(asRow(await request('/customer/auth/reset-password', { method: 'POST', body })));
}
