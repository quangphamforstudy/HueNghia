/**
 * Dữ liệu giả cho tài khoản khách khi chạy dev không có backend (VITE_DEV_MOCK_DATA=true). Lưu trong bộ nhớ trang (F5 là mất).
 * JSON bám hợp đồng ở ../customerAccountApi.ts. Mã OTP của mọi lần gửi giả là `123456`; tài khoản mẫu: 0900000001 / matkhau123.
 */

import { mockApiError, mockCustomerSession } from '@/shared/api';

type Row = Record<string, unknown>;
const OTP_CODE = '123456';
const norm = (v: unknown) => String(v ?? '').replace(/\D/g, '');

interface MockAccount {
  id: number;
  code: string;
  phone: string;
  name: string;
  password: string;
  registeredAt: string;
}
const accounts = new Map<string, MockAccount>();
let seq = 900;
const add = (phone: string, name: string, password: string) => {
  const a = { id: ++seq, code: `KH${String(seq).padStart(4, '0')}`, phone, name, password, registeredAt: new Date().toISOString() };
  accounts.set(phone, a);
  return a;
};
add('0900000001', 'Khách Demo', 'matkhau123');

const profile = (a: MockAccount) => ({
  customer_id: a.id,
  customer_code: a.code,
  phone: a.phone,
  full_name: a.name,
  email: '',
  phone_verified_at: a.registeredAt,
});
const signIn = (a: MockAccount) => {
  mockCustomerSession.phone = a.phone;
  mockCustomerSession.name = a.name;
  return profile(a);
};
/** Số OTP đã "gửi": phone → mục đích, để kiểm khi đăng ký / đặt lại. */
const sentOtp = new Map<string, string>();

export function handleCustomerAccountMock(path: string, method: string, body: unknown): unknown {
  if (!path.startsWith('/customer/') || path.startsWith('/customer/orders')) return undefined;
  const b = (body ?? {}) as Row;
  if (method === 'GET' && path === '/customer/me') {
    const a = mockCustomerSession.phone ? accounts.get(mockCustomerSession.phone) : undefined;
    if (!a) throw mockApiError(401, 'UNAUTHORIZED', 'Bạn chưa đăng nhập.');
    return profile(a);
  }
  if (method !== 'POST') return undefined;
  const phone = norm(b.phone);

  if (path === '/customer/auth/otp') {
    if (b.purpose === 'register' && accounts.has(phone))
      throw mockApiError(409, 'PHONE_REGISTERED', 'Số điện thoại này đã có tài khoản. Hãy đăng nhập hoặc chọn Quên mật khẩu.');
    if (phone.endsWith('0000')) throw mockApiError(422, 'ZALO_UNAVAILABLE', 'Số điện thoại này chưa dùng Zalo nên không nhận được mã xác thực.');
    sentOtp.set(phone, String(b.purpose));
    return { resend_after_sec: 60, expires_in_sec: 300 };
  }
  if (path === '/customer/auth/register') {
    if (sentOtp.get(phone) !== 'register') throw mockApiError(400, 'OTP_INVALID', 'Mã xác thực chưa đúng. Hãy yêu cầu gửi mã.');
    if (b.otp !== OTP_CODE) throw mockApiError(400, 'OTP_INVALID', 'Mã xác thực chưa đúng. Bạn còn 4 lần thử.');
    if (accounts.has(phone)) throw mockApiError(409, 'PHONE_REGISTERED', 'Số điện thoại này đã có tài khoản.');
    sentOtp.delete(phone);
    return signIn(add(phone, String(b.full_name ?? '').trim(), String(b.password ?? '')));
  }
  if (path === '/customer/auth/login') {
    const a = accounts.get(phone);
    if (!a || a.password !== b.password) throw mockApiError(401, 'INVALID_CREDENTIALS', 'Số điện thoại hoặc mật khẩu chưa đúng.');
    return signIn(a);
  }
  if (path === '/customer/auth/logout') {
    mockCustomerSession.phone = null;
    mockCustomerSession.name = '';
    return null;
  }
  if (path === '/customer/auth/reset-password') {
    const a = accounts.get(phone);
    if (sentOtp.get(phone) !== 'reset' || b.otp !== OTP_CODE || !a) throw mockApiError(400, 'OTP_INVALID', 'Mã xác thực chưa đúng hoặc đã hết hạn.');
    sentOtp.delete(phone);
    a.password = String(b.password ?? '');
    return signIn(a);
  }
  return undefined;
}
