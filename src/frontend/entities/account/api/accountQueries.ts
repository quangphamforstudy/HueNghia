import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import { listAccounts } from './accountApi';

/** Tài khoản — danh mục Admin (khoá do Admin hoặc đăng nhập sai — /auth, không thuộc nhóm nghiệp vụ nên vẫn đánh dấu cũ). */
export const accountQueries = {
  accounts: () => defineQuery({ queryKey: ['account', 'accounts'], queryFn: ({ signal }) => listAccounts(signal), keepOnWrite: OPERATION_WRITES }),
};
