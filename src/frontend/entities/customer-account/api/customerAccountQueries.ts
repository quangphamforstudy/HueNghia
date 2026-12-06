import { clearQueryCache, defineQuery, queryClient } from '@/shared/api';
import { getMe } from './customerAccountApi';

const ME_KEY = ['customerAccount', 'me'] as const;

export const customerAccountQueries = {
  /** Khách đang đăng nhập (null = khách vãng lai). */
  me: () =>
    defineQuery({
      queryKey: ME_KEY,
      queryFn: ({ signal }) => getMe(signal),
      staleTime: 60_000,
    }),
};

/** Sau đăng nhập / đăng ký / đăng xuất / đặt lại mật khẩu: bỏ dữ liệu cũ của người trước (đơn, vé...) và hỏi lại hồ sơ. */
export async function refreshCustomerAccount(): Promise<void> {
  clearQueryCache();
  await queryClient.refetchQueries({ queryKey: ME_KEY });
}
