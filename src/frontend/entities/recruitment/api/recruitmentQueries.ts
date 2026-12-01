import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import type { RecruitmentCategory } from '../model/types';
import { getPublicPost, listPosts, listPublicPosts } from './recruitmentApi';

/** Thông báo tuyển dụng: danh mục do Admin khai báo, không đổi khi bán vé / kế toán (keepOnWrite). */
export const recruitmentQueries = {
  posts: () => defineQuery({ queryKey: ['recruitment', 'posts'], queryFn: ({ signal }) => listPosts(signal), keepOnWrite: OPERATION_WRITES }),
  /** Trang khách: `category` null = mọi khối. Luôn tải mới khi mở để bài vừa ẩn không còn hiện. */
  publicPosts: (category: RecruitmentCategory | null) =>
    defineQuery({ queryKey: ['recruitment', 'public', category], queryFn: ({ signal }) => listPublicPosts(category, signal), staleTime: 15_000 }),
  publicPost: (id: string) => defineQuery({ queryKey: ['recruitment', 'publicPost', id], queryFn: ({ signal }) => getPublicPost(id, signal), staleTime: 15_000 }),
};
