import { useQuery } from '@/shared/api';
import { customerAccountQueries } from '../api/customerAccountQueries';
import type { CustomerProfile } from './types';

export type CustomerAccountState =
  | { status: 'loading' }
  | { status: 'error'; message: string; reload: () => void }
  | { status: 'anonymous' }
  | { status: 'authenticated'; profile: CustomerProfile };

/** Trạng thái đăng nhập của khách. Lỗi mạng khác với "chưa đăng nhập": hiện lỗi + Thử lại, không ép khách đăng nhập lại. */
export function useCustomerAccount(): CustomerAccountState {
  const res = useQuery(customerAccountQueries.me());
  if (res.status === 'loading') return { status: 'loading' };
  if (res.status === 'error') return { status: 'error', message: res.message, reload: res.reload };
  return res.data ? { status: 'authenticated', profile: res.data } : { status: 'anonymous' };
}
